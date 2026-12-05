"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlayerName } from "@/components/players/player-name";
import { formatPlayerName } from "@/lib/players/player-name-core.mjs";
import { formatIndonesianDate } from "@/lib/utils";
import {
  ERROR_GENERIC,
  ERROR_NETWORK,
  isOffline,
  logError,
} from "@/lib/errors";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Search,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";

/** Daftar anggota di dasbor host: maksimal 10 pemain per halaman. */
const MEMBERS_PAGE_SIZE = 10;

interface CommunityMemberItem {
  id: string;
  user_id: string;
  role: string;
  joined_at: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  rating: number | null;
}

interface CandidatePlayer {
  userId: string;
  displayName: string;
  cityName: string;
  currentRating: number | null;
}

interface CommunityMemberManagerProps {
  communityId: string;
  members: CommunityMemberItem[];
  pendingInvites: CommunityJoinRequestItem[];
  candidates: CandidatePlayer[];
}

interface CommunityJoinRequestItem {
  id: string;
  user_id: string;
  requested_at: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  rating: number | null;
}

function memberName(member: CommunityMemberItem): string {
  return member.full_name || member.email || "Pemain";
}

function initialOf(value: string): string {
  return value.trim().charAt(0).toUpperCase() || "P";
}

export function CommunityMemberManager({
  communityId,
  members,
  pendingInvites,
  candidates,
}: CommunityMemberManagerProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [memberPage, setMemberPage] = useState(1);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const memberIds = useMemo(
    () => new Set(members.map((member) => member.user_id)),
    [members]
  );

  const invitedIds = useMemo(
    () => new Set(pendingInvites.map((invite) => invite.user_id)),
    [pendingInvites]
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return candidates
      .filter(
        (candidate) =>
          !memberIds.has(candidate.userId) && !invitedIds.has(candidate.userId)
      )
      .filter((candidate) =>
        needle ? candidate.displayName.toLowerCase().includes(needle) : true
      )
      .slice(0, 20);
  }, [candidates, memberIds, invitedIds, query]);

  // Pencarian & paginasi daftar anggota (bukan pencarian undangan di atas).
  const filteredMembers = useMemo(() => {
    const needle = memberQuery.trim().toLowerCase();
    if (!needle) return members;
    return members.filter((member) =>
      memberName(member).toLowerCase().includes(needle)
    );
  }, [members, memberQuery]);

  const memberTotalPages = Math.max(
    1,
    Math.ceil(filteredMembers.length / MEMBERS_PAGE_SIZE)
  );
  const currentMemberPage = Math.min(Math.max(1, memberPage), memberTotalPages);
  const memberStart = (currentMemberPage - 1) * MEMBERS_PAGE_SIZE;
  const visibleMembers = filteredMembers.slice(
    memberStart,
    memberStart + MEMBERS_PAGE_SIZE
  );

  const addMember = async (candidate: CandidatePlayer) => {
    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setAddingId(candidate.userId);
    try {
      const response = await fetch(`/api/communities/${communityId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: candidate.userId }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        invited?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      const formatted = formatPlayerName(
        candidate.displayName,
        candidate.currentRating
      );
      setSuccess(
        json.invited === false
          ? `${formatted} ditambahkan ke komunitas.`
          : `Undangan dikirim ke ${formatted}. Menunggu konfirmasi pemain.`
      );
      setQuery("");
      router.refresh();
    } catch (err) {
      logError("community.member.add.ui", err, {
        communityId,
        playerId: candidate.userId,
      });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setAddingId(null);
    }
  };

  const removeMember = async (member: CommunityMemberItem) => {
    const name = memberName(member);
    const formattedName = formatPlayerName(name, member.rating);
    if (!window.confirm(`Keluarkan ${formattedName} dari komunitas?`)) return;

    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setRemovingId(member.user_id);
    try {
      const response = await fetch(
        `/api/communities/${communityId}/members?playerId=${member.user_id}`,
        { method: "DELETE" }
      );
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setSuccess(`${formattedName} dikeluarkan dari komunitas.`);
      router.refresh();
    } catch (err) {
      logError("community.member.remove.ui", err, {
        communityId,
        playerId: member.user_id,
      });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setRemovingId(null);
    }
  };

  const cancelInvite = async (invite: CommunityJoinRequestItem) => {
    const name = invite.full_name || invite.email || "Pemain";
    const formattedName = formatPlayerName(name, invite.rating);
    if (!window.confirm(`Batalkan undangan untuk ${formattedName}?`)) return;

    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setCancelingId(invite.user_id);
    try {
      const response = await fetch(
        `/api/communities/${communityId}/members?playerId=${invite.user_id}`,
        { method: "DELETE" }
      );
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setSuccess(`Undangan untuk ${formattedName} dibatalkan.`);
      router.refresh();
    } catch (err) {
      logError("community.invite.cancel.ui", err, {
        communityId,
        playerId: invite.user_id,
      });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setCancelingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="member-search">Undang Pemain</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="member-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari nama pemain untuk diundang..."
            className="pl-9"
          />
        </div>
        {filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            Tidak ada pemain yang bisa diundang.
          </p>
        ) : (
          <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {filtered.map((candidate) => (
              <li
                key={candidate.userId}
                className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">
                  {initialOf(candidate.displayName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-800">
                    <PlayerName name={candidate.displayName} rating={candidate.currentRating} ratingClassName="font-medium text-[10px] text-slate-500" />
                  </span>
                  <span className="block text-[10px] text-slate-400">
                    {candidate.cityName}
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={addingId !== null}
                  onClick={() => void addMember(candidate)}
                  className="gap-1 text-[11px]"
                >
                  {addingId === candidate.userId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  Undang
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pendingInvites.length > 0 && (
        <div className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
            <Clock className="h-3.5 w-3.5" />
            Undangan Menunggu Konfirmasi
          </h4>
          <ul className="space-y-1.5">
            {pendingInvites.map((invite) => {
              const name = invite.full_name || invite.email || "Pemain";
              return (
                <li
                  key={invite.id}
                  className="flex items-center gap-3 rounded-xl border border-amber-100 bg-amber-50/50 p-2.5"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">
                    {initialOf(name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-slate-800">
                      <PlayerName
                        name={name}
                        rating={invite.rating}
                        ratingClassName="font-medium text-[10px] text-slate-500"
                      />
                    </span>
                    <span className="block text-[10px] text-slate-400">
                      Menunggu jawaban pemain · Diundang{" "}
                      {formatIndonesianDate(invite.requested_at, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={cancelingId !== null}
                    onClick={() => void cancelInvite(invite)}
                    className="gap-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                  >
                    {cancelingId === invite.user_id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    Batalkan
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
            <Users className="h-3.5 w-3.5" />
            Anggota Komunitas
          </h4>
          <Badge variant="secondary" className="text-[10px]">
            {members.length}
          </Badge>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="community-member-search"
            value={memberQuery}
            onChange={(event) => {
              setMemberQuery(event.target.value);
              setMemberPage(1);
            }}
            placeholder="Cari anggota komunitas..."
            aria-label="Cari anggota komunitas"
            className="pl-9"
          />
        </div>

        {members.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            Belum ada anggota. Undang pemain lewat pencarian di atas.
          </p>
        ) : filteredMembers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            Tidak ada anggota yang cocok dengan pencarian &ldquo;{memberQuery.trim()}&rdquo;.
          </p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {visibleMembers.map((member) => {
                const name = memberName(member);
                return (
                  <li
                    key={member.id}
                    className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-matchpoin-navy text-xs font-bold text-matchpoin-tennis">
                      {initialOf(name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-800">
                        <PlayerName name={name} rating={member.rating} ratingClassName="font-medium text-[10px] text-slate-500" />
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        {member.role === "host" ? "Host" : "Pemain"} · Bergabung{" "}
                        {formatIndonesianDate(member.joined_at, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={removingId !== null}
                      onClick={() => void removeMember(member)}
                      className="gap-1 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      {removingId === member.user_id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UserMinus className="h-3.5 w-3.5" />
                      )}
                      Keluarkan
                    </Button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-slate-500">
                Menampilkan {memberStart + 1}–{memberStart + visibleMembers.length} dari{" "}
                {filteredMembers.length} anggota
              </p>
              {memberTotalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={currentMemberPage <= 1}
                    onClick={() => setMemberPage(currentMemberPage - 1)}
                    className="gap-1 text-[11px]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Sebelumnya
                  </Button>
                  <span className="px-1 text-[11px] font-semibold text-slate-600">
                    {currentMemberPage} / {memberTotalPages}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={currentMemberPage >= memberTotalPages}
                    onClick={() => setMemberPage(currentMemberPage + 1)}
                    className="gap-1 text-[11px]"
                  >
                    Berikutnya
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-rose-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {success && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {success}
        </p>
      )}
    </div>
  );
}
