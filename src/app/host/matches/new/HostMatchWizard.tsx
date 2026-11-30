"use client";

import { useMemo, useState } from "react";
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
  Repeat,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { timeToMinutes, toPlatformIsoString } from "@/lib/utils";
import {
  HOST_ROLE_LABELS,
  MATCH_GENDER_LABELS,
  MATCH_KIND_LABELS,
  REPEAT_DAY_LABELS,
  categoryForHostMatch,
  type HostRole,
  type MatchGender,
  type MatchKind,
} from "@/lib/matches/constants";
import {
  defaultOpenSlotsForKind,
  logicalPlayersForKind,
} from "@/lib/matches/host-match-core.mjs";

interface CommunityOption {
  id: string;
  name: string;
}

interface CityOption {
  id: string;
  name: string;
  province: string;
}

interface HostMatchWizardProps {
  communities: CommunityOption[];
  cities: CityOption[];
  defaultProvince: string;
  defaultCity: string;
}

const STEPS = [
  { id: 1, title: "Komunitas", hint: "Boleh dilewati" },
  { id: 2, title: "Jenis", hint: "Tunggal / ganda / coaching" },
  { id: 3, title: "Jadwal & Lapangan", hint: "Tanggal, jam, lapangan" },
  { id: 4, title: "Slot Pemain", hint: "Berapa pemain dibutuhkan" },
  { id: 5, title: "Privasi", hint: "Privat atau publik" },
  { id: 6, title: "Rentang MPR", hint: "Minimal – maksimal" },
  { id: 7, title: "Gender", hint: "Batas peserta" },
  { id: 8, title: "Pengulangan", hint: "Hari tertentu / mingguan" },
  { id: 9, title: "Peran Host", hint: "Ikut bermain atau mengelola" },
] as const;

const MATCH_KIND_OPTIONS: Array<{ id: MatchKind; desc: string; comingSoon?: boolean }> = [
  { id: "single", desc: "1 vs 1. Cocok untuk uji tanding cepat." },
  { id: "double", desc: "2 vs 2. Empat pemain dalam satu lapangan." },
  { id: "coaching", desc: "Sesi latihan bersama host sebagai pelatih.", comingSoon: true },
];

const GENDER_OPTIONS: MatchGender[] = ["any", "male", "female", "mixed"];

export function HostMatchWizard({
  communities,
  cities,
  defaultProvince,
  defaultCity,
}: HostMatchWizardProps) {
  const router = useRouter();

  const [step, setStep] = useState(1);
  const [communityId, setCommunityId] = useState("");
  const [matchKind, setMatchKind] = useState<MatchKind>("single");
  const [title, setTitle] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [startTime, setStartTime] = useState("16:00");
  const [endTime, setEndTime] = useState("17:30");
  const [province, setProvince] = useState(defaultProvince);
  const [cityName, setCityName] = useState(defaultCity);
  const [courtName, setCourtName] = useState("");
  const [openSlots, setOpenSlots] = useState(1);
  const [isPrivate, setIsPrivate] = useState(false);
  const [minRating, setMinRating] = useState("");
  const [maxRating, setMaxRating] = useState("");
  const [gender, setGender] = useState<MatchGender>("any");
  const [repeatMode, setRepeatMode] = useState<"none" | "days" | "weekly">("none");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [occurrences, setOccurrences] = useState(4);
  const [hostRole, setHostRole] = useState<HostRole>("host_and_play");
  const [matchFinder, setMatchFinder] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const maxSlots = logicalPlayersForKind(matchKind);
  const slotsLocked = matchKind === "coaching";
  const defaultSlots = defaultOpenSlotsForKind(matchKind, hostRole);

  const autoTitle = useMemo(() => {
    const kindLabel = MATCH_KIND_LABELS[matchKind].split(" (")[0];
    const place = courtName.trim();
    return place ? `${kindLabel} di ${place}` : kindLabel;
  }, [courtName, matchKind]);

  const changeKind = (next: MatchKind) => {
    setMatchKind(next);
    setOpenSlots(defaultOpenSlotsForKind(next, hostRole));
    // Coaching selalu dikelola host sebagai pelatih, bukan pemain.
    if (next === "coaching") setHostRole("host_only");
  };

  const changeHostRole = (next: HostRole) => {
    setHostRole(next);
    if (matchKind !== "coaching") {
      setOpenSlots(defaultOpenSlotsForKind(matchKind, next));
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
      if (!courtName.trim()) return "Nama lapangan wajib diisi.";
      if (!province) return "Pilih provinsi lokasi pertandingan.";
      if (!cityName) return "Pilih kota/kabupaten lokasi pertandingan.";
      const startsAt = toPlatformIsoString(matchDate, startTime);
      if (!startsAt || new Date(startsAt).getTime() < Date.now()) {
        return "Jadwal pertandingan harus di waktu yang akan datang.";
      }
    }
    if (current === 4) {
      if (!Number.isInteger(Number(openSlots)) || Number(openSlots) < 1) {
        return "Jumlah slot minimal 1.";
      }
      if (Number(openSlots) > maxSlots) {
        return `Jumlah slot maksimal ${maxSlots} untuk jenis pertandingan ini.`;
      }
    }
    if (current === 6) {
      const min = minRating === "" ? null : Number(minRating);
      const max = maxRating === "" ? null : Number(maxRating);
      for (const value of [min, max]) {
        if (value !== null && (!Number.isInteger(value) || value < 1000 || value > 16500)) {
          return "Rentang MPR harus berupa angka 1.000–16.500.";
        }
      }
      if (min !== null && max !== null && min > max) {
        return "MPR minimal tidak boleh lebih besar dari MPR maksimal.";
      }
    }
    if (current === 8) {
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

    try {
      const response = await fetch("/api/host/matches/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: (title.trim() || autoTitle).slice(0, 100),
          communityId: communityId || undefined,
          matchKind,
          matchDate,
          startTime,
          endTime,
          province,
          cityName,
          courtName: courtName.trim(),
          openSlots: Number(openSlots),
          matchType: isPrivate ? "private" : "open",
          minRating: minRating === "" ? undefined : Number(minRating),
          maxRating: maxRating === "" ? undefined : Number(maxRating),
          gender,
          hostRole,
          matchFinder,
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

      setNotice(
        matchFinder && json.invited !== undefined
          ? `${json.message ?? "Pertandingan dibuat."} ${json.invited} pemain diundang otomatis.`
          : json.message ?? "Pertandingan dibuat."
      );
      router.push(`/matches/${json.matchId}`);
      router.refresh();
    } catch (submitError) {
      logError("host.match.wizard", submitError, { matchKind });
      setError(ERROR_NETWORK);
      setIsSubmitting(false);
    }
  };

  const summaryCategory = categoryForHostMatch(matchKind, gender);

  return (
    <div className="space-y-5">
      {/* Langkah 1–9 */}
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
                value={communityId}
                onChange={(event) => setCommunityId(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Tanpa komunitas (boleh dilewati)</option>
                {communities.map((community) => (
                  <option key={community.id} value={community.id}>
                    {community.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Pertandingan komunitas tampil di halaman komunitas dan hanya dapat dibuat oleh
                host komunitas tersebut. Lewati bila ini pertandingan pribadi.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                {MATCH_KIND_OPTIONS.map((option) => {
                  // Sesi coaching belum dirilis; tombol dikunci dan diberi label
                  // "Segera Hadir" agar host tidak salah memilih.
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

              <div className="grid gap-3 sm:grid-cols-3">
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
                    onChange={(event) => setStartTime(event.target.value)}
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
                    onChange={(event) => setEndTime(event.target.value)}
                  />
                </div>
              </div>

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
                  Lapangan
                </Label>
                <Input
                  id="courtName"
                  value={courtName}
                  onChange={(event) => setCourtName(event.target.value)}
                  placeholder="Contoh: Lapangan Tenis Karebosi Court 2"
                />
                <p className="text-[11px] text-slate-400">
                  Nama lapangan diketik manual; tidak perlu memilih dari daftar.
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <Label htmlFor="openSlots" className="text-xs font-semibold text-slate-700">
                Jumlah Slot Pemain yang Dibuka
              </Label>
              <div className="flex items-center gap-3">
                <Input
                  id="openSlots"
                  type="number"
                  min={1}
                  max={maxSlots}
                  value={openSlots}
                  disabled={slotsLocked}
                  onChange={(event) => setOpenSlots(Number(event.target.value))}
                  className="w-24"
                />
                <span className="text-xs text-slate-500">
                  dari maksimal {maxSlots} pemain ({MATCH_KIND_LABELS[matchKind]})
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {hostRole === "host_only"
                  ? "Host tidak bermain, sehingga seluruh slot pemain terbuka."
                  : `Host menempati satu slot, jadi tersisa ${maxSlots - 1} slot lawan/partner.`}{" "}
                Slot terisi lewat permohonan pemain atau undangan otomatis.
              </p>
            </div>
          )}

          {step === 5 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                { id: false, label: "Publik", desc: "Tampil di daftar pertandingan terbuka." },
                { id: true, label: "Privat", desc: "Hanya terlihat oleh peserta dan undangan." },
              ].map((option) => (
                <button
                  key={String(option.id)}
                  type="button"
                  onClick={() => setIsPrivate(option.id)}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                    isPrivate === option.id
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
          )}

          {step === 6 && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="minRating" className="text-xs font-semibold text-slate-700">
                    MPR Minimal
                  </Label>
                  <Input
                    id="minRating"
                    type="number"
                    min={1000}
                    max={16500}
                    step={100}
                    value={minRating}
                    onChange={(event) => setMinRating(event.target.value)}
                    placeholder="1000"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="maxRating" className="text-xs font-semibold text-slate-700">
                    MPR Maksimal
                  </Label>
                  <Input
                    id="maxRating"
                    type="number"
                    min={1000}
                    max={16500}
                    step={100}
                    value={maxRating}
                    onChange={(event) => setMaxRating(event.target.value)}
                    placeholder="16500"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Pemain di luar rentang ini tidak dapat mengajukan diri. Rentang yang sama dipakai
                opsi <strong>Carikan Lawan</strong> untuk mengundang pemain otomatis.
              </p>
            </div>
          )}

          {step === 7 && (
            <div className="grid gap-2 sm:grid-cols-4">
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
                putra dan putri boleh bertemu.
              </p>
            </div>
          )}

          {step === 8 && (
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

          {step === 9 && (
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {(["host_and_play", "host_only"] as HostRole[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => changeHostRole(option)}
                    disabled={matchKind === "coaching"}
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
              {matchKind === "coaching" && (
                <p className="text-[11px] text-slate-500">
                  Sesi coaching selalu dijalankan host sebagai pelatih.
                </p>
              )}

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
                    Carikan Lawan
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                    Sistem otomatis mengundang pemain yang MPR-nya di dalam rentang{" "}
                    {minRating || "1000"}–{maxRating || "16500"} setelah pertandingan dibuat.
                  </span>
                </span>
              </button>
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
          <Badge variant="outline" className="gap-1">
            <CalendarDays className="h-3 w-3" />
            {matchDate || "Tanggal belum dipilih"} · {startTime}–{endTime}
          </Badge>
          <Badge variant="outline" className="gap-1">
            <MapPin className="h-3 w-3" />
            {courtName || "Lapangan belum diisi"}
          </Badge>
          <Badge variant="outline" className="gap-1">
            <Users className="h-3 w-3" />
            {openSlots} slot · {HOST_ROLE_LABELS[hostRole]}
          </Badge>
          <Badge variant="outline">{MATCH_GENDER_LABELS[gender]}</Badge>
          <Badge variant="outline">{isPrivate ? "Privat" : "Publik"}</Badge>
          <Badge variant="outline">
            MPR {minRating || "1000"}–{maxRating || "16500"}
          </Badge>
          <Badge variant="outline">
            {repeatMode === "none"
              ? "Sekali saja"
              : repeatMode === "weekly"
              ? `Mingguan × ${occurrences}`
              : `${daysOfWeek.map((day) => REPEAT_DAY_LABELS[day - 1]).join(", ") || "Hari belum dipilih"} × ${occurrences}`}
          </Badge>
          {matchFinder && <Badge variant="tennis">Carikan Lawan aktif</Badge>}
          <Badge variant="secondary">{summaryCategory.replace(/_/g, " ")}</Badge>
        </CardContent>
      </Card>

      <p className="text-center text-[11px] text-slate-400">
        Ingin mencatat hasil pertandingan lama?{" "}
        <Link href="/host/matches/record" className="font-semibold text-matchpoin-navy hover:underline">
          Catat Hasil
        </Link>
      </p>
    </div>
  );
}
