"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatRatingValue } from "@/lib/players/player-name-core.mjs";
import { Input } from "@/components/ui/input";
import {
  Search,
  ShieldCheck,
  AlertTriangle,
  Database,
  Wifi,
  Server,
  Activity,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import { paginationItems } from "@/lib/players/pagination";

const VALID_TABS = ["overview", "users", "matches"];

// Tab lama masih dipakai di bookmark/dashboard; arahkan ke tab gabungan.
const LEGACY_TABS: Record<string, string> = { players: "users" };

function resolveTab(value: string): string {
  const mapped = LEGACY_TABS[value] ?? value;
  return VALID_TABS.includes(mapped) ? mapped : "overview";
}

interface UserRow {
  id: string;
  email: string;
  full_name: string | null;
  created_at: string;
  roles: string;
  is_super_admin: number;
  is_admin: number;
}

interface PlayerRow {
  id: string;
  email: string;
  full_name: string | null;
  created_at: string;
  display_name: string | null;
  city_name: string | null;
  province: string | null;
  current_rating: number | string | null;
  matches_played: number | null;
  wins: number | null;
  losses: number | null;
  is_profile_public: boolean;
  profile_visibility: string;
  show_rating: boolean;
}

interface MatchRow {
  id: string;
  title: string;
  category: string;
  match_date: string;
  start_time: string;
  status: string;
  court_name: string | null;
  city_name: string | null;
  created_at: string;
  participant_count: number;
  host_name: string | null;
  participant_names: string[];
  created_by_host: boolean;
}

interface MatchListResponse {
  success: boolean;
  matches: MatchRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  message?: string;
}

interface SystemHealth {
  database?: "healthy" | "degraded" | "error";
  authentication?: "healthy" | "degraded" | "error";
  storage?: "healthy" | "degraded" | "error";
  realtime?: "healthy" | "degraded" | "error";
}

interface AdminSettingsClientProps {
  activeTab: string;
  initialUsers: UserRow[];
  initialPlayers: PlayerRow[];
  initialMatchTotal: number;
  initialSystemHealth: SystemHealth;
  /** Hanya Super Admin yang boleh menghapus akun. */
  canDeleteUsers: boolean;
  currentUserId: string;
}

export default function AdminSettingsClient({
  activeTab,
  initialUsers,
  initialPlayers,
  initialMatchTotal,
  initialSystemHealth,
  canDeleteUsers,
  currentUserId,
}: AdminSettingsClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState(resolveTab(activeTab));

  useEffect(() => {
    setTab(resolveTab(activeTab));
  }, [activeTab]);

  const handleTabChange = (value: string) => {
    setTab(value);
    router.replace(`/admin/settings?tab=${value}`);
  };

  const [users, setUsers] = useState(initialUsers);
  const [players, setPlayers] = useState(initialPlayers);
  const [systemHealth] = useState(initialSystemHealth);
  const [userSearch, setUserSearch] = useState("");
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 20;

  // --- Hapus pengguna (Super Admin) ---------------------------------------
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openDeleteDialog = (user: UserRow) => {
    setDeleteTarget(user);
    setDeleteConfirmText("");
    setDeleteError(null);
  };

  const closeDeleteDialog = () => {
    if (deleteBusy) return;
    setDeleteTarget(null);
    setDeleteConfirmText("");
    setDeleteError(null);
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    if (deleteConfirmText.trim().toLowerCase() !== deleteTarget.email.trim().toLowerCase()) {
      setDeleteError("Ketik alamat email pengguna dengan benar untuk konfirmasi.");
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/admin/users/${deleteTarget.id}`, { method: "DELETE" });
      const result = (await response.json().catch(() => null)) as
        | { success?: boolean; message?: string }
        | null;
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || "Gagal menghapus pengguna. Coba lagi.");
      }
      const deletedEmail = deleteTarget.email;
      setUsers((current) => current.filter((row) => row.id !== deleteTarget.id));
      setNotice(`Akun ${deletedEmail} berhasil dihapus.`);
      setDeleteTarget(null);
      setDeleteConfirmText("");
      router.refresh();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Gagal menghapus pengguna. Coba lagi.");
    } finally {
      setDeleteBusy(false);
    }
  };

  // --- Manajemen pertandingan: 20 baris/halaman + pencarian global ---------
  const [matchSearchInput, setMatchSearchInput] = useState("");
  const [matchQuery, setMatchQuery] = useState("");
  const [matchPage, setMatchPage] = useState(1);
  const [matchRows, setMatchRows] = useState<MatchRow[]>([]);
  const [matchTotal, setMatchTotal] = useState(initialMatchTotal);
  const [matchTotalPages, setMatchTotalPages] = useState(1);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchesLoaded, setMatchesLoaded] = useState(false);

  // --- Hapus pertandingan (Super Admin) ------------------------------------
  const [matchDeleteTarget, setMatchDeleteTarget] = useState<MatchRow | null>(null);
  const [matchDeleteTitle, setMatchDeleteTitle] = useState("");
  const [matchDeleteReason, setMatchDeleteReason] = useState("");
  const [matchDeleteBusy, setMatchDeleteBusy] = useState(false);
  const [matchDeleteError, setMatchDeleteError] = useState<string | null>(null);

  const openMatchDeleteDialog = (match: MatchRow) => {
    setMatchDeleteTarget(match);
    setMatchDeleteTitle("");
    setMatchDeleteReason("");
    setMatchDeleteError(null);
  };

  const closeMatchDeleteDialog = () => {
    if (matchDeleteBusy) return;
    setMatchDeleteTarget(null);
    setMatchDeleteTitle("");
    setMatchDeleteReason("");
    setMatchDeleteError(null);
  };

  const confirmDeleteMatch = async () => {
    if (!matchDeleteTarget) return;
    if (matchDeleteTitle.trim() !== matchDeleteTarget.title.trim()) {
      setMatchDeleteError("Ketik judul pertandingan dengan benar untuk konfirmasi.");
      return;
    }
    if (!matchDeleteReason.trim()) {
      setMatchDeleteError("Alasan penghapusan wajib diisi.");
      return;
    }
    setMatchDeleteBusy(true);
    setMatchDeleteError(null);
    try {
      const response = await fetch(`/api/admin/matches/${matchDeleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmTitle: matchDeleteTitle.trim(),
          reason: matchDeleteReason.trim(),
        }),
      });
      const result = (await response.json().catch(() => null)) as
        | { success?: boolean; message?: string }
        | null;
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || "Pertandingan gagal dihapus. Coba lagi.");
      }
      const deletedTitle = matchDeleteTarget.title;
      setMatchRows((current) => current.filter((row) => row.id !== matchDeleteTarget.id));
      setMatchTotal((current) => Math.max(0, current - 1));
      setNotice(`Pertandingan "${deletedTitle}" dihapus permanen.`);
      setMatchDeleteTarget(null);
      setMatchDeleteTitle("");
      setMatchDeleteReason("");
      router.refresh();
    } catch (error) {
      setMatchDeleteError(
        error instanceof Error ? error.message : "Pertandingan gagal dihapus. Coba lagi."
      );
    } finally {
      setMatchDeleteBusy(false);
    }
  };

  // Ketik = cari; jeda 350 ms supaya tidak memanggil API tiap ketukan.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMatchPage(1);
      setMatchQuery(matchSearchInput.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [matchSearchInput]);

  useEffect(() => {
    if (tab !== "matches") return;
    let active = true;
    const controller = new AbortController();

    async function loadMatches() {
      setMatchLoading(true);
      setMatchError(null);
      try {
        const params = new URLSearchParams({ page: String(matchPage) });
        if (matchQuery) params.set("q", matchQuery);
        const response = await fetch(`/api/admin/matches?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = (await response.json()) as MatchListResponse;
        if (!response.ok || !result.success) {
          throw new Error(result.message || "Respons daftar pertandingan tidak valid.");
        }
        if (!active) return;
        setMatchRows(result.matches ?? []);
        setMatchTotal(result.total ?? 0);
        setMatchTotalPages(result.totalPages ?? 1);
        // Server menjepit halaman di luar rentang; samakan state.
        if (result.page && result.page !== matchPage) setMatchPage(result.page);
        setMatchesLoaded(true);
      } catch (error) {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        setMatchError("Gagal memuat daftar pertandingan. Coba lagi.");
      } finally {
        if (active) setMatchLoading(false);
      }
    }

    void loadMatches();
    return () => {
      active = false;
      controller.abort();
    };
  }, [tab, matchPage, matchQuery]);

  const matchRangeStart = matchTotal === 0 ? 0 : (matchPage - 1) * 20 + 1;
  const matchRangeEnd = matchTotal === 0 ? 0 : matchRangeStart + matchRows.length - 1;

  // Satu tab untuk pengguna + pemain: akun tanpa baris player_ratings tetap
  // tampil (rating kosong), dan pemain dicocokkan lewat id akun yang sama.
  const playerById = new Map(players.map((player) => [player.id, player]));

  const search = userSearch.toLowerCase();

  const filteredUsers = users.filter((user) => {
    const player = playerById.get(user.id);
    return (
      user.email.toLowerCase().includes(search) ||
      (user.full_name || "").toLowerCase().includes(search) ||
      user.roles.toLowerCase().includes(search) ||
      (player?.display_name || "").toLowerCase().includes(search) ||
      (player?.city_name || "").toLowerCase().includes(search)
    );
  });

  const userTotalPages = Math.max(1, Math.ceil(filteredUsers.length / USER_PAGE_SIZE));
  const safeUserPage = Math.min(userPage, userTotalPages);
  const paginatedUsers = filteredUsers.slice(
    (safeUserPage - 1) * USER_PAGE_SIZE,
    safeUserPage * USER_PAGE_SIZE
  );
  const userRangeStart = filteredUsers.length === 0 ? 0 : (safeUserPage - 1) * USER_PAGE_SIZE + 1;
  const userRangeEnd = filteredUsers.length === 0 ? 0 : userRangeStart + paginatedUsers.length - 1;

  const getRoleBadges = (roles: string) => {
    const roleList = Array.from(new Set(roles.split(",").map((role) => role.trim()).filter(Boolean)));
    return roleList.map((role) => {
      if (role === "super_admin") return <Badge key={role} variant="destructive" className="gap-1"><ShieldCheck className="w-3 h-3" />Super Admin</Badge>;
      if (role === "admin") return <Badge key={role} variant="secondary" className="gap-1"><ShieldCheck className="w-3 h-3" />Admin</Badge>;
      if (role === "host") return <Badge key={role} variant="success">Host</Badge>;
      if (role === "player") return <Badge key={role} variant="outline">Pemain</Badge>;
      return null;
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "confirmed": return <Badge variant="success">Terkonfirmasi</Badge>;
      case "pending": return <Badge variant="secondary">Menunggu</Badge>;
      case "rejected": return <Badge variant="destructive">Ditolak</Badge>;
      case "completed": return <Badge variant="outline">Selesai</Badge>;
      case "cancelled": return <Badge variant="destructive">Dibatalkan</Badge>;
      case "registration_open": return <Badge variant="success">Pendaftaran Buka</Badge>;
      case "registration_closed": return <Badge variant="secondary">Pendaftaran Tutup</Badge>;
      case "in_progress": return <Badge variant="secondary">Sedang Berlangsung</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getHealthIcon = (status: "healthy" | "degraded" | "error" | undefined) => {
    switch (status) {
      case "healthy": return <Wifi className="w-5 h-5 text-emerald-600" />;
      case "degraded": return <AlertTriangle className="w-5 h-5 text-amber-600" />;
      case "error": return <Server className="w-5 h-5 text-red-600" />;
      default: return <Activity className="w-5 h-5 text-slate-400" />;
    }
  };

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold font-heading text-slate-900">Pengaturan Admin</h1>
            <p className="text-slate-600 mt-1 text-sm">Kelola user, pertandingan, dan sistem.</p>
          </div>
        </div>

        <Tabs value={tab} onValueChange={handleTabChange} className="space-y-6">
          <TabsList className="grid w-full grid-cols-3 items-stretch">
            <TabsTrigger
              value="overview"
              className="h-auto whitespace-normal px-1.5 py-2 text-center text-[11px] leading-snug sm:px-3 sm:text-sm"
            >
              Ringkasan Sistem
            </TabsTrigger>
            <TabsTrigger
              value="users"
              className="h-auto whitespace-normal px-1.5 py-2 text-center text-[11px] leading-snug sm:px-3 sm:text-sm"
            >
              Manajemen User
            </TabsTrigger>
            <TabsTrigger
              value="matches"
              className="h-auto whitespace-normal px-1.5 py-2 text-center text-[11px] leading-snug sm:px-3 sm:text-sm"
            >
              Manajemen Pertandingan
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <Card className="border-slate-200">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Database className="w-4 h-4 text-matchpoin-navy" />
                    Database Supabase
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex items-center gap-3">
                  {getHealthIcon(systemHealth.database)}
                  <div>
                    <p className="font-semibold text-slate-900">
                      {systemHealth.database === "healthy" ? "Sehat" : systemHealth.database === "degraded" ? "Terdegradasi" : "Error"}
                    </p>
                    <p className="text-xs text-slate-500">Koneksi PostgreSQL aktif</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Autentikasi Supabase
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex items-center gap-3">
                  {getHealthIcon(systemHealth.authentication)}
                  <div>
                    <p className="font-semibold text-slate-900">
                      {systemHealth.authentication === "healthy" ? "Sehat" : "Masalah"}
                    </p>
                    <p className="text-xs text-slate-500">Supabase Auth berfungsi</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Server className="w-4 h-4 text-blue-600" />
                    Penyimpanan R2
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex items-center gap-3">
                  {getHealthIcon(systemHealth.storage)}
                  <div>
                    <p className="font-semibold text-slate-900">
                      {systemHealth.storage === "healthy" ? "Sehat" : "Masalah"}
                    </p>
                    <p className="text-xs text-slate-500">Cloudflare R2 tersedia</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Activity className="w-4 h-4 text-purple-600" />
                    Realtime Supabase
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex items-center gap-3">
                  {getHealthIcon(systemHealth.realtime)}
                  <div>
                    <p className="font-semibold text-slate-900">
                      {systemHealth.realtime === "healthy" ? "Sehat" : "Masalah"}
                    </p>
                    <p className="text-xs text-slate-500">Notifikasi realtime aktif</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle>Statistik Cepat</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-center">
                  <div className="p-4 bg-slate-50 rounded-xl">
                    <p className="text-2xl font-extrabold font-heading text-matchpoin-navy">{users.length}</p>
                    <p className="text-xs text-slate-500">Total Pengguna</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-xl">
                    <p className="text-2xl font-extrabold font-heading text-emerald-600">{players.length}</p>
                    <p className="text-xs text-slate-500">Pemain Publik</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-xl">
                    <p className="text-2xl font-extrabold font-heading text-amber-600">{matchTotal}</p>
                    <p className="text-xs text-slate-500">Pertandingan</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="users">
            <Card className="border-slate-200">
              <CardHeader>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <CardTitle>Daftar User</CardTitle>
                  <div className="relative max-w-xs">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <Input
                      placeholder="Cari nama, email, role, atau kota..."
                      value={userSearch}
                      onChange={(e) => {
                        setUserSearch(e.target.value);
                        setUserPage(1);
                      }}
                      className="pl-9 bg-slate-50 border-slate-200 text-sm"
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {notice && (
                  <div
                    role="status"
                    className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800"
                  >
                    <span>{notice}</span>
                    <button
                      type="button"
                      onClick={() => setNotice(null)}
                      aria-label="Tutup notifikasi"
                      className="text-emerald-700 hover:text-emerald-900"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                        <th className="pb-2">Akun</th>
                        <th className="pb-2">Role</th>
                        <th className="pb-2">Kota</th>
                        <th className="pb-2">Rating</th>
                        <th className="pb-2">Rekor</th>
                        <th className="pb-2">Profil</th>
                        <th className="pb-2">Dibuat</th>
                        {canDeleteUsers && <th className="pb-2 text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedUsers.map((user) => {
                        const player = playerById.get(user.id);
                        // MPR setiap pemain terpublish: tidak lagi disembunyikan.
                        const hasRating = player?.current_rating !== null && player !== undefined;
                        return (
                          <tr key={user.id} className="hover:bg-slate-50">
                            <td className="py-3">
                              <p className="font-medium text-slate-900">
                                {user.full_name || player?.display_name || "Tanpa Nama"}
                              </p>
                              <p className="text-xs text-slate-500">{user.email}</p>
                            </td>
                            <td className="py-3">
                              <div className="flex flex-wrap gap-1">{getRoleBadges(user.roles)}</div>
                            </td>
                            <td className="py-3 text-xs text-slate-500">
                              {player?.city_name
                                ? `${player.city_name}${player.province ? `, ${player.province}` : ""}`
                                : "Belum diisi"}
                            </td>
                            <td className="py-3">
                              {hasRating ? (
                                <span className="font-bold text-matchpoin-navy">
                                  {formatRatingValue(player?.current_rating) ?? "—"}
                                </span>
                              ) : player ? (
                                <span className="text-slate-400 text-xs">Belum ada rating</span>
                              ) : (
                                <span className="text-slate-400 text-xs">Belum bertanding</span>
                              )}
                            </td>
                            <td className="py-3 text-xs text-slate-500">
                              {player
                                ? `${player.matches_played || 0} Main · ${player.wins || 0}W ${player.losses || 0}L`
                                : "-"}
                            </td>
                            <td className="py-3">
                              {player ? (
                                <Badge
                                  variant={player.is_profile_public ? "success" : "secondary"}
                                  className="text-[10px]"
                                >
                                  {player.is_profile_public ? "Publik" : "Privat"}
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">
                                  Tanpa Profil
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 text-xs text-slate-500">
                              {formatIndonesianDate(user.created_at, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </td>
                            {canDeleteUsers && (
                              <td className="py-3 text-right">
                                {user.id !== currentUserId && !user.is_super_admin ? (
                                  <button
                                    type="button"
                                    onClick={() => openDeleteDialog(user)}
                                    aria-label={`Hapus akun ${user.email}`}
                                    title="Hapus akun"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 transition-colors hover:border-red-300 hover:bg-red-50"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-300" aria-hidden="true">
                                    —
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {filteredUsers.length === 0 && (
                    <p className="text-center text-slate-500 py-8">Tidak ada pengguna ditemukan.</p>
                  )}
                </div>

                {filteredUsers.length > 0 && (
                  <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-slate-500">
                      Menampilkan {userRangeStart}–{userRangeEnd} dari {filteredUsers.length} pengguna
                    </p>

                    {userTotalPages > 1 && (
                      <nav
                        aria-label="Navigasi halaman pengguna"
                        className="flex flex-wrap items-center justify-center gap-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => setUserPage((current) => Math.max(1, current - 1))}
                          disabled={safeUserPage <= 1}
                          aria-label="Halaman sebelumnya"
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy disabled:pointer-events-none disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          <span className="hidden sm:inline">Sebelumnya</span>
                        </button>

                        {paginationItems(safeUserPage, userTotalPages).map((item, index) =>
                          item === "ellipsis" ? (
                            <span
                              key={`user-ellipsis-${index}`}
                              aria-hidden="true"
                              className="inline-flex h-9 min-w-9 items-center justify-center text-xs font-semibold text-slate-400"
                            >
                              …
                            </span>
                          ) : item === safeUserPage ? (
                            <span
                              key={item}
                              aria-current="page"
                              className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg border border-matchpoin-navy bg-matchpoin-navy px-2.5 text-xs font-semibold text-white"
                            >
                              {item}
                            </span>
                          ) : (
                            <button
                              key={item}
                              type="button"
                              onClick={() => setUserPage(item)}
                              aria-label={`Halaman ${item}`}
                              className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy"
                            >
                              {item}
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setUserPage((current) => Math.min(userTotalPages, current + 1))
                          }
                          disabled={safeUserPage >= userTotalPages}
                          aria-label="Halaman berikutnya"
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy disabled:pointer-events-none disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300"
                        >
                          <span className="hidden sm:inline">Berikutnya</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </nav>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="matches">
            <Card className="border-slate-200">
              <CardHeader>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Daftar Pertandingan</CardTitle>
                    <p className="mt-1 text-xs text-slate-500">
                      Maksimal 20 pertandingan per halaman. Cari judul pertandingan,
                      nama pemain, atau nama host.
                    </p>
                  </div>
                  <div className="relative w-full max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <Input
                      type="search"
                      placeholder="Cari judul, nama pemain, atau host..."
                      value={matchSearchInput}
                      onChange={(event) => setMatchSearchInput(event.target.value)}
                      className="pl-9 bg-slate-50 border-slate-200 text-sm"
                      aria-label="Cari pertandingan"
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {matchError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
                  >
                    {matchError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-400" aria-hidden="true" />
                    Dibuat oleh Host
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" aria-hidden="true" />
                    Dibuat oleh Pemain (bukan host)
                  </span>
                </div>

                {matchLoading && !matchesLoaded ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Memuat pertandingan...
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                          <th className="pb-2">Pertandingan</th>
                          <th className="pb-2">Host</th>
                          <th className="pb-2">Peserta</th>
                          <th className="pb-2">Tanggal & Waktu</th>
                          <th className="pb-2">Venue</th>
                          <th className="pb-2">Status</th>
                          <th className="pb-2">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {matchRows.map((match) => (
                          <tr
                            key={match.id}
                            className={
                              match.created_by_host
                                ? "border-l-4 border-l-indigo-400 bg-indigo-50/60 hover:bg-indigo-50"
                                : "border-l-4 border-l-amber-400 bg-amber-50/60 hover:bg-amber-50"
                            }
                          >
                            <td className="py-3 align-top">
                              <div className="flex items-center gap-2">
                                <p className="font-medium text-slate-900">{match.title}</p>
                                <span
                                  className={
                                    match.created_by_host
                                      ? "rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
                                      : "rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700"
                                  }
                                >
                                  {match.created_by_host ? "Host" : "Pemain"}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 capitalize">
                                {match.category.replace("_", " ")}
                              </p>
                            </td>
                            <td className="py-3 align-top text-xs text-slate-600">
                              {match.host_name || "-"}
                            </td>
                            <td className="py-3 align-top text-xs text-slate-600">
                              {match.participant_names.length > 0 ? (
                                <span title={match.participant_names.join(", ")}>
                                  {match.participant_names.slice(0, 3).join(", ")}
                                  {match.participant_names.length > 3 &&
                                    ` +${match.participant_names.length - 3}`}
                                </span>
                              ) : (
                                "-"
                              )}
                            </td>
                            <td className="py-3 align-top text-xs text-slate-500">
                              {formatIndonesianDate(match.match_date, {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                              })}
                              <br />
                              {formatIndonesianTime(`1970-01-01T${match.start_time}+08:00`)} WITA
                            </td>
                            <td className="py-3 align-top text-xs text-slate-500">
                              {match.court_name || "Belum ditetapkan"}
                              {match.city_name && `, ${match.city_name}`}
                            </td>
                            <td className="py-3 align-top">{getStatusBadge(match.status)}</td>
                            <td className="py-3 align-top">
                              <div className="flex flex-col gap-1 text-xs font-semibold">
                                <Link
                                  href={`/matches/${match.id}`}
                                  className="text-matchpoin-navy hover:underline"
                                >
                                  Detail
                                </Link>
                                <Link
                                  href={`/admin/matches/${match.id}/result`}
                                  className="text-emerald-700 hover:underline"
                                >
                                  Input Hasil
                                </Link>
                                {canDeleteUsers && (
                                  <button
                                    type="button"
                                    onClick={() => openMatchDeleteDialog(match)}
                                    className="inline-flex items-center gap-1 text-left text-red-600 hover:underline"
                                    aria-label={`Hapus pertandingan ${match.title}`}
                                    title="Hapus pertandingan (Super Admin)"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Hapus
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {matchRows.length === 0 && (
                      <p className="text-center text-slate-500 py-8">
                        {matchQuery
                          ? `Tidak ada pertandingan yang cocok dengan "${matchQuery}".`
                          : "Tidak ada pertandingan."}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-slate-500">
                    {matchTotal === 0 ? (
                      <>Tidak ada pertandingan.</>
                    ) : (
                      <>
                        Menampilkan <strong>{matchRangeStart}–{matchRangeEnd}</strong> dari{" "}
                        <strong>{matchTotal}</strong> pertandingan
                        {matchLoading && (
                          <Loader2 className="ml-2 inline h-3 w-3 animate-spin text-slate-400" />
                        )}
                      </>
                    )}
                  </p>

                  {matchTotalPages > 1 && (
                    <nav
                      aria-label="Navigasi halaman pertandingan"
                      className="flex flex-wrap items-center justify-center gap-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => setMatchPage((current) => Math.max(1, current - 1))}
                        disabled={matchPage <= 1 || matchLoading}
                        aria-label="Halaman sebelumnya"
                        className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy disabled:pointer-events-none disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span className="hidden sm:inline">Sebelumnya</span>
                      </button>

                      {paginationItems(matchPage, matchTotalPages).map((item, index) =>
                        item === "ellipsis" ? (
                          <span
                            key={`ellipsis-${index}`}
                            aria-hidden="true"
                            className="inline-flex h-9 min-w-9 items-center justify-center text-xs font-semibold text-slate-400"
                          >
                            …
                          </span>
                        ) : item === matchPage ? (
                          <span
                            key={item}
                            aria-current="page"
                            className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg border border-matchpoin-navy bg-matchpoin-navy px-2.5 text-xs font-semibold text-white"
                          >
                            {item}
                          </span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            onClick={() => setMatchPage(item)}
                            disabled={matchLoading}
                            aria-label={`Halaman ${item}`}
                            className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy disabled:pointer-events-none disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300"
                          >
                            {item}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setMatchPage((current) => Math.min(matchTotalPages, current + 1))
                        }
                        disabled={matchPage >= matchTotalPages || matchLoading}
                        aria-label="Halaman berikutnya"
                        className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy disabled:pointer-events-none disabled:border-slate-100 disabled:bg-slate-50 disabled:text-slate-300"
                      >
                        <span className="hidden sm:inline">Berikutnya</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </nav>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          </Tabs>

        {matchDeleteTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-match-title"
              className="relative w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <button
                type="button"
                onClick={closeMatchDeleteDialog}
                disabled={matchDeleteBusy}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 disabled:opacity-50"
                aria-label="Tutup"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="space-y-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <h3 id="delete-match-title" className="text-lg font-bold font-heading text-slate-900">
                  Hapus pertandingan?
                </h3>
                <p className="text-sm text-slate-600">
                  Pertandingan{" "}
                  <span className="font-semibold text-slate-900">{matchDeleteTarget.title}</span>{" "}
                  akan dihapus permanen beserta peserta, hasil, undangan, diskusi, serta EXP
                  yang pernah diberikan. MPR pemain terkait dihitung ulang. Tindakan ini
                  tidak dapat dibatalkan.
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="delete-match-confirm" className="text-xs font-semibold text-slate-600">
                  Ketik <span className="font-bold">{matchDeleteTarget.title}</span> untuk konfirmasi
                </label>
                <Input
                  id="delete-match-confirm"
                  autoComplete="off"
                  value={matchDeleteTitle}
                  onChange={(event) => setMatchDeleteTitle(event.target.value)}
                  disabled={matchDeleteBusy}
                  className="border-red-200 bg-red-50/40 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="delete-match-reason" className="text-xs font-semibold text-slate-600">
                  Alasan penghapusan (untuk audit)
                </label>
                <Input
                  id="delete-match-reason"
                  autoComplete="off"
                  placeholder="Mis. skor dimanipulasi / data uji"
                  value={matchDeleteReason}
                  onChange={(event) => setMatchDeleteReason(event.target.value)}
                  disabled={matchDeleteBusy}
                  className="text-sm"
                />
              </div>

              {matchDeleteError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                  {matchDeleteError}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeMatchDeleteDialog}
                  disabled={matchDeleteBusy}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={confirmDeleteMatch}
                  disabled={
                    matchDeleteBusy ||
                    !matchDeleteReason.trim() ||
                    matchDeleteTitle.trim() !== matchDeleteTarget.title.trim()
                  }
                  className="gap-1.5 bg-red-600 text-white hover:bg-red-700"
                >
                  {matchDeleteBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Hapus Permanen
                </Button>
              </div>
            </div>
          </div>
        )}

        {deleteTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-user-title"
              className="relative w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <button
                type="button"
                onClick={closeDeleteDialog}
                disabled={deleteBusy}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 disabled:opacity-50"
                aria-label="Tutup"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="space-y-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <h3 id="delete-user-title" className="text-lg font-bold font-heading text-slate-900">
                  Hapus akun pengguna?
                </h3>
                <p className="text-sm text-slate-600">
                  Akun <span className="font-semibold text-slate-900">{deleteTarget.email}</span> akan
                  dihapus permanen beserta data turunnya (partisipasi, riwayat rating, notifikasi, dan
                  match yang ia kelola). Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="delete-user-confirm" className="text-xs font-semibold text-slate-600">
                  Ketik <span className="font-bold">{deleteTarget.email}</span> untuk konfirmasi
                </label>
                <Input
                  id="delete-user-confirm"
                  autoComplete="off"
                  value={deleteConfirmText}
                  onChange={(event) => setDeleteConfirmText(event.target.value)}
                  disabled={deleteBusy}
                  className="border-red-200 bg-red-50/40 text-sm"
                />
              </div>

              {deleteError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                  {deleteError}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={closeDeleteDialog} disabled={deleteBusy}>
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={confirmDeleteUser}
                  disabled={
                    deleteBusy ||
                    deleteConfirmText.trim().toLowerCase() !== deleteTarget.email.trim().toLowerCase()
                  }
                  className="gap-1.5 bg-red-600 text-white hover:bg-red-700"
                >
                  {deleteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Hapus Permanen
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}