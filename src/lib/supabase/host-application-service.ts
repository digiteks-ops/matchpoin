import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { assignRole } from "@/lib/supabase/rbac-service";
import { createNotification } from "@/lib/notifications/notification-service";
import {
  getPlayerWhatsappNumber,
  isWhatsappConfigured,
  sendWhatsappMessage,
} from "@/lib/notifications/whatsapp-service";
import { logError } from "@/lib/errors";

export type HostApplicationStatus = "pending" | "approved" | "rejected";

export interface HostApplication {
  userId: string;
  status: HostApplicationStatus;
  note: string | null;
  requestedAt: string;
  reviewedAt: string | null;
}

export interface PendingHostApplication {
  userId: string;
  name: string;
  email: string | null;
  whatsapp: string | null;
  cityName: string | null;
  requestedAt: string;
  rating: number | null;
}

export interface ReviewedHostApplication extends PendingHostApplication {
  status: "approved" | "rejected";
  note: string | null;
  reviewedAt: string | null;
}

export class HostApplicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HostApplicationError";
  }
}

function admin() {
  const client = createAdminClient();
  if (!client) throw new HostApplicationError("Supabase service role tidak dikonfigurasi.");
  return client;
}

function toStatus(value: unknown): HostApplicationStatus | null {
  return value === "pending" || value === "approved" || value === "rejected" ? value : null;
}

/** Status pengajuan host milik satu pemain; null bila belum pernah mengajukan. */
export async function getHostApplicationStatus(
  userId: string
): Promise<HostApplicationStatus | null> {
  if (!userId) return null;
  try {
    const client = createAdminClient();
    if (!client) return null;
    const { data, error } = await client
      .from("host_applications")
      .select("status")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return toStatus((data as { status?: string } | null)?.status);
  } catch (error) {
    logError("host-application.status", error, { userId });
    return null;
  }
}

/** Pengajuan host milik satu pemain (lengkap) untuk halaman status. */
export async function getHostApplication(userId: string): Promise<HostApplication | null> {
  if (!userId) return null;
  try {
    const { data, error } = await admin()
      .from("host_applications")
      .select("user_id, status, note, requested_at, reviewed_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as {
      user_id: string;
      status: string;
      note: string | null;
      requested_at: string;
      reviewed_at: string | null;
    };
    const status = toStatus(row.status);
    if (!status) return null;
    return {
      userId: row.user_id,
      status,
      note: row.note ?? null,
      requestedAt: row.requested_at,
      reviewedAt: row.reviewed_at ?? null,
    };
  } catch (error) {
    logError("host-application.get", error, { userId });
    return null;
  }
}

interface ApplicationRow {
  user_id: string;
  status: string;
  note: string | null;
  requested_at: string;
  reviewed_at: string | null;
}

async function enrichApplications(rows: ApplicationRow[]): Promise<
  Array<PendingHostApplication & { status: HostApplicationStatus; note: string | null; reviewedAt: string | null }>
> {
  if (rows.length === 0) return [];
  const client = admin();
  const userIds = rows.map((row) => row.user_id);

  const [{ data: users }, { data: profiles }, { data: ratings }] = await Promise.all([
    client.from("users").select("id, full_name, email, phone, city_id").in("id", userIds),
    client.from("player_profiles").select("user_id, display_name").in("user_id", userIds),
    client.from("player_ratings").select("user_id, current_rating").in("user_id", userIds),
  ]);

  const cityIds = Array.from(
    new Set(
      ((users ?? []) as Array<{ city_id: string | null }>)
        .map((row) => row.city_id)
        .filter((value): value is string => Boolean(value))
    )
  );
  const { data: cities } = cityIds.length
    ? await client.from("cities").select("id, name").in("id", cityIds)
    : { data: [] as Array<{ id: string; name: string }> };

  const userById = new Map(
    ((users ?? []) as Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      phone: string | null;
      city_id: string | null;
    }>).map((row) => [row.id, row])
  );
  const displayNameById = new Map(
    ((profiles ?? []) as Array<{ user_id: string; display_name: string | null }>).map((row) => [
      row.user_id,
      row.display_name,
    ])
  );
  const ratingById = new Map(
    ((ratings ?? []) as Array<{ user_id: string; current_rating: number | string | null }>).map(
      (row) => [row.user_id, row.current_rating]
    )
  );
  const cityNameById = new Map(
    ((cities ?? []) as Array<{ id: string; name: string }>).map((row) => [row.id, row.name])
  );

  return rows.map((row) => {
    const user = userById.get(row.user_id);
    const ratingValue = ratingById.get(row.user_id);
    const rating =
      ratingValue === null || ratingValue === undefined ? null : Number(ratingValue);
    return {
      userId: row.user_id,
      name: displayNameById.get(row.user_id) || user?.full_name || "Pemain",
      email: user?.email ?? null,
      whatsapp: user?.phone ?? null,
      cityName: user?.city_id ? cityNameById.get(user.city_id) ?? null : null,
      requestedAt: row.requested_at,
      rating: Number.isFinite(rating) ? (rating as number) : null,
      status: toStatus(row.status) ?? "pending",
      note: row.note ?? null,
      reviewedAt: row.reviewed_at ?? null,
    };
  });
}

/** Semua pengajuan host yang menunggu keputusan Super Admin. */
export async function listPendingHostApplications(): Promise<PendingHostApplication[]> {
  const { data, error } = await admin()
    .from("host_applications")
    .select("user_id, status, note, requested_at, reviewed_at")
    .eq("status", "pending")
    .order("requested_at", { ascending: true });
  if (error) throw new HostApplicationError("Gagal memuat pengajuan host.");
  const enriched = await enrichApplications((data ?? []) as ApplicationRow[]);
  return enriched.map((row) => ({
    userId: row.userId,
    name: row.name,
    email: row.email,
    whatsapp: row.whatsapp,
    cityName: row.cityName,
    requestedAt: row.requestedAt,
    rating: row.rating,
  }));
}

/** Riwayat keputusan terakhir (approved/rejected) untuk halaman admin. */
export async function listReviewedHostApplications(
  limit = 20
): Promise<ReviewedHostApplication[]> {
  const { data, error } = await admin()
    .from("host_applications")
    .select("user_id, status, note, requested_at, reviewed_at")
    .in("status", ["approved", "rejected"])
    .order("reviewed_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new HostApplicationError("Gagal memuat riwayat pengajuan host.");
  const enriched = await enrichApplications((data ?? []) as ApplicationRow[]);
  return enriched.map((row) => ({
    userId: row.userId,
    name: row.name,
    email: row.email,
    whatsapp: row.whatsapp,
    cityName: row.cityName,
    requestedAt: row.requestedAt,
    rating: row.rating,
    status: row.status === "approved" ? "approved" : "rejected",
    note: row.note,
    reviewedAt: row.reviewedAt,
  }));
}

async function notifyDecision(
  userId: string,
  decision: "approved" | "rejected",
  note: string | null
): Promise<void> {
  const approved = decision === "approved";
  const title = approved ? "Pendaftaran Host Disetujui" : "Pendaftaran Host Ditolak";
  const message = approved
    ? "Selamat! Anda kini dapat mengelola komunitas dan membuat pertandingan sebagai host."
    : `Pendaftaran host Anda ditolak.${note ? ` Catatan admin: ${note}` : ""}`;

  try {
    await createNotification(userId, {
      type: "admin_announcement",
      title,
      message,
      data: { kind: "host_application", decision },
    });
  } catch (error) {
    logError("host-application.notify", error, { userId, decision });
  }

  if (!isWhatsappConfigured()) return;
  try {
    const number = await getPlayerWhatsappNumber(userId);
    if (!number) return;
    const result = await sendWhatsappMessage(number, `MATCHPOIN: ${title}. ${message}`);
    if (!result.sent) {
      logError("host-application.whatsapp", new Error(result.reason ?? "gagal"), { userId });
    }
  } catch (error) {
    logError("host-application.whatsapp", error, { userId });
  }
}

/**
 * Setujui atau tolak pengajuan host. Persetujuan memberi role host lewat RPC
 * `assign_role` (tercatat di role_audit_logs) lalu memberi tahu pemain lewat
 * notifikasi in-app dan WhatsApp bila gateway aktif.
 */
export async function reviewHostApplication(input: {
  userId: string;
  decision: "approved" | "rejected";
  actorId: string;
  note?: string | null;
}): Promise<void> {
  const { userId, decision, actorId } = input;
  const note = input.note?.trim() || null;
  if (!userId || !actorId) {
    throw new HostApplicationError("Pengajuan host tidak valid.");
  }
  if (decision !== "approved" && decision !== "rejected") {
    throw new HostApplicationError("Keputusan tidak valid.");
  }

  const { data: existing, error: existingError } = await admin()
    .from("host_applications")
    .select("user_id, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (existingError) throw new HostApplicationError("Gagal memeriksa pengajuan host.");
  if (!existing) throw new HostApplicationError("Pengajuan host tidak ditemukan.");

  if (decision === "approved") {
    await assignRole(userId, "host", actorId, "Pendaftaran host disetujui Super Admin");
  }

  const { error } = await admin()
    .from("host_applications")
    .update({
      status: decision,
      note,
      reviewed_at: new Date().toISOString(),
      reviewed_by: actorId,
    })
    .eq("user_id", userId);
  if (error) throw new HostApplicationError("Gagal menyimpan keputusan pengajuan host.");

  await notifyDecision(userId, decision, note);
}
