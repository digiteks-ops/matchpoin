"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Swords,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PlayerPicker, type PlayerOption } from "@/components/matches/player-picker";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_CITY_NAME, DEFAULT_PROVINCE } from "@/lib/constants/location";
import { ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { timeToMinutes, toPlatformIsoString } from "@/lib/utils";
import {
  HOST_ROLE_LABELS,
  MATCH_GENDER_LABELS,
  MATCH_KIND_LABELS,
  REPEAT_DAY_LABELS,
  categoryForHostMatch,
  type HostRole,
  type MatchCategory,
  type MatchGender,
  type MatchKind,
} from "@/lib/matches/constants";
import {
  defaultOpenSlotsForKind,
  minOpenSlotsForKind,
  minimumPlayersForKind,
  type MatchFormat,
} from "@/lib/matches/host-match-core.mjs";

export interface CommunityOption {
  id: string;
  name: string;
}

export interface CityOption {
  id: string;
  name: string;
  province: string;
}

export type CreateMode = "open" | "challenge";

export interface MatchWizardProps {
  communities: CommunityOption[];
  cities: CityOption[];
  defaultProvince: string;
  defaultCity: string;
  currentUserId: string;
  isHost?: boolean;
  isAdmin?: boolean;
  inviteUserId?: string;
  inviteName?: string;
  initialCategory?: MatchCategory;
}

// Wizard diringkas menjadi lima langkah. Komunitas digabung dengan jenis,
// privasi/gender/MPR menjadi satu langkah peserta, dan pengulangan digabung
// dengan peran host agar pembuatan pertandingan lebih cepat.
const STEPS = [
  { id: 1, title: "Format", hint: "Komunitas dan jenis pertandingan" },
  { id: 2, title: "Mode & Pemain", hint: "Open Match / Ajak Sparring, slot & pemain" },
  { id: 3, title: "Jadwal & Lokasi", hint: "Tanggal, jam, durasi, lapangan" },
  { id: 4, title: "Peserta", hint: "Privasi, gender, rentang MPR" },
  { id: 5, title: "Pengulangan", hint: "Jadwal berulang dan Carikan Sparring" },
] as const;

const MATCH_KIND_OPTIONS: Array<{ id: MatchKind; desc: string; comingSoon?: boolean }> = [
  { id: "single", desc: "1 vs 1. Cocok untuk uji tanding cepat." },
  { id: "double", desc: "2 vs 2. Empat pemain dalam satu lapangan." },
  { id: "coaching", desc: "Sesi latihan bersama host sebagai pelatih.", comingSoon: true },
];

const GENDER_OPTIONS: MatchGender[] = ["male", "female", "any"];

function initialKindFromCategory(category?: MatchCategory): MatchKind {
  return category?.includes("doubles") ? "double" : "single";
}

function initialGenderFromCategory(category?: MatchCategory): MatchGender {
  if (category?.startsWith("mens_")) return "male";
  if (category?.startsWith("womens_")) return "female";
  return "any";
}

function minutesToTime(minutes: number): string {
  const normalized = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function durationFromTimes(start: string, end: string): string | null {
  const startMinutes = timeToMinutes(start);
  const endMinutes = timeToMinutes(end);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return null;
  const hours = (endMinutes - startMinutes) / 60;
  return Number.isInteger(hours) ? String(hours) : String(Number(hours.toFixed(2)));
}

function matchLocationOption(value: string | null | undefined, options: string[]): string | null {
  if (!value) return null;
  const normalized = value
    .toLowerCase()
    .replace(/^(kota|kabupaten|kab\.?)\s+/i, "")
    .trim();
  return options.find((option) => option.toLowerCase() === normalized) ?? null;
}

interface LocationSuggestion {
  name: string;
  address: string;
  province: string | null;
  city: string | null;
  source: "google" | "osm";
}

export function MatchWizard({
  communities,
  cities,
  defaultProvince,
  defaultCity,
  currentUserId,
  isHost = false,
  isAdmin = false,
  inviteUserId,
  inviteName,
  initialCategory,
}: MatchWizardProps) {
  const router = useRouter();

  const initialKind = initialKindFromCategory(initialCategory);
  const initialMode: CreateMode = isAdmin || inviteUserId ? "challenge" : "open";

  const [step, setStep] = useState(1);
  const [communityId, setCommunityId] = useState("");
  const [matchKind, setMatchKind] = useState<MatchKind>(initialKind);
  const [createMode, setCreateMode] = useState<CreateMode>(initialMode);
  const [title, setTitle] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [startTime, setStartTime] = useState("16:00");
  const [endTime, setEndTime] = useState("17:30");
  const [durationHours, setDurationHours] = useState("1.5");
  const [province, setProvince] = useState(defaultProvince || DEFAULT_PROVINCE);
  const [cityName, setCityName] = useState(defaultCity || DEFAULT_CITY_NAME);
  const [courtName, setCourtName] = useState("");
  const [locationSuggestions, setLocationSuggestions] = useState<LocationSuggestion[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [openSlots, setOpenSlots] = useState(() =>
    String(defaultOpenSlotsForKind(initialKind, "host_and_play"))
  );
  const [isPrivate, setIsPrivate] = useState(initialMode === "challenge");
  const [minRating, setMinRating] = useState("");
  const [maxRating, setMaxRating] = useState("");
  const [gender, setGender] = useState<MatchGender>(() =>
    initialGenderFromCategory(initialCategory)
  );
  const [repeatMode, setRepeatMode] = useState<"none" | "days" | "weekly">("none");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [occurrences, setOccurrences] = useState(4);
  const [hostRole, setHostRole] = useState<HostRole>("host_and_play");
  const [matchFinder, setMatchFinder] = useState(false);

  // Ajak Sparring & Admin state
  const [players, setPlayers] = useState<PlayerOption[]>([]);
  const [playersLoading, setPlayersLoading] = useState(false);
  const [teamACaptainUserId, setTeamACaptainUserId] = useState(isAdmin ? "" : currentUserId);
  const [partnerUserId, setPartnerUserId] = useState("");
  // Format Open Match ganda: "mexicano" merotasi pasangan, "fix_partner"
  // mengunci pasangan yang host pilih sejak pembuatan pertandingan.
  const [openMatchFormat, setOpenMatchFormat] = useState<"mexicano" | "fix_partner">("mexicano");
  const [fixedPairs, setFixedPairs] = useState<Array<[string, string]>>([]);
  const [opponentUserId, setOpponentUserId] = useState(inviteUserId ?? "");
  const [opponentPartnerUserId, setOpponentPartnerUserId] = useState("");
  const [team1Score, setTeam1Score] = useState("");
  const [team2Score, setTeam2Score] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPlayers() {
      setPlayersLoading(true);
      try {
        const supabase = createClient();
        let query = supabase
          .from("public_players")
          .select("user_id, display_name, gender")
          .order("display_name", { ascending: true })
          .limit(200);
        if (!isAdmin && currentUserId) {
          query = query.neq("user_id", currentUserId);
        }
        const { data } = await query;
        if (cancelled) return;
        const rows = (data ?? []) as {
          user_id: string;
          display_name: string | null;
          gender: string | null;
        }[];
        setPlayers(
          rows.map((player) => ({
            user_id: player.user_id,
            display_name: player.display_name || "Pemain MATCHPOIN",
            gender: player.gender ?? null,
          }))
        );
      } catch {
        if (!cancelled) setPlayers([]);
      } finally {
        if (!cancelled) setPlayersLoading(false);
      }
    }
    loadPlayers();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, isAdmin]);

  const provinceOptions = useMemo(
    () => Array.from(new Set(cities.map((city) => city.province).filter(Boolean))).sort(),
    [cities]
  );
  const cityOptions = useMemo(
    () =>
      Array.from(
        new Set(
          cities
            .filter((city) => !province || city.province === province)
            .map((city) => city.name)
            .filter(Boolean)
        )
      ).sort(),
    [cities, province]
  );

  // Cari saran lokasi hanya saat pengguna sedang mengetik. Bila tidak ada
  // hasil (mis. Google Maps belum dikonfigurasi), input tetap bisa diisi manual.
  useEffect(() => {
    const query = courtName.trim();
    if (!locationOpen || query.length < 3) {
      setLocationSuggestions([]);
      setLocationLoading(false);
      return;
    }

    setLocationSuggestions([]);
    setLocationLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query });
        if (province) params.set("province", province);
        if (cityName) params.set("city", cityName);
        const response = await fetch(`/api/locations/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("location search failed");
        const json = (await response.json()) as { suggestions?: LocationSuggestion[] };
        if (controller.signal.aborted) return;
        setLocationSuggestions(Array.isArray(json.suggestions) ? json.suggestions.slice(0, 6) : []);
      } catch {
        if (!controller.signal.aborted) setLocationSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setLocationLoading(false);
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cityName, courtName, locationOpen, province]);

  const isDoubles = matchKind === "double";
  const isChallengeMatch = !isAdmin && createMode === "challenge";
  const canAttachCommunity = !isAdmin && isHost && communities.length > 0;
  // Fix Partner tersedia untuk ganda Open Match, baik host ikut bermain maupun
  // hanya mengelola. Host yang tidak bermain tetap dapat mengunci pasangan
  // pemain lain.
  const canFixPartner = !isAdmin && !isChallengeMatch && isDoubles;
  const isFixPartnerActive = canFixPartner && openMatchFormat === "fix_partner";

  const slotsLocked = matchKind === "coaching";
  const minTotalPlayers = minimumPlayersForKind(matchKind);
  const lockedPairCount = isFixPartnerActive ? fixedPairs.length : 0;
  const lockedPlayerCount = lockedPairCount * 2;
  const minSlots = isFixPartnerActive
    ? Math.max(0, minTotalPlayers - lockedPlayerCount)
    : minOpenSlotsForKind(matchKind, hostRole);
  // Open Match selalu memakai rotasi Mexicano. Mode Ajak Sparring tetap memakai
  // format standar karena sparringnya sudah ditentukan saat pembuatan.
  const effectiveFormat: MatchFormat =
    isChallengeMatch || isAdmin ? "standard" : "mexicano";

  const lockedPairIds = useMemo(() => {
    const ids = new Set<string>();
    for (const pair of fixedPairs) {
      for (const id of pair) if (id) ids.add(id);
    }
    return ids;
  }, [fixedPairs]);

  const addFixedPair = () => {
    if (fixedPairs.length >= 8) return;
    setFixedPairs((current) => [...current, ["", ""]]);
  };

  const removeFixedPair = (index: number) => {
    setFixedPairs((current) => current.filter((_, position) => position !== index));
  };

  const updateFixedPair = (index: number, slot: 0 | 1, value: string) => {
    setFixedPairs((current) =>
      current.map((pair, position) => {
        if (position !== index) return pair;
        return slot === 0 ? [value, pair[1]] : [pair[0], value];
      })
    );
  };

  const autoTitle = useMemo(() => {
    const kindLabel = MATCH_KIND_LABELS[matchKind].split(" (")[0];
    const place = courtName.trim();
    return place ? `${kindLabel} di ${place}` : kindLabel;
  }, [courtName, matchKind]);

  const changeKind = (next: MatchKind) => {
    setMatchKind(next);
    setOpenSlots(
      String(Math.max(defaultOpenSlotsForKind(next, hostRole), minOpenSlotsForKind(next, hostRole)))
    );
    if (next === "coaching") setHostRole("host_only");
    if (next !== "double") {
      setOpenMatchFormat("mexicano");
      setFixedPairs([]);
    }
    if (next === "single") {
      setPartnerUserId("");
      setOpponentPartnerUserId("");
    }
  };

  const changeMode = (next: CreateMode) => {
    if (isAdmin) return;
    setCreateMode(next);
    setOpenMatchFormat("mexicano");
    setFixedPairs([]);
    if (next === "open") {
      setOpponentUserId("");
      setPartnerUserId("");
      setOpponentPartnerUserId("");
      setIsPrivate(false);
    } else {
      setHostRole("host_and_play");
      setMatchFinder(false);
      setIsPrivate(true);
    }
  };

  const changeHostRole = (next: HostRole) => {
    if ((isChallengeMatch || isAdmin) && next === "host_only") return;
    setHostRole(next);
    if (next === "host_only") {
      setPartnerUserId("");
      // Host tidak bermain, sehingga tidak ada pasangan yang dikunci ke host.
      setOpenMatchFormat("mexicano");
      setFixedPairs([]);
    }
    if (matchKind !== "coaching") {
      setOpenSlots(
        String(Math.max(defaultOpenSlotsForKind(matchKind, next), minOpenSlotsForKind(matchKind, next)))
      );
    }
  };

  const changeOpenMatchFormat = (next: "mexicano" | "fix_partner") => {
    if (!canFixPartner) return;
    setOpenMatchFormat(next);
    if (next === "fix_partner") {
      // Baris pertama dikunci ke host saat host ikut bermain.
      setFixedPairs(
        hostRole === "host_and_play" && currentUserId ? [[currentUserId, ""]] : [["", ""]]
      );
      setOpenSlots(String(Math.max(0, minTotalPlayers - 2)));
    } else {
      setFixedPairs([]);
      setOpenSlots(
        String(Math.max(defaultOpenSlotsForKind(matchKind, hostRole), minOpenSlotsForKind(matchKind, hostRole)))
      );
    }
  };

  const validateStep = (current: number): string | null => {
    if (current === 3) {
      if (!matchDate) return "Tanggal pertandingan wajib diisi.";
      if (!startTime || !endTime) return "Jam mulai dan jam selesai wajib diisi.";
      const start = timeToMinutes(startTime);
      const end = timeToMinutes(endTime);
      if (start === null || end === null) return "Jam pertandingan tidak valid.";
      if (end <= start) return "Jam selesai harus setelah jam mulai.";
      if (end - start > 12 * 60) return "Durasi pertandingan maksimal 12 jam.";
      if (durationHours !== "") {
        const duration = Number(durationHours);
        if (!Number.isFinite(duration) || duration <= 0) {
          return "Durasi harus lebih dari 0 jam.";
        }
        if (duration > 12) return "Durasi pertandingan maksimal 12 jam.";
      }
      if (!courtName.trim()) return "Nama lapangan wajib diisi.";
      if (!province) return "Pilih provinsi lokasi pertandingan.";
      if (!cityName) return "Pilih kota/kabupaten lokasi pertandingan.";
      const startsAt = toPlatformIsoString(matchDate, startTime);
      if (!startsAt || new Date(startsAt).getTime() < Date.now()) {
        return "Jadwal pertandingan harus di waktu yang akan datang.";
      }
    }
    if (current === 2) {
      if (isAdmin) {
        const team1 = isDoubles ? [teamACaptainUserId, partnerUserId] : [teamACaptainUserId];
        const team2 = isDoubles ? [opponentUserId, opponentPartnerUserId] : [opponentUserId];
        if (team1.some((id) => !id) || team2.some((id) => !id)) {
          return isDoubles
            ? "Lengkapi 2 pemain Team A dan 2 pemain Team B."
            : "Pilih pemain Team A dan pemain Team B.";
        }
        if (new Set([...team1, ...team2]).size !== team1.length + team2.length) {
          return "Setiap pemain hanya boleh mengisi satu posisi.";
        }
        const hasAnyScore = team1Score !== "" || team2Score !== "";
        if (hasAnyScore && (team1Score === "" || team2Score === "")) {
          return "Isi skor Team A dan Team B, atau kosongkan keduanya.";
        }
        if (
          hasAnyScore &&
          (!Number.isInteger(Number(team1Score)) ||
            !Number.isInteger(Number(team2Score)) ||
            Number(team1Score) < 0 ||
            Number(team2Score) < 0)
        ) {
          return "Skor harus berupa angka bulat 0 atau lebih.";
        }
        if (hasAnyScore && Number(team1Score) === Number(team2Score)) {
          return "Pertandingan tenis tidak boleh berakhir seri.";
        }
      } else if (isChallengeMatch) {
        const needed = isDoubles
          ? [
              { value: partnerUserId, message: "Pilih partner untuk Team A." },
              { value: opponentUserId, message: "Pilih pemain yang ingin Anda ajak sparring." },
              { value: opponentPartnerUserId, message: "Pilih partner sparring untuk Team B." },
            ]
          : [{ value: opponentUserId, message: "Pilih pemain yang ingin Anda ajak sparring." }];
        const missing = needed.find((slot) => !slot.value);
        if (missing) return missing.message;
        const chosen = isDoubles
          ? [partnerUserId, opponentUserId, opponentPartnerUserId]
          : [opponentUserId];
        if (currentUserId && chosen.includes(currentUserId)) {
          return "Anda tidak dapat mengajak sparring diri sendiri.";
        }
        if (new Set(chosen).size !== chosen.length) {
          return "Setiap pemain hanya boleh mengisi satu posisi.";
        }
      } else {
        if (isFixPartnerActive) {
          if (fixedPairs.length === 0) {
            return "Tambahkan minimal satu pasangan tetap.";
          }
          const seen = new Set<string>();
          for (const [a, b] of fixedPairs) {
            if (!a || !b) {
              return "Lengkapi kedua pemain pada setiap pasangan tetap.";
            }
            if (a === b) {
              return "Pasangan tetap harus berisi dua pemain berbeda.";
            }
            for (const id of [a, b]) {
              if (seen.has(id)) {
                return "Setiap pemain hanya boleh mengisi satu posisi.";
              }
              seen.add(id);
            }
          }
          if (hostRole === "host_and_play" && currentUserId && !seen.has(currentUserId)) {
            return "Anda harus berada di salah satu pasangan tetap.";
          }
          if (hostRole === "host_only" && currentUserId && seen.has(currentUserId)) {
            return "Host hanya mengelola, sehingga tidak boleh menjadi pemain yang dikunci.";
          }
        }
        if (minSlots > 0) {
          const slots = Number(openSlots);
          if (!openSlots.trim() || !Number.isInteger(slots) || slots < 1) {
            return "Jumlah slot minimal 1.";
          }
          if (slots < minSlots) {
            return `Slot minimal ${minSlots} agar total pemain mencapai ${minTotalPlayers} orang (${MATCH_KIND_LABELS[matchKind]}).`;
          }
        }
      }
    }
    if (current === 4) {
      const min = minRating === "" ? null : Number(minRating);
      const max = maxRating === "" ? null : Number(maxRating);
      for (const value of [min, max]) {
        if (value !== null && (!Number.isInteger(value) || value < 0 || value > 4999)) {
          return "Rentang MPR harus berupa angka 0–4.999.";
        }
      }
      if (min !== null && max !== null && min > max) {
        return "MPR minimal tidak boleh lebih besar dari MPR maksimal.";
      }
    }
    if (current === 5) {
      if (repeatMode === "days" && daysOfWeek.length === 0) {
        return "Pilih minimal satu hari pengulangan.";
      }
      if (repeatMode !== "none" && (occurrences < 1 || occurrences > 52)) {
        return "Jumlah pertemuan harus antara 1 sampai 52.";
      }
    }
    return null;
  };

  const goNext = () => {
    const message = validateStep(step);
    if (message) {
      setError(message);
      return;
    }
    setError(null);
    setStep((current) => Math.min(current + 1, STEPS.length));
  };

  const goBack = () => {
    setError(null);
    setStep((current) => Math.max(current - 1, 1));
  };

  const toggleDay = (day: number) => {
    setDaysOfWeek((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort()
    );
  };

  const handleStartTimeChange = (value: string) => {
    setStartTime(value);
    const startMinutes = timeToMinutes(value);
    if (startMinutes === null) return;

    const currentEnd = timeToMinutes(endTime);
    if (currentEnd !== null && currentEnd > startMinutes) {
      const nextDuration = durationFromTimes(value, endTime);
      if (nextDuration) setDurationHours(nextDuration);
      return;
    }

    const duration = Number(durationHours);
    if (Number.isFinite(duration) && duration > 0) {
      setEndTime(minutesToTime(startMinutes + Math.round(duration * 60)));
    }
  };

  const handleEndTimeChange = (value: string) => {
    setEndTime(value);
    const nextDuration = durationFromTimes(startTime, value);
    if (nextDuration) setDurationHours(nextDuration);
  };

  const handleDurationChange = (value: string) => {
    setDurationHours(value);
    const startMinutes = timeToMinutes(startTime);
    const duration = Number(value);
    if (
      startMinutes !== null &&
      Number.isFinite(duration) &&
      duration > 0 &&
      duration <= 12
    ) {
      setEndTime(minutesToTime(startMinutes + Math.round(duration * 60)));
    }
  };

  const selectLocationSuggestion = (suggestion: LocationSuggestion) => {
    setCourtName(suggestion.name);
    const matchedProvince = matchLocationOption(suggestion.province, provinceOptions);
    const nextProvince = matchedProvince ?? province;
    if (matchedProvince) setProvince(matchedProvince);

    const nextCityOptions = Array.from(
      new Set(
        cities
          .filter((city) => !nextProvince || city.province === nextProvince)
          .map((city) => city.name)
          .filter(Boolean)
      )
    );
    const matchedCity = matchLocationOption(suggestion.city, nextCityOptions);
    if (matchedCity) setCityName(matchedCity);

    setLocationOpen(false);
    setLocationSuggestions([]);
  };

  const handleSubmit = async () => {
    for (let index = 1; index <= STEPS.length; index += 1) {
      const message = validateStep(index);
      if (message) {
        setStep(index);
        setError(message);
        return;
      }
    }
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setError(null);
    setNotice(null);
    setIsSubmitting(true);

    const repeat =
      repeatMode === "none"
        ? undefined
        : {
            weekly: repeatMode === "weekly",
            daysOfWeek: repeatMode === "days" ? daysOfWeek : [],
            occurrences,
          };

    const adminTeam1 = isDoubles ? [teamACaptainUserId, partnerUserId] : [teamACaptainUserId];
    const adminTeam2 = isDoubles ? [opponentUserId, opponentPartnerUserId] : [opponentUserId];
    const hasAnyScore = isAdmin && (team1Score !== "" || team2Score !== "");

    try {
      const response = await fetch("/api/host/matches/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: (title.trim() || autoTitle).slice(0, 100),
          communityId: canAttachCommunity ? communityId || undefined : undefined,
          matchKind,
          matchDate,
          startTime,
          endTime,
          province,
          cityName,
          courtName: courtName.trim(),
          openSlots: isChallengeMatch || isAdmin
            ? undefined
            : isFixPartnerActive && minSlots === 0
            ? 0
            : Number(openSlots),
          format: effectiveFormat,
          matchType: isChallengeMatch || isAdmin || isPrivate ? "private" : "open",
          isPrivate: isChallengeMatch || isAdmin ? true : isPrivate,
          inviteOpponent: isChallengeMatch,
          fixedPartnerPairs: isFixPartnerActive ? fixedPairs : undefined,
          partnerUserId: isChallengeMatch && isDoubles ? partnerUserId : undefined,
          opponentUserId: isChallengeMatch ? opponentUserId : undefined,
          opponentPartnerUserId:
            isChallengeMatch && isDoubles ? opponentPartnerUserId : undefined,
          team1UserIds: isAdmin ? adminTeam1 : undefined,
          team2UserIds: isAdmin ? adminTeam2 : undefined,
          minRating: minRating === "" ? undefined : Number(minRating),
          maxRating: maxRating === "" ? undefined : Number(maxRating),
          gender,
          hostRole: isChallengeMatch || isAdmin ? "host_and_play" : hostRole,
          matchFinder: isChallengeMatch || isAdmin ? false : matchFinder,
          repeat,
          umpireOption: "tanpa_wasit",
          level: "all",
        }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        matchId?: string;
        message?: string;
        invited?: number;
        created?: number;
      };

      if (!response.ok || !json.success || !json.matchId) {
        setError(json.message || "Pertandingan gagal dibuat.");
        setIsSubmitting(false);
        return;
      }

      if (isAdmin && hasAnyScore) {
        try {
          const resultRes = await fetch(`/api/admin/matches/${json.matchId}/result`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              team1Score: Number(team1Score),
              team2Score: Number(team2Score),
            }),
          });
          const resultJson = (await resultRes.json().catch(() => ({}))) as {
            success?: boolean;
            message?: string;
          };
          if (!resultRes.ok || !resultJson.success) {
            setNotice(
              resultJson.message
                ? `Pertandingan dibuat, tetapi skor gagal disimpan: ${resultJson.message}`
                : "Pertandingan dibuat, tetapi skor gagal disimpan."
            );
          }
        } catch (resultErr) {
          logError("create.result", resultErr, { matchId: json.matchId });
          setNotice("Pertandingan dibuat, tetapi skor gagal disimpan.");
        }
      } else {
        setNotice(
          matchFinder && !isChallengeMatch && !isAdmin && json.invited !== undefined
            ? `${json.message ?? "Pertandingan dibuat."} ${json.invited} pemain diundang otomatis.`
            : json.message ?? "Pertandingan dibuat."
        );
      }

      router.push(`/matches/${json.matchId}?created=1`);
      // Tanpa router.refresh() di sini: memanggilnya tepat setelah push
      // membatalkan navigasi di Next 14.
    } catch (submitError) {
      logError("match.wizard", submitError, { matchKind });
      setError(ERROR_NETWORK);
      setIsSubmitting(false);
    }
  };

  const summaryCategory = categoryForHostMatch(matchKind, gender);

  return (
    <div className="space-y-5">
      {inviteUserId && inviteName && !isAdmin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <Swords className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <div>
            <p className="font-bold">Ajak Sparring — {inviteName}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed">
              Mode <strong>Ajak Sparring</strong> aktif dan {inviteName} sudah dipilih sebagai sparring.
            </p>
          </div>
        </div>
      )}

      {/* Langkah 1–5 */}
      <ol className="flex flex-wrap gap-1.5">
        {STEPS.map((item) => {
          const active = item.id === step;
          const done = item.id < step;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  if (item.id <= step) setStep(item.id);
                }}
                disabled={item.id > step}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? "border-matchpoin-navy bg-matchpoin-navy text-white"
                    : done
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-400"
                }`}
              >
                {done ? <Check className="h-3 w-3" /> : <span>{item.id}</span>}
                {item.title}
              </button>
            </li>
          );
        })}
      </ol>

      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">
            {step}. {STEPS[step - 1].title}
          </CardTitle>
          <CardDescription className="text-xs">{STEPS[step - 1].hint}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <Label htmlFor="community" className="text-xs font-semibold text-slate-700">
                Komunitas / Klub
              </Label>
              <select
                id="community"
                value={canAttachCommunity ? communityId : ""}
                onChange={(event) => setCommunityId(event.target.value)}
                disabled={!canAttachCommunity}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">Tanpa komunitas (boleh dilewati)</option>
                {canAttachCommunity &&
                  communities.map((community) => (
                    <option key={community.id} value={community.id}>
                      {community.name}
                    </option>
                  ))}
              </select>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {canAttachCommunity
                  ? "Pertandingan komunitas tampil di halaman komunitas dan hanya dapat dibuat oleh host komunitas yang Anda kelola. Lewati bila ini pertandingan pribadi."
                  : "Hanya host komunitas yang dapat memasang komunitas pada pertandingan. Anda dapat melanjutkan tanpa komunitas."}
              </p>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                {MATCH_KIND_OPTIONS.map((option) => {
                  const locked = option.comingSoon === true;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        if (!locked) changeKind(option.id);
                      }}
                      disabled={locked}
                      aria-disabled={locked}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                        locked
                          ? "cursor-not-allowed border-slate-200 bg-slate-100/70 text-slate-400"
                          : matchKind === option.id
                          ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-bold">{MATCH_KIND_LABELS[option.id]}</span>
                        {locked && (
                          <Badge variant="secondary" className="text-[9px] font-bold">
                            Segera Hadir
                          </Badge>
                        )}
                      </span>
                      <span className="text-[10px] leading-relaxed text-slate-400">
                        {option.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Sesi coaching sedang disiapkan dan akan tersedia pada pembaruan berikutnya.
              </p>
              {!isAdmin && (
                <div className="space-y-2">
                  <Label className="text-xs font-semibold text-slate-700">
                    Host Ikut Bermain?
                  </Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(["host_and_play", "host_only"] as HostRole[]).map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => changeHostRole(option)}
                        disabled={matchKind === "coaching" || isChallengeMatch}
                        className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all disabled:opacity-60 ${
                          hostRole === option
                            ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                        }`}
                      >
                        <span className="text-xs font-bold">{HOST_ROLE_LABELS[option]}</span>
                        <span className="text-[10px] text-slate-400">
                          {option === "host_and_play"
                            ? "Host menempati satu slot pemain."
                            : "Host hanya mengatur jadwal dan menyetujui permohonan."}
                        </span>
                      </button>
                    ))}
                  </div>
                  {isChallengeMatch && (
                    <p className="text-[11px] text-slate-500">
                      Mode Ajak Sparring mengharuskan host ikut bermain.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: "open" as CreateMode,
                      label: "Open Match",
                      desc: isDoubles
                        ? "Buka slot, pemain lain bergabung"
                        : "Pemain lain bisa bergabung",
                    },
                    {
                      id: "challenge" as CreateMode,
                      label: "Ajak Sparring",
                      desc: isDoubles
                        ? "Tentukan 3 pemain lain, sparring harus menerima"
                        : "Tunjuk satu sparring, menunggu diterima",
                    },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => changeMode(mode.id)}
                    disabled={isAdmin || isSubmitting}
                    aria-pressed={createMode === mode.id}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all disabled:opacity-60 ${
                      createMode === mode.id
                        ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <span className="text-xs font-bold">{mode.label}</span>
                    <span className="text-[10px] text-slate-400">{mode.desc}</span>
                  </button>
                ))}
              </div>
              {isAdmin ? (
                <p className="text-[11px] text-slate-500">
                  Admin menyusun pertandingan langsung antara Team A dan Team B di bagian bawah
                  langkah ini.
                </p>
              ) : (
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Pilih <strong>Open Match</strong> lalu ketik jumlah slot yang dibuka, atau{" "}
                  <strong>Ajak Sparring</strong> untuk menunjuk sparring tertentu. Jumlah pemain mode
                  Ajak Sparring menyesuaikan otomatis (tunggal 1 vs 1, ganda 2 vs 2).
                </p>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="title" className="text-xs font-semibold text-slate-700">
                  Judul Pertandingan
                </Label>
                <Input
                  id="title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={autoTitle}
                  maxLength={100}
                />
                <p className="text-[11px] text-slate-400">
                  Kosongkan untuk memakai judul otomatis: {autoTitle}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-2">
                  <Label htmlFor="matchDate" className="text-xs font-semibold text-slate-700">
                    Tanggal
                  </Label>
                  <Input
                    id="matchDate"
                    type="date"
                    value={matchDate}
                    onChange={(event) => setMatchDate(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="startTime" className="text-xs font-semibold text-slate-700">
                    Jam Mulai
                  </Label>
                  <Input
                    id="startTime"
                    type="time"
                    value={startTime}
                    onChange={(event) => handleStartTimeChange(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="endTime" className="text-xs font-semibold text-slate-700">
                    Jam Selesai
                  </Label>
                  <Input
                    id="endTime"
                    type="time"
                    value={endTime}
                    onChange={(event) => handleEndTimeChange(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="durationHours" className="text-xs font-semibold text-slate-700">
                    Durasi (jam)
                  </Label>
                  <Input
                    id="durationHours"
                    type="number"
                    min={0.5}
                    max={12}
                    step={0.5}
                    inputMode="decimal"
                    value={durationHours}
                    onChange={(event) => handleDurationChange(event.target.value)}
                    placeholder="1.5"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Isi jam mulai + jam selesai untuk menghitung durasi otomatis, atau isi jam mulai +
                durasi untuk menghitung jam selesai.
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="province" className="text-xs font-semibold text-slate-700">
                    Provinsi
                  </Label>
                  <select
                    id="province"
                    value={province}
                    onChange={(event) => {
                      setProvince(event.target.value);
                      setCityName("");
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Pilih provinsi</option>
                    {provinceOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cityName" className="text-xs font-semibold text-slate-700">
                    Kota / Kabupaten
                  </Label>
                  <select
                    id="cityName"
                    value={cityName}
                    onChange={(event) => setCityName(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Pilih kota</option>
                    {cityOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="courtName" className="text-xs font-semibold text-slate-700">
                  Lokasi / Lapangan
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="courtName"
                    value={courtName}
                    onChange={(event) => {
                      setCourtName(event.target.value);
                      setLocationOpen(true);
                    }}
                    onFocus={() => setLocationOpen(true)}
                    onBlur={() => window.setTimeout(() => setLocationOpen(false), 250)}
                    placeholder="Cari lokasi (Google Maps) atau ketik manual"
                    autoComplete="off"
                    className="pl-9"
                  />
                  {locationOpen && (locationLoading || locationSuggestions.length > 0) && (
                    <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                      {locationLoading ? (
                        <p className="flex items-center gap-2 px-3 py-2 text-[11px] text-slate-500">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Mencari lokasi...
                        </p>
                      ) : (
                        <ul className="max-h-56 overflow-y-auto">
                          {locationSuggestions.map((suggestion, index) => (
                            <li key={`${suggestion.name}-${index}`}>
                              <button
                                type="button"
                                onClick={() => selectLocationSuggestion(suggestion)}
                                className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-slate-50"
                              >
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-matchpoin-tennis" />
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-semibold text-slate-800">
                                    {suggestion.name}
                                  </span>
                                  {suggestion.address && suggestion.address !== suggestion.name && (
                                    <span className="block truncate text-[10px] text-slate-500">
                                      {suggestion.address}
                                    </span>
                                  )}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  Pilih saran bila lokasi cocok. Jika tidak ditemukan, tetap ketik nama lapangan
                  secara manual.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {isAdmin ? (
                <div className="space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-bold text-slate-900">Susunan tim (Admin)</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Pilih pemain Team A dan pemain sparring Team B. Skor bersifat opsional dan bisa
                        langsung disimpan saat pertandingan dibuat.
                      </p>
                    </div>
                    <span className="inline-flex w-fit items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-600">
                      {isDoubles ? "4 pemain · 2 vs 2" : "2 pemain · 1 vs 1"}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                      <p className="text-xs font-bold text-slate-900">Team A</p>
                      <div className="space-y-1.5">
                        <Label htmlFor="teamACaptain" className="text-xs text-slate-600">
                          {isDoubles ? "Kapten Team A" : "Pemain Team A"}
                        </Label>
                        <PlayerPicker
                          id="teamACaptain"
                          value={teamACaptainUserId}
                          onChange={setTeamACaptainUserId}
                          players={players}
                          loading={playersLoading}
                          disabled={isSubmitting}
                          placeholder={isDoubles ? "Cari kapten Team A" : "Cari pemain Team A"}
                          excludeIds={[partnerUserId, opponentUserId, opponentPartnerUserId]}
                        />
                      </div>
                      {isDoubles && (
                        <div className="space-y-1.5">
                          <Label htmlFor="teamAPartner" className="text-xs text-slate-600">
                            Partner Team A
                          </Label>
                          <PlayerPicker
                            id="teamAPartner"
                            value={partnerUserId}
                            onChange={setPartnerUserId}
                            players={players}
                            loading={playersLoading}
                            disabled={isSubmitting}
                            placeholder="Cari partner Team A"
                            excludeIds={[teamACaptainUserId, opponentUserId, opponentPartnerUserId]}
                          />
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                      <p className="text-xs font-bold text-slate-900">Team B</p>
                      <div className="space-y-1.5">
                        <Label htmlFor="teamBCaptain" className="text-xs text-slate-600">
                          {isDoubles ? "Kapten Team B" : "Pemain Team B"}
                        </Label>
                        <PlayerPicker
                          id="teamBCaptain"
                          value={opponentUserId}
                          onChange={setOpponentUserId}
                          players={players}
                          loading={playersLoading}
                          disabled={isSubmitting}
                          placeholder={isDoubles ? "Cari kapten Team B" : "Cari pemain Team B"}
                          excludeIds={[teamACaptainUserId, partnerUserId, opponentPartnerUserId]}
                        />
                      </div>
                      {isDoubles && (
                        <div className="space-y-1.5">
                          <Label htmlFor="teamBPartner" className="text-xs text-slate-600">
                            Partner Team B
                          </Label>
                          <PlayerPicker
                            id="teamBPartner"
                            value={opponentPartnerUserId}
                            onChange={setOpponentPartnerUserId}
                            players={players}
                            loading={playersLoading}
                            disabled={isSubmitting}
                            placeholder="Cari partner Team B"
                            excludeIds={[teamACaptainUserId, partnerUserId, opponentUserId]}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-start gap-2">
                      <Trophy className="mt-0.5 h-4 w-4 text-matchpoin-tennis" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">Skor akhir (opsional)</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Isi skor untuk langsung menyimpan hasil dan memperbarui rating.
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="team1Score" className="text-xs text-slate-600">
                          Skor Team A
                        </Label>
                        <Input
                          id="team1Score"
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={team1Score}
                          onChange={(event) => setTeam1Score(event.target.value)}
                          placeholder="Contoh: 8"
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="team2Score" className="text-xs text-slate-600">
                          Skor Team B
                        </Label>
                        <Input
                          id="team2Score"
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={team2Score}
                          onChange={(event) => setTeam2Score(event.target.value)}
                          placeholder="Contoh: 6"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : isChallengeMatch ? (
                <div className="space-y-3">
                  {isDoubles ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-2">
                        <Label htmlFor="partnerUserId" className="text-xs text-slate-600">
                          Partner Host
                        </Label>
                        <PlayerPicker
                          id="partnerUserId"
                          value={partnerUserId}
                          onChange={setPartnerUserId}
                          players={players}
                          loading={playersLoading}
                          disabled={isSubmitting}
                          placeholder="Cari partner Host"
                          excludeIds={[opponentUserId, opponentPartnerUserId]}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="doublesOpponent" className="text-xs text-slate-600">
                          Pemain yang Diajak Sparring
                        </Label>
                        <PlayerPicker
                          id="doublesOpponent"
                          value={opponentUserId}
                          onChange={setOpponentUserId}
                          players={players}
                          loading={playersLoading}
                          disabled={isSubmitting}
                          placeholder="Cari sparring utama"
                          excludeIds={[partnerUserId, opponentPartnerUserId]}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="opponentPartnerUserId" className="text-xs text-slate-600">
                          Partner Sparring
                        </Label>
                        <PlayerPicker
                          id="opponentPartnerUserId"
                          value={opponentPartnerUserId}
                          onChange={setOpponentPartnerUserId}
                          players={players}
                          loading={playersLoading}
                          disabled={isSubmitting}
                          placeholder="Cari partner sparring"
                          excludeIds={[partnerUserId, opponentUserId]}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="singlesOpponent" className="text-xs font-semibold text-slate-700">
                        Pemain yang Diajak Sparring
                      </Label>
                      <PlayerPicker
                        id="singlesOpponent"
                        value={opponentUserId}
                        onChange={setOpponentUserId}
                        players={players}
                        loading={playersLoading}
                        disabled={isSubmitting}
                        placeholder="Cari nama sparring"
                      />
                    </div>
                  )}
                  <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                    <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-matchpoin-tennis" />
                    <span>
                      Slot otomatis:{" "}
                      <strong>{isDoubles ? "2 vs 2 · 4 pemain" : "1 vs 1 · 2 pemain"}</strong>. Mode
                      Ajak Sparring tidak perlu mengisi jumlah slot.
                    </span>
                  </div>
                  {inviteName && inviteUserId && opponentUserId === inviteUserId && (
                    <p className="text-[11px] text-emerald-700">
                      {inviteName} sudah dipilih sebagai sparring dari halaman profil.
                    </p>
                  )}
                  <p className="text-[11px] text-amber-700">
                    Ajakan sparring menunggu diterima. Jika jadwal lewat tanpa jawaban, statusnya menjadi{" "}
                    <strong>Kedaluwarsa</strong> dan tidak memengaruhi MPR.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {canFixPartner && (
                    <div className="space-y-2">
                      <Label className="text-xs font-semibold text-slate-700">
                        Format Pasangan
                      </Label>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(
                          [
                            {
                              id: "mexicano" as const,
                              label: "Mexicano",
                              desc: "Pasangan dirotasi agar semua pemain kebagian bermain.",
                            },
                            {
                              id: "fix_partner" as const,
                              label: "Fix Partner",
                              desc: "Kunci pasangan tetap; pemain tanpa pasangan mengisi slot terbuka.",
                            },
                          ] as const
                        ).map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => changeOpenMatchFormat(option.id)}
                            disabled={isSubmitting}
                            aria-pressed={openMatchFormat === option.id}
                            className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                              openMatchFormat === option.id
                                ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            <span className="text-xs font-bold">{option.label}</span>
                            <span className="text-[10px] text-slate-400">{option.desc}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {isFixPartnerActive && (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <Users className="h-3.5 w-3.5 text-matchpoin-navy" />
                          Pasangan Tetap
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 text-[11px]"
                          disabled={isSubmitting || fixedPairs.length >= 8}
                          onClick={addFixedPair}
                        >
                          <Plus className="h-3 w-3" /> Tambah pasangan
                        </Button>
                      </div>
                      <div className="space-y-2">
                        {fixedPairs.map((pair, index) => {
                          const hostAnchored = hostRole === "host_and_play" && index === 0;
                          const exclude = [
                            ...Array.from(lockedPairIds),
                            ...(hostRole === "host_only" && currentUserId
                              ? [currentUserId]
                              : []),
                          ];
                          return (
                            <div
                              key={index}
                              className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
                            >
                              {hostAnchored ? (
                                <div className="flex h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-600">
                                  Anda (Host)
                                </div>
                              ) : (
                                <PlayerPicker
                                  id={`fixedPairA-${index}`}
                                  value={pair[0]}
                                  onChange={(value) => updateFixedPair(index, 0, value)}
                                  players={players}
                                  loading={playersLoading}
                                  disabled={isSubmitting}
                                  placeholder="Pemain 1"
                                  excludeIds={exclude}
                                />
                              )}
                              <PlayerPicker
                                id={`fixedPairB-${index}`}
                                value={pair[1]}
                                onChange={(value) => updateFixedPair(index, 1, value)}
                                players={players}
                                loading={playersLoading}
                                disabled={isSubmitting}
                                placeholder="Pemain 2"
                                excludeIds={exclude}
                              />
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-10 w-10 shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                disabled={isSubmitting || hostAnchored}
                                onClick={() => removeFixedPair(index)}
                                aria-label="Lepas pasangan tetap"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        {hostRole === "host_only"
                          ? "Host tidak bermain, sehingga semua pasangan dipilih dari pemain terdaftar."
                          : "Anda menempati satu pasangan; pasangan lain bebas dipilih."}{" "}
                        Pasangan yang dikunci langsung terkonfirmasi dan tidak dirotasi.
                      </p>
                    </div>
                  )}

                  {minSlots > 0 ? (
                    <>
                      <Label htmlFor="openSlots" className="text-xs font-semibold text-slate-700">
                        Jumlah Slot Pemain yang Dibuka
                      </Label>
                      <div className="flex items-center gap-3">
                        <Input
                          id="openSlots"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          autoComplete="off"
                          value={openSlots}
                          disabled={slotsLocked}
                          onChange={(event) => setOpenSlots(event.target.value.replace(/\D/g, ""))}
                          className="w-24"
                        />
                        <span className="text-xs text-slate-500">
                          minimal {minSlots} slot · total minimal {minTotalPlayers} pemain
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        {hostRole === "host_only"
                          ? "Host tidak bermain, sehingga seluruh slot pemain terbuka."
                          : isFixPartnerActive
                          ? `${lockedPlayerCount} pemain sudah dikunci berpasangan, jadi ${minSlots} slot lagi sudah memenuhi pertandingan ${MATCH_KIND_LABELS[matchKind]}.`
                          : `Host menempati satu slot, jadi ${minSlots} slot sparring/partner sudah memenuhi pertandingan ${MATCH_KIND_LABELS[matchKind]}.`}{" "}
                        Ketik jumlah slot yang ingin dibuka; tidak ada batas maksimum.
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Seluruh pemain sudah dikunci berpasangan, sehingga tidak ada slot terbuka.
                    </p>
                  )}

                  <div className="flex items-start gap-2 rounded-xl border border-matchpoin-navy/30 bg-matchpoin-navy/[0.04] p-3 text-[11px] leading-relaxed text-slate-600">
                    <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0 text-matchpoin-tennis" />
                    <span>
                      {isFixPartnerActive ? (
                        <>
                          <strong className="text-matchpoin-navy">Fix Partner aktif.</strong>{" "}
                          Pasangan yang dikunci selalu bermain bersama; pemain tanpa pasangan
                          tetap ikut rotasi.
                        </>
                      ) : (
                        <>
                          <strong className="text-matchpoin-navy">Format Mexicano otomatis.</strong>{" "}
                          Open Match memakai rotasi pasangan agar semua pemain kebagian bermain.
                        </>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { id: false, label: "Publik", desc: "Tampil di daftar pertandingan terbuka." },
                  { id: true, label: "Privat", desc: "Hanya terlihat oleh peserta dan undangan." },
                ].map((option) => (
                  <button
                    key={String(option.id)}
                    type="button"
                    onClick={() => setIsPrivate(option.id)}
                    disabled={isChallengeMatch || isAdmin}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all disabled:opacity-60 ${
                      (isChallengeMatch || isAdmin ? option.id === true : isPrivate === option.id)
                        ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-bold">
                      {option.id ? <Lock className="h-3 w-3" /> : <Users className="h-3 w-3" />}
                      {option.label}
                    </span>
                    <span className="text-[10px] text-slate-400">{option.desc}</span>
                  </button>
                ))}
              </div>
              {(isChallengeMatch || isAdmin) && (
                <p className="text-[11px] text-slate-500">
                  Mode Ajak Sparring dan Admin otomatis bersifat privat untuk pemain yang ditentukan.
                </p>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="minRating" className="text-xs font-semibold text-slate-700">
                    MPR Minimal
                  </Label>
                  <Input
                    id="minRating"
                    type="number"
                    min={0}
                    max={4999}
                    step={100}
                    value={minRating}
                    onChange={(event) => setMinRating(event.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="maxRating" className="text-xs font-semibold text-slate-700">
                    MPR Maksimal
                  </Label>
                  <Input
                    id="maxRating"
                    type="number"
                    min={0}
                    max={4999}
                    step={100}
                    value={maxRating}
                    onChange={(event) => setMaxRating(event.target.value)}
                    placeholder="4999"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Pemain di luar rentang ini tidak dapat mengajukan diri. Rentang yang sama dipakai
                opsi <strong>Carikan Sparring</strong> untuk mengundang pemain otomatis.
              </p>
            </div>
          )}

          {step === 4 && (
            <div className="grid gap-2 sm:grid-cols-3">
              {GENDER_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setGender(option)}
                  className={`rounded-xl border p-3 text-left transition-all ${
                    gender === option
                      ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <span className="text-xs font-bold">{MATCH_GENDER_LABELS[option]}</span>
                </button>
              ))}
              <p className="col-span-full text-[11px] leading-relaxed text-slate-500">
                Batas gender berlaku untuk pertandingan ini saja. Pilih <strong>Semua</strong> bila
                laki-laki dan perempuan boleh bertemu.
              </p>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  { id: "none", label: "Sekali saja", desc: "Satu pertemuan." },
                  { id: "days", label: "Pilih hari", desc: "Berulang pada hari tertentu." },
                  { id: "weekly", label: "Mingguan", desc: "Setiap minggu, tanggal sama." },
                ].map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setRepeatMode(option.id as typeof repeatMode)}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                      repeatMode === option.id
                        ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-bold">
                      <Repeat className="h-3 w-3" />
                      {option.label}
                    </span>
                    <span className="text-[10px] text-slate-400">{option.desc}</span>
                  </button>
                ))}
              </div>

              {repeatMode === "days" && (
                <div className="space-y-2">
                  <Label className="text-xs font-semibold text-slate-700">Hari Pengulangan</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {REPEAT_DAY_LABELS.map((label, index) => {
                      const day = index + 1;
                      const active = daysOfWeek.includes(day);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleDay(day)}
                          className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? "border-matchpoin-navy bg-matchpoin-navy text-white"
                              : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {repeatMode !== "none" && (
                <div className="space-y-2">
                  <Label htmlFor="occurrences" className="text-xs font-semibold text-slate-700">
                    Jumlah Pertemuan
                  </Label>
                  <Input
                    id="occurrences"
                    type="number"
                    min={1}
                    max={52}
                    value={occurrences}
                    onChange={(event) => setOccurrences(Number(event.target.value))}
                    className="w-24"
                  />
                  <p className="text-[11px] text-slate-400">Maksimal 52 pertemuan.</p>
                </div>
              )}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              {(isChallengeMatch || isAdmin) && (
                <p className="text-[11px] text-slate-500">
                  Ajakan sparring pribadi mengharuskan pembuat ikut bermain.
                </p>
              )}

              {!isChallengeMatch && !isAdmin && (
                <button
                  type="button"
                  onClick={() => setMatchFinder((current) => !current)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                    matchFinder
                      ? "border-matchpoin-navy bg-matchpoin-navy/[0.05]"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded border ${
                      matchFinder
                        ? "border-matchpoin-navy bg-matchpoin-navy text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {matchFinder && <Check className="h-3 w-3" />}
                  </span>
                  <span>
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Search className="h-3.5 w-3.5 text-matchpoin-navy" />
                      Carikan Sparring
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                      Sistem otomatis mengundang pemain yang MPR-nya di dalam rentang{" "}
                      {minRating || "0"}–{maxRating || "4999"} setelah pertandingan dibuat.
                    </span>
                  </span>
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={goBack}
              disabled={step === 1 || isSubmitting}
              className="gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali
            </Button>
            {step < STEPS.length ? (
              <Button type="button" variant="default" size="sm" onClick={goNext} className="gap-1.5">
                Lanjut
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="tennis"
                size="sm"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="gap-1.5 font-bold text-matchpoin-navy"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Buat Pertandingan
                  </>
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Ringkasan pilihan */}
      <Card className="border-slate-200 bg-slate-50/70">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Ringkasan</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5 text-[11px]">
          <Badge variant="outline" className="gap-1">
            <Sparkles className="h-3 w-3" />
            {MATCH_KIND_LABELS[matchKind]}
          </Badge>
          <Badge variant="outline">
            {isAdmin ? "Admin" : createMode === "challenge" ? "Ajak Sparring" : "Open Match"}
          </Badge>
          <Badge variant="outline" className="gap-1">
            <CalendarDays className="h-3 w-3" />
            {matchDate || "Tanggal belum dipilih"} · {startTime}–{endTime}
            {durationHours ? ` (${durationHours} jam)` : ""}
          </Badge>
          <Badge variant="outline" className="gap-1">
            <MapPin className="h-3 w-3" />
            {courtName || "Lapangan belum diisi"}
          </Badge>
          {!isChallengeMatch && !isAdmin && (
            <Badge variant="outline" className="gap-1">
              <Users className="h-3 w-3" />
              {minSlots > 0 ? `${openSlots} slot` : "Tanpa slot terbuka"} ·{" "}
              {HOST_ROLE_LABELS[hostRole]}
            </Badge>
          )}
          {isFixPartnerActive && fixedPairs.length > 0 && (
            <Badge variant="outline" className="gap-1">
              Fix Partner: {fixedPairs.length} pasangan
            </Badge>
          )}
          <Badge variant="outline" className="gap-1">
            <Repeat className="h-3 w-3" />
            {effectiveFormat === "mexicano" ? "Mexicano (rotasi)" : "Standar"}
          </Badge>
          <Badge variant="outline">{MATCH_GENDER_LABELS[gender]}</Badge>
          <Badge variant="outline">
            {isChallengeMatch || isAdmin || isPrivate ? "Privat" : "Publik"}
          </Badge>
          <Badge variant="outline">
            MPR {minRating || "0"}–{maxRating || "4999"}
          </Badge>
          <Badge variant="outline">
            {repeatMode === "none"
              ? "Sekali saja"
              : repeatMode === "weekly"
              ? `Mingguan × ${occurrences}`
              : `${daysOfWeek.map((day) => REPEAT_DAY_LABELS[day - 1]).join(", ") || "Hari belum dipilih"} × ${occurrences}`}
          </Badge>
          {matchFinder && !isChallengeMatch && !isAdmin && (
            <Badge variant="tennis">Carikan Sparring aktif</Badge>
          )}
          <Badge variant="secondary">{summaryCategory.replace(/_/g, " ")}</Badge>
        </CardContent>
      </Card>

      {isHost && (
        <p className="text-center text-[11px] text-slate-400">
          Ingin mencatat hasil pertandingan lama?{" "}
          <Link href="/host/matches/record" className="font-semibold text-matchpoin-navy hover:underline">
            Catat Hasil
          </Link>
        </p>
      )}
    </div>
  );
}
