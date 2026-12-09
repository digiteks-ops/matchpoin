/**
 * Grants an existing user host access to an existing community.
 *
 * This is an operator procedure, not an HTTP endpoint. It is idempotent and
 * only adds the minimum rows needed for a user to appear and act as a
 * community host:
 *   - global `host` role in public.user_roles (for the /host area),
 *   - public.community_hosts row (host tambahan, never demotes the main host),
 *   - public.community_members row with role=host, status=approved.
 *
 * Usage:
 *   node --env-file=.env.local scripts/supabase/grant-community-host.mjs \
 *     --email=matchpoin.id@gmail.com --community="MatchPoin - Makassar"
 *
 * Add --dry-run to resolve and print the target rows without writing.
 */
import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

// Node 20 has no native WebSocket; provide one for Supabase client init.
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

for (const file of [".env", ".env.local"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

function readFlag(name) {
  const prefix = `--${name}=`;
  const withValue = process.argv.find((arg) => arg.startsWith(prefix));
  if (withValue) return withValue.slice(prefix.length);
  return process.argv.includes(`--${name}`) ? true : undefined;
}

const EMAIL = String(readFlag("email") ?? "matchpoin.id@gmail.com").trim();
const COMMUNITY_NAME = String(readFlag("community") ?? "MatchPoin - Makassar").trim();
const COMMUNITY_CITY = String(readFlag("city") ?? "Makassar").trim();
const CREATE_IF_MISSING = readFlag("create-if-missing") === true;
const DRY_RUN = readFlag("dry-run") === true;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
}
if (!EMAIL) throw new Error("--email is required.");
if (!COMMUNITY_NAME) throw new Error("--community is required.");

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { enabled: false },
});

