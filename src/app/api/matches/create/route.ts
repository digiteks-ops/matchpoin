// src/app/api/matches/create/route.ts
import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createOpenMatch } from '@/lib/services/match-service';
import type { CreateOpenMatchInput } from '@/lib/services/match-service';
import { ERROR_CREATE_MATCH, logError } from '@/lib/errors';
import { enforceRateLimit } from '@/lib/rate-limit';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';
import { getUserRoles } from '@/lib/supabase/rbac-service';
import { hasRole } from '@/lib/auth/roles';
import { VALID_CATEGORIES } from '@/lib/matches/constants';
import { safeApiErrorMessage } from "@/lib/errors";

export const dynamic = 'force-dynamic';

// Gunakan daftar kategori bersama (src/lib/matches/constants.ts) agar semua
// kategori liga diterima di sini.
const CATEGORIES = VALID_CATEGORIES;
const UMPIRES = ['dengan_wasit', 'tanpa_wasit'];

export async function POST(request: Request) {
  const supabase = createServerClient();

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json(
      { success: false, message: 'Masuk untuk membuat pertandingan.' },
      { status: 401 }
    );
  }

  // Rate limit (audit Phase 1): cegah spam pembuatan pertandingan.
  const limited = await enforceRateLimit(`match-create:${user.id}`, 5, 600);
  if (limited) return limited;

  let roles: Awaited<ReturnType<typeof getUserRoles>> = [];
  try {
    roles = await getUserRoles(user.id);
  } catch (error) {
    logError('match.create.roles', error, { userId: user.id });
  }
  const isAdmin = hasRole(roles, 'admin');

  let payload: CreateOpenMatchInput;
  try {
    payload = (await request.json()) as CreateOpenMatchInput;
  } catch {
    return NextResponse.json({ success: false, message: 'Permintaan tidak valid.' }, { status: 400 });
  }

  // Pemain biasa tetap boleh membuat pertandingan terbuka maupun ajakan sparring
  // pribadi. Pembuatan dengan pilihan host lengkap (jenis, gender, jadwal
  // berulang, "Carikan Sparring") memakai route host tersendiri.
  if (payload.matchKind === 'coaching') {
    return NextResponse.json(
      { success: false, message: 'Sesi coaching segera hadir.' },
      { status: 400 }
    );
  }

  const hasCourt = Boolean(payload.courtId || (payload.courtName && payload.courtName.trim()));
  if (
    !payload.title ||
    !hasCourt ||
    !payload.matchDate ||
    !payload.startTime ||
    !payload.category ||
    !payload.umpireOption
  ) {
    return NextResponse.json({ success: false, message: 'Lengkapi field wajib.' }, { status: 400 });
  }

  if (!payload.courtId && payload.courtName && payload.courtName.trim().length < 2) {
    return NextResponse.json({ success: false, message: 'Nama lapangan minimal 2 karakter.' }, { status: 400 });
  }

  if (!CATEGORIES.includes(payload.category)) {
    return NextResponse.json({ success: false, message: 'Kategori tidak valid.' }, { status: 400 });
  }

  if (!UMPIRES.includes(payload.umpireOption)) {
    return NextResponse.json({ success: false, message: 'Pilihan wasit tidak valid.' }, { status: 400 });
  }

  const isDoubles = payload.category.includes('doubles');
  const matchType = payload.matchType ?? (isDoubles ? 'open' : 'private');

  if (matchType !== 'open' && matchType !== 'private') {
    return NextResponse.json({ success: false, message: 'Tipe pertandingan tidak valid.' }, { status: 400 });
  }

  const cleanIds = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];

  // Admins may create a match on behalf of two teams. When both sides are
  // provided we bypass the "organizer is a player" validation below.
  const explicitTeam1 = isAdmin ? cleanIds(payload.team1UserIds) : [];
  const explicitTeam2 = isAdmin ? cleanIds(payload.team2UserIds) : [];
  const usesExplicitTeams = explicitTeam1.length > 0 || explicitTeam2.length > 0;

  if (!usesExplicitTeams) {
    if (!isDoubles && (payload.partnerUserId || payload.opponentPartnerUserId)) {
      return NextResponse.json({ success: false, message: 'Partner hanya untuk pertandingan ganda.' }, { status: 400 });
    }

    if (!isDoubles && matchType === 'open' && payload.opponentUserId) {
      return NextResponse.json({ success: false, message: 'Pertandingan tunggal terbuka tidak dapat menentukan sparring manual.' }, { status: 400 });
    }

    if (payload.partnerUserId && payload.partnerUserId === user.id) {
      return NextResponse.json({ success: false, message: 'Partner tidak boleh sama dengan Host.' }, { status: 400 });
    }

    if (payload.opponentUserId && payload.opponentUserId === user.id) {
      return NextResponse.json({ success: false, message: 'Sparring tidak boleh sama dengan Host.' }, { status: 400 });
    }

    if (!isDoubles && matchType === 'private' && !payload.opponentUserId && !payload.team1UserIds?.length) {
      return NextResponse.json({ success: false, message: 'Pilih sparring untuk pertandingan tunggal (1 vs 1).' }, { status: 400 });
    }

    if (isDoubles && matchType === 'private') {
      if (!payload.partnerUserId) {
        return NextResponse.json({ success: false, message: 'Pilih partner untuk pertandingan ganda dengan sparring pilihan.' }, { status: 400 });
      }
      if (!payload.opponentUserId || !payload.opponentPartnerUserId) {
        return NextResponse.json({ success: false, message: 'Pertandingan ganda dengan sparring pilihan wajib melengkapi 2 pemain sparring.' }, { status: 400 });
      }
    }

    if (isDoubles && matchType === 'open' && (payload.partnerUserId || payload.opponentUserId || payload.opponentPartnerUserId)) {
      return NextResponse.json({ success: false, message: 'Slot terbuka tidak dapat diisi pemain manual.' }, { status: 400 });
    }
  }

  // Kuota monetisasi dinonaktifkan untuk fase pertumbuhan 100-500 pengguna pertama (Unlimited)

  try {
    const matchId = await createOpenMatch(user.id, {
      ...payload,
      tournamentId: null,
      team1UserIds: usesExplicitTeams ? explicitTeam1 : undefined,
      team2UserIds: usesExplicitTeams ? explicitTeam2 : undefined,
      partnerUserId: usesExplicitTeams ? undefined : payload.partnerUserId,
      opponentUserId: usesExplicitTeams ? undefined : payload.opponentUserId,
      opponentPartnerUserId: usesExplicitTeams ? undefined : payload.opponentPartnerUserId,
      matchType: usesExplicitTeams ? 'private' : matchType,
    });
    void trackEvent(ANALYTICS_EVENTS.MATCH_CREATED, {
      userId: user.id,
      properties: { matchId, matchType: usesExplicitTeams ? 'private' : matchType, source: 'matches.create' },
    });
    return NextResponse.json({ success: true, matchId, message: 'Pertandingan dibuat.' });
  } catch (err) {
    logError('match.create.route', err, { userId: user.id, courtId: payload.courtId ?? null, courtName: payload.courtName ?? null });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(err, ERROR_CREATE_MATCH) },
      { status: 400 }
    );
  }
}