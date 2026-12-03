// Tujuan klik notifikasi. Dipakai bersama oleh lonceng notifikasi dan halaman
// /notifications supaya keduanya tidak lagi menduplikasi aturan per tipe —
// sebelumnya beberapa tipe (mis. `player_joined` untuk permohonan slot
// pertandingan) tidak punya tujuan sama sekali sehingga klik tidak berefek.

const MATCH_RESULT_TYPES = new Set([
  "challenge_accepted",
  "challenge_rejected",
  "challenge_expired",
  "player_joined",
  "result_submitted",
  "result_confirmed",
  "result_disputed",
  "result_resolved",
]);

/** Ambil id rujukan dari kolom `reference_id` atau dari `data` notifikasi. */
function referenceOf(notification) {
  const direct = notification?.referenceId;
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  const data = notification?.data ?? {};
  for (const key of ["matchId", "communityId", "requestId", "tournamentId"]) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function isString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Path halaman terkait notifikasi, atau `null` bila tidak ada halaman tujuan
 * (mis. pengumuman admin tanpa rujukan).
 *
 * @param {{ type?: string | null, referenceId?: string | null, data?: Record<string, unknown> | null } | null | undefined} notification
 * @returns {string | null}
 */
export function resolveNotificationTarget(notification) {
  const type = isString(notification?.type) ? notification.type.trim() : "";
  if (!type) return null;

  const data = notification?.data ?? {};
  const reference = referenceOf(notification);

  // Undangan pertandingan punya halaman jawaban tersendiri.
  if (type === "match_invitation") {
    return reference ? `/undangan/${reference}` : null;
  }

  // Tantangan, permohonan bergabung (slot pertandingan), pembatalan, dan semua
  // notifikasi hasil menuju detail pertandingan.
  if (type.startsWith("match") || MATCH_RESULT_TYPES.has(type)) {
    return reference ? `/matches/${reference}` : null;
  }

  if (type.startsWith("tournament")) return "/tournament";

  // Pengajuan bergabung / keputusan undangan diputuskan di dasbor host.
  if (type === "community_join_request" || type === "community_invite_decision") {
    return "/host";
  }

  if (type === "community_invite" || type === "community_join_decision") {
    return reference ? `/communities/${reference}` : null;
  }

  // Pengajuan host tambahan diputuskan host utama di dasbor host; pendaftaran
  // komunitas baru diputuskan Super Admin.
  if (type === "community_host_request") {
    return data.kind === "new" ? "/admin/communities" : "/host";
  }

  if (type === "community_host_decision") {
    const approved = data.approved === true;
    const communityId = isString(data.communityId) ? data.communityId.trim() : reference;
    if (approved && communityId) return `/communities/${communityId}`;
    return approved ? "/host" : "/jadi-host";
  }

  return null;
}