async function resolveUser() {
  const { data, error } = await supabase
    .from("users")
    .select("id, email, full_name")
    .ilike("email", EMAIL)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Gagal membaca public.users: ${error.message}`);
  if (data) return data;

  // Fallback: the account exists in auth.users but not in public.users.
  for (let page = 1; page <= 20; page += 1) {
    const { data: list, error: listError } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (listError) throw new Error(`Gagal membaca auth user: ${listError.message}`);
    const found = list.users.find((user) => user.email?.toLowerCase() === EMAIL.toLowerCase());
    if (found) return { id: found.id, email: found.email, full_name: null };
    if (list.users.length < 1000) break;
  }
  throw new Error(`User dengan email ${EMAIL} tidak ditemukan.`);
}

async function resolveCommunity() {
  const { data, error } = await supabase
    .from("communities")
    .select("id, name, admin_id")
    .ilike("name", COMMUNITY_NAME)
    .limit(5);
  if (error) throw new Error(`Gagal membaca communities: ${error.message}`);
  const rows = data ?? [];
  if (rows.length === 0) return null;
  const exact = rows.find(
    (row) => String(row.name).toLowerCase() === COMMUNITY_NAME.toLowerCase()
  );
  if (exact) return exact;
  if (rows.length === 1) return rows[0];
  throw new Error(
    `Nama komunitas ambigu: ${rows.map((row) => row.name).join(", ")}. Gunakan nama yang persis.`
  );
}

async function createCommunity(userId) {
  if (DRY_RUN) {
    return { id: "(dry-run)", name: COMMUNITY_NAME, admin_id: userId };
  }
  const { data, error } = await supabase
    .from("communities")
    .insert({ name: COMMUNITY_NAME, city: COMMUNITY_CITY, admin_id: userId })
    .select("id, name, admin_id")
    .single();
  if (error) throw new Error(`Gagal membuat komunitas "${COMMUNITY_NAME}": ${error.message}`);
  return data;
}

async function ensureHostRole(userId) {
  const { data: role, error: roleError } = await supabase
    .from("roles")
    .select("id")
    .eq("code", "host")
    .maybeSingle();
  if (roleError) throw new Error(`Gagal membaca role host: ${roleError.message}`);
  if (!role) throw new Error("Role host belum ada. Jalankan migration 00047 terlebih dahulu.");

  const { data: existing, error: existingError } = await supabase
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role_id", role.id)
    .is("revoked_at", null)
    .maybeSingle();
  if (existingError) throw new Error(`Gagal membaca user_roles: ${existingError.message}`);
  if (existing) return { status: "already", roleId: role.id };

  if (!DRY_RUN) {
    const { error } = await supabase.from("user_roles").insert({
      user_id: userId,
      role_id: role.id,
      assigned_by: userId,
      reason: `Host komunitas ${COMMUNITY_NAME}`,
    });
    if (error) throw new Error(`Gagal memberikan role host: ${error.message}`);

    const { error: auditError } = await supabase.from("role_audit_logs").insert({
      user_id: userId,
      role_id: role.id,
      action: "assigned",
      reason: `Host komunitas ${COMMUNITY_NAME}`,
    });
    if (auditError) throw new Error(`Gagal menulis audit role: ${auditError.message}`);
  }
  return { status: "granted", roleId: role.id };
}

async function ensureCommunityHost(userId, communityId, isMain) {
  const { data: existing, error: existingError } = await supabase
    .from("community_hosts")
    .select("id, is_main")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();
  if (existingError) throw new Error(`Gagal membaca community_hosts: ${existingError.message}`);
  if (existing) return { status: "already", isMain: existing.is_main };

  if (!DRY_RUN) {
    const { error } = await supabase.from("community_hosts").insert({
      community_id: communityId,
      user_id: userId,
      is_main: isMain,
      granted_by: userId,
    });
    if (error) throw new Error(`Gagal menambahkan host komunitas: ${error.message}`);
  }
  return { status: "granted", isMain };
}

async function ensureCommunityMember(userId, communityId) {
  const { data: existing, error: existingError } = await supabase
    .from("community_members")
    .select("id, role, status, joined_at")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();
  if (existingError) throw new Error(`Gagal membaca community_members: ${existingError.message}`);

  const now = new Date().toISOString();
  if (!existing) {
    if (!DRY_RUN) {
      const { error } = await supabase.from("community_members").insert({
        community_id: communityId,
        user_id: userId,
        role: "host",
        status: "approved",
        requested_at: now,
        joined_at: now,
        decided_at: now,
        decided_by: userId,
      });
      if (error) throw new Error(`Gagal menambahkan anggota host: ${error.message}`);
    }
    return { status: "granted" };
  }

  if (existing.role === "host" && existing.status === "approved") {
    return { status: "already" };
  }

  if (!DRY_RUN) {
    const { error } = await supabase
      .from("community_members")
      .update({
        role: "host",
        status: "approved",
        joined_at: existing.joined_at ?? now,
        decided_at: now,
        decided_by: userId,
      })
      .eq("id", existing.id);
    if (error) throw new Error(`Gagal memperbarui anggota host: ${error.message}`);
  }
  return { status: "updated" };
}

async function main() {
  const user = await resolveUser();
  let created = false;
  let community = await resolveCommunity();

  if (!community) {
    if (!CREATE_IF_MISSING) {
      throw new Error(
        `Komunitas "${COMMUNITY_NAME}" tidak ditemukan. Jalankan ulang dengan --create-if-missing untuk membuatnya.`
      );
    }
    community = await createCommunity(user.id);
    created = true;
  }

  const hostRole = await ensureHostRole(user.id);

  // Komunitas baru (dry-run) belum punya id nyata; lewati penulisan/kueri.
  const communityHost =
    created && DRY_RUN
      ? { status: "granted", isMain: true }
      : await ensureCommunityHost(user.id, community.id, created);
  const member =
    created && DRY_RUN
      ? { status: "granted" }
      : await ensureCommunityMember(user.id, community.id);

  console.log(DRY_RUN ? "DRY RUN (tidak ada perubahan disimpan)." : "Host komunitas disimpan.");
  console.log(`User    : ${user.email ?? EMAIL} (${user.id})`);
  console.log(
    `Komunitas: ${community.name} (${community.id})${created ? " [dibuat baru]" : ""}`
  );
  console.log(`Role host: ${hostRole.status}`);
  console.log(`Host komunitas: ${communityHost.status}${communityHost.isMain ? " (host utama)" : ""}`);
  console.log(`Keanggotaan: ${member.status}`);
}

main().catch((error) => {
  console.error(`Gagal memberikan host komunitas: ${error.message}`);
  process.exitCode = 1;
});