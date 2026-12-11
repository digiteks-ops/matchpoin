import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { logError } from "@/lib/errors";
import { readGroupPhoto } from "@/lib/matches/group-photo-core.mjs";
import {
  MATCH_PROOF_BUCKET,
  MATCH_RESULT_BUCKET,
} from "@/lib/storage/supabase";
import { recalculatePlayersFromHistory } from "@/lib/services/rating-service";

/**
 * Hapus pertandingan — satu jalur untuk Super Admin (/admin/settings?tab=matches)
 * dan host pembuat match (tombol Hapus pada panel rotasi/Mexicano).
 *
 * Otorisasi ditegakkan dua lapis: route memeriksa role, dan RPC
 * `admin_delete_match` memeriksa ulang aktor + kepemilikan + status hasil di
 * database. Host boleh menghapus match yang hasilnya masih `pending`, tetapi
 * tidak boleh menghapus hasil `confirmed`/`under_review`/`disputed`. Service ini
 * hanya menambah pekerjaan yang tidak bisa dilakukan SQL: membersihkan objek
 * storage dan menghitung ulang MPR pemain terdampak.
 */

export class MatchDeleteError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "MatchDeleteError";
    this.status = status;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Batas panjang alasan yang disimpan di audit log. */
export const MATCH_DELETE_REASON_MAX = 300;
/** Batas panjang konfirmasi ketik judul di UI admin. */
export const MATCH_DELETE_TITLE_MAX = 160;

export interface MatchDeleteSummary {
  matchId: string;
  title: string | null;
  storageRemoved: number;
  recalculatedPlayers: number;
}

interface MatchRow {
  id: string;
  title: string | null;
  organizer_id: string;
  status: string;
  tournament_id: string | null;
  metadata: Record<string, unknown> | null;
}

/** Pesan kebijakan dari RPC yang aman diteruskan ke pengguna. */
const POLICY_MESSAGE_RE =
  /^(Pertandingan tidak|Hanya Super Admin|Pertandingan yang sudah|Pertandingan turnamen|Aktor)/;

/** Bersihkan alasan yang dikirim ke audit log. */
export function normalizeDeleteReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MATCH_DELETE_REASON_MAX);
}

/**
 * Hapus satu pertandingan.
 *
 * @param actorId  User yang menjalankan aksi (Super Admin atau host pembuat).
 * @param matchId  ID pertandingan.
 * @param reason   Alasan opsional; untuk Super Admin route mewajibkannya.
 */
export async function deleteMatch(
  actorId: string,
  matchId: string,
  reason?: string | null,
  options: { confirmTitle?: string | null } = {}
): Promise<MatchDeleteSummary> {
  if (!UUID_RE.test(matchId)) {
    throw new MatchDeleteError("ID pertandingan tidak valid.", 400);
  }

  const admin = createAdminClient();
  if (!admin) {
    throw new MatchDeleteError("Konfigurasi server admin belum lengkap.", 500);
  }

  const { data: match, error: matchError } = await admin
    .from("matches")
    .select("id, title, organizer_id, status, tournament_id, metadata")
    .eq("id", matchId)
    .maybeSingle<MatchRow>();

  if (matchError) {
    logError("match.delete.lookup", matchError, { matchId, actorId });
    throw new MatchDeleteError("Pertandingan gagal dimuat.", 500);
  }
  if (!match) {
    throw new MatchDeleteError("Pertandingan tidak ditemukan.", 404);
  }

  const roles = await getUserRoles(actorId).catch((error) => {
    logError("match.delete.roles", error, { matchId, actorId });
    return [] as Awaited<ReturnType<typeof getUserRoles>>;
  });
  const isSuperAdmin = hasRole(roles, "super_admin");
  if (!isSuperAdmin && match.organizer_id !== actorId) {
    throw new MatchDeleteError(
      "Hanya Super Admin atau pembuat pertandingan yang dapat menghapus pertandingan.",
      403
    );
  }

  // Dialog admin meminta judul diketik ulang; tolak bila tidak sama persis.
  if (options.confirmTitle != null) {
    const expected = (match.title ?? "").trim();
    if (options.confirmTitle.trim() !== expected) {
      throw new MatchDeleteError(
        "Judul pertandingan yang diketik tidak cocok. Penghapusan dibatalkan.",
        400
      );
    }
  }

  // Foto bukti & foto bersama tidak punya FK ke matches: kumpulkan objeknya
  // sebelum baris match (dan metadata.group_photo) ikut terhapus.
  const photoKeys = await collectMatchPhotoKeys(admin, match);
  const participantIds = await collectParticipantIds(admin, matchId);

  const { data: counts, error: rpcError } = await admin.rpc("admin_delete_match", {
    p_match_id: matchId,
    p_actor: actorId,
    p_reason: normalizeDeleteReason(reason),
  });
  if (rpcError) {
    const message = rpcError.message || "";
    if (POLICY_MESSAGE_RE.test(message)) {
      throw new MatchDeleteError(message, 400);
    }
    logError("match.delete.rpc", rpcError, { matchId, actorId });
    throw new MatchDeleteError("Pertandingan gagal dihapus. Coba lagi.", 500);
  }

  const storageRemoved = await removeMatchStorage(photoKeys);

  // Baris rating_history match ini sudah hilang; MPR pemain harus dihitung ulang
  // dari riwayat yang tersisa. Peserta dibaca sebelum penghapusan karena
  // match_participants ikut CASCADE.
  let recalculatedPlayers = 0;
  try {
    const playerIds = Array.from(
      new Set([...participantIds, match.organizer_id].filter(Boolean))
    );
    if (playerIds.length > 0) {
      await recalculatePlayersFromHistory(playerIds, admin);
      recalculatedPlayers = playerIds.length;
    }
  } catch (error) {
    logError("match.delete.recalc", error, { matchId, actorId });
  }

  return {
    matchId,
    title: match.title,
    storageRemoved,
    recalculatedPlayers,
  };
}

async function collectParticipantIds(
  admin: SupabaseClient,
  matchId: string
): Promise<string[]> {
  const { data } = await admin
    .from("match_participants")
    .select("user_id")
    .eq("match_id", matchId);
  return (data ?? [])
    .map((row: { user_id?: string | null }) => row.user_id)
    .filter((id): id is string => Boolean(id));
}

/**
 * Object key yang harus dihapus dari bucket: foto bukti (semua versi di
 * `matches/{id}/proof/...`) dan foto bersama di metadata.
 */
async function collectMatchPhotoKeys(
  admin: SupabaseClient,
  match: MatchRow
): Promise<Array<{ bucket: string; key: string }>> {
  const keys: Array<{ bucket: string; key: string }> = [];

  const { data: resultRow } = await admin
    .from("match_results")
    .select("metadata")
    .eq("match_id", match.id)
    .maybeSingle<{ metadata: Record<string, unknown> | null }>();

  const proofs = resultRow?.metadata?.photo_proofs;
  if (Array.isArray(proofs)) {
    for (const key of proofs) {
      if (typeof key === "string" && key.startsWith(`matches/${match.id}/`) && !key.includes("..")) {
        keys.push({ bucket: MATCH_PROOF_BUCKET, key });
      }
    }
  }

  const groupPhoto = readGroupPhoto(match.metadata);
  if (groupPhoto) {
    keys.push({ bucket: MATCH_RESULT_BUCKET, key: groupPhoto.path });
  }

  return keys;
}

async function removeMatchStorage(
  keys: Array<{ bucket: string; key: string }>
): Promise<number> {
  if (keys.length === 0) return 0;
  const admin = createAdminClient();
  if (!admin) return 0;

  const byBucket = new Map<string, string[]>();
  for (const entry of keys) {
    const list = byBucket.get(entry.bucket) ?? [];
    list.push(entry.key);
    byBucket.set(entry.bucket, list);
  }

  let removed = 0;
  for (const [bucket, paths] of Array.from(byBucket.entries())) {
    // Best effort: kegagalan storage tidak boleh membatalkan penghapusan baris
    // yang sudah sukses di database.
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { data, error } = await admin.storage.from(bucket).remove(chunk);
      if (error) {
        logError("match.delete.storage", error, { bucket, count: chunk.length });
        continue;
      }
      removed += data?.length ?? chunk.length;
    }
  }
  return removed;
}