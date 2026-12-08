-- 00085: Platform hardening — rate limiting, error monitoring, analytics.
-- Temuan audit Phase 1 (Medium): rate limiting (P2-3), error monitoring,
-- analytics event signup/host/match/score. Semua tabel service-role only
-- (RLS aktif tanpa policy; grant anon/authenticated dicabut eksplisit karena
-- ALTER DEFAULT PRIVILEGES memberi anon=X ke objek baru — pola 00079/00080).

-- ---------------------------------------------------------------------------
-- 1) Rate limiting: counter fixed-window per key, upsert atomik.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limits FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_rate_limit(p_key text, p_limit integer, p_window_sec integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_window integer := GREATEST(COALESCE(p_window_sec, 60), 1);
  v_limit integer := GREATEST(COALESCE(p_limit, 60), 1);
  v_count integer;
BEGIN
  -- Cleanup opportunistik: buang baris jendela yang tak lagi berkontribusi.
  DELETE FROM public.rate_limits
   WHERE window_start < now() - make_interval(secs => GREATEST(v_window, 3600));

  INSERT INTO public.rate_limits (key, count, window_start)
  VALUES (p_key, 1, now())
  ON CONFLICT (key) DO UPDATE SET
    count = CASE
      WHEN public.rate_limits.window_start < now() - make_interval(secs => v_window)
        THEN 1
      ELSE public.rate_limits.count + 1
    END,
    window_start = CASE
      WHEN public.rate_limits.window_start < now() - make_interval(secs => v_window)
        THEN now()
      ELSE public.rate_limits.window_start
    END,
    updated_at = now()
  RETURNING count INTO v_count;

  RETURN v_count <= v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 2) Error monitoring: persistensi error server-side (logError).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_errors (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL,
  message text,
  code text,
  context jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_errors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_errors FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.app_errors TO service_role;
CREATE INDEX IF NOT EXISTS app_errors_created_at_idx ON public.app_errors (created_at DESC);

-- ---------------------------------------------------------------------------
-- 3) Analytics: event produk (fire-and-forget dari server).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event text NOT NULL,
  user_id uuid,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_events FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.analytics_events TO service_role;
CREATE INDEX IF NOT EXISTS analytics_events_event_idx ON public.analytics_events (event, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4) Tracking signup: trigger AFTER INSERT pada public.users. Baris users
-- dibuat oleh handle_new_user() untuk setiap pendaftaran auth, sehingga satu
-- trigger ini menangkap seluruh signup tanpa mengubah alur auth.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_record_user_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.analytics_events (event, user_id, properties)
  VALUES ('signup', NEW.id, jsonb_build_object('source', 'public.users'));
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.analytics_record_user_signup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_record_user_signup() TO service_role;

DROP TRIGGER IF EXISTS analytics_user_signup ON public.users;
CREATE TRIGGER analytics_user_signup
  AFTER INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.analytics_record_user_signup();

-- ---------------------------------------------------------------------------
-- 5) Tracking host: trigger AFTER INSERT pada public.community_hosts. Menangkap
-- SEMUA jalur pembuatan host (persetujuan pengajuan, penunjukan admin) tanpa
-- mengubah kode service.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_record_host_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.analytics_events (event, user_id, properties)
  VALUES ('host_created', NEW.user_id, jsonb_build_object('community_id', NEW.community_id, 'source', 'community_hosts'));
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.analytics_record_host_created() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_record_host_created() TO service_role;

DROP TRIGGER IF EXISTS analytics_host_created ON public.community_hosts;
CREATE TRIGGER analytics_host_created
  AFTER INSERT ON public.community_hosts
  FOR EACH ROW
  EXECUTE FUNCTION public.analytics_record_host_created();

-- --- Verifikasi (opsional) -------------------------------------------------
-- SELECT check_rate_limit('probe:' || gen_random_uuid()::text, 2, 60); -- true, true, false
-- SELECT event, count(*) FROM public.analytics_events GROUP BY event;