"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MPR_MAX, MPR_MIN } from "@/lib/rating/mpr-core.mjs";
import {
  MATCH_GENDER_LABELS,
  MATCH_KIND_LABELS,
  type MatchGender,
  type MatchKind,
} from "@/lib/matches/constants";
import { defaultOpenSlotsForKind } from "@/lib/matches/host-match-core.mjs";
import type { OpenMatchDetail } from "@/lib/services/match-service";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { addMinutesToTime } from "@/lib/utils";
import { AlertCircle, CheckCircle2, Loader2, Pencil, Save, X } from "lucide-react";

export interface SettingsCityOption {
  name: string;
  province: string;
}

interface MatchSettingsPanelProps {
  match: OpenMatchDetail;
  /** Provinsi/kota aktif dari database untuk pilihan lokasi. */
  cities: SettingsCityOption[];
}

const GENDER_OPTIONS: MatchGender[] = ["male", "female", "mixed", "any"];

/** Ubah HH:mm[:ss] menjadi HH:mm agar cocok dengan input type="time". */
function toTimeInput(value: string | null | undefined): string {
  if (!value) return "";
  return value.slice(0, 5);
}

/**
 * Baca satu kolom "Jadwal Match" berisi rentang jam, mis. "19:00 - 22:00".
 * Menerima pemisah "-", "–", "s/d", "sampai", atau "to".
 */
function parseTimeRange(value: string): { startTime: string; endTime: string } | null {
  const match = /^(\d{1,2}:\d{2})\s*(?:-|–|—|s\/d|sampai|to)\s*(\d{1,2}:\d{2})$/i.exec(
    value.trim()
  );
  if (!match) return null;
  const normalize = (time: string) => {
    const [hours, minutes] = time.split(":");
    return `${hours.padStart(2, "0")}:${minutes}`;
  };
  return { startTime: normalize(match[1]), endTime: normalize(match[2]) };
}

/**
 * Panel penyelenggara untuk mengubah pengaturan pertandingan setelah dibuat.
 *
 * Form memakai kolom dan aturan yang sama dengan wizard pembuatan match
 * (judul, jadwal, lokasi, rentang MPR rekomendasi, batas gender, privasi, dan
 * slot terbuka). Perubahan dikirim ke `PATCH /api/matches/:id/settings`, lalu
 * halaman disegarkan supaya ringkasan pertandingan memakai data terbaru.
 */
export function MatchSettingsPanel({ match, cities }: MatchSettingsPanelProps) {
  const router = useRouter();

  const initialStart = toTimeInput(match.startTime);
  const initialEnd = toTimeInput(
    match.endTime ?? addMinutesToTime(match.startTime, match.durationMinutes)
  );
  const initialTimeRange =
    initialStart && initialEnd ? `${initialStart} - ${initialEnd}` : "";

  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [title, setTitle] = useState(match.title);
  const [description, setDescription] = useState(match.description ?? "");
  const [matchKind, setMatchKind] = useState<MatchKind>(
    match.matchKind === "double" ? "double" : "single"
  );
  const [matchDate, setMatchDate] = useState(match.matchDate);
  const [timeRange, setTimeRange] = useState(initialTimeRange);
  const [province, setProvince] = useState(match.province ?? "");
  const [cityName, setCityName] = useState(match.cityName ?? "");
  const [courtName, setCourtName] = useState(match.courtName);
  const [minRating, setMinRating] = useState(
    match.minRating && match.minRating > MPR_MIN ? String(match.minRating) : ""
  );
  const [maxRating, setMaxRating] = useState(
    match.maxRating && match.maxRating < MPR_MAX ? String(match.maxRating) : ""
  );
  const [gender, setGender] = useState<MatchGender>(match.gender ?? "any");
  const [isPrivate, setIsPrivate] = useState(Boolean(match.isPrivate));
  const [openSlots, setOpenSlots] = useState(
    match.openSlots !== null && match.openSlots !== undefined ? String(match.openSlots) : ""
  );

  const provinceOptions = useMemo(() => {
    const values = new Set(cities.map((city) => city.province).filter(Boolean));
    if (province) values.add(province);
    return Array.from(values).sort();
  }, [cities, province]);

  const cityOptions = useMemo(() => {
    const values = new Set(
      cities
        .filter((city) => !province || city.province === province)
        .map((city) => city.name)
        .filter(Boolean)
    );
    if (cityName) values.add(cityName);
    return Array.from(values).sort();
  }, [cities, province, cityName]);

  const changeMatchKind = (nextKind: MatchKind) => {
    if (nextKind === matchKind) return;
    setMatchKind(nextKind);
    // Sesuaikan slot default supaya format baru tidak mewarisi jumlah slot
    // format lama (mis. 3 slot ganda menjadi 1 slot tunggal).
    const hostRole = match.hostRole === "host_only" ? "host_only" : "host_and_play";
    setOpenSlots(String(defaultOpenSlotsForKind(nextKind, hostRole)));
  };

  const resetForm = () => {
    const start = toTimeInput(match.startTime);
    const end = toTimeInput(
      match.endTime ?? addMinutesToTime(match.startTime, match.durationMinutes)
    );
    setTitle(match.title);
    setDescription(match.description ?? "");
    setMatchKind(match.matchKind === "double" ? "double" : "single");
    setMatchDate(match.matchDate);
    setTimeRange(start && end ? `${start} - ${end}` : "");
    setProvince(match.province ?? "");
    setCityName(match.cityName ?? "");
    setCourtName(match.courtName);
    setMinRating(match.minRating && match.minRating > MPR_MIN ? String(match.minRating) : "");
    setMaxRating(match.maxRating && match.maxRating < MPR_MAX ? String(match.maxRating) : "");
    setGender(match.gender ?? "any");
    setIsPrivate(Boolean(match.isPrivate));
    setOpenSlots(
      match.openSlots !== null && match.openSlots !== undefined ? String(match.openSlots) : ""
    );
    setError(null);
    setNotice(null);
  };

  const close = () => {
    setIsOpen(false);
    setError(null);
    setNotice(null);
  };

  const save = async () => {
    if (isSaving) return;
    setError(null);
    setNotice(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      setError("Judul pertandingan minimal 3 karakter.");
      return;
    }
    if (trimmedTitle.length > 100) {
      setError("Judul pertandingan maksimal 100 karakter.");
      return;
    }
    if (!matchDate) {
      setError("Tanggal pertandingan wajib diisi.");
      return;
    }
    const schedule = parseTimeRange(timeRange);
    if (!schedule) {
      setError("Jadwal match harus berformat HH:mm - HH:mm, mis. 19:00 - 22:00.");
      return;
    }
    if (courtName.trim().length < 2) {
      setError("Nama lapangan minimal 2 karakter.");
      return;
    }

    const min = minRating === "" ? null : Number(minRating);
    const max = maxRating === "" ? null : Number(maxRating);
    for (const value of [min, max]) {
      if (value !== null && (!Number.isInteger(value) || value < MPR_MIN || value > MPR_MAX)) {
        setError("Rekomendasi MPR harus berupa angka 0–4.999.");
        return;
      }
    }
    if (min !== null && max !== null && min > max) {
      setError("Rekomendasi MPR minimum tidak boleh lebih besar dari maksimum.");
      return;
    }
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/matches/${match.id}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          // Kirim deskripsi apa adanya agar baris baru (Enter) tetap tersimpan.
          description,
          matchKind,
          matchDate,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          courtName: courtName.trim(),
          province,
          cityName,
          minRating: min,
          maxRating: max,
          gender,
          isPrivate,
          openSlots: openSlots === "" ? null : Number(openSlots),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(json.message ?? "Pengaturan pertandingan disimpan.");
      router.refresh();
    } catch (err) {
      logError("match.settings.panel", err, { matchId: match.id });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Pencil className="h-4 w-4" /> Pengaturan Pertandingan
            </CardTitle>
            <CardDescription className="text-xs">
              Ubah judul, jadwal, lokasi, rentang MPR, gender, privasi, dan slot yang dibuka.
            </CardDescription>
          </div>
          {!isOpen && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px]"
              onClick={() => setIsOpen(true)}
            >
              <Pencil className="h-3.5 w-3.5" /> Edit Pengaturan
            </Button>
          )}
        </div>
      </CardHeader>
      {isOpen && (
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="settingsTitle" className="text-xs font-semibold text-slate-700">
              Judul Pertandingan
            </Label>
            <Input
              id="settingsTitle"
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Judul pertandingan"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Format Pertandingan</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["single", "double"] as MatchKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => changeMatchKind(kind)}
                  disabled={isSaving}
                  aria-pressed={matchKind === kind}
                  className={`flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-all disabled:opacity-60 ${
                    matchKind === kind
                      ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <span className="text-xs font-bold">{MATCH_KIND_LABELS[kind]}</span>
                  <span className="text-[10px] text-slate-400">
                    {kind === "single" ? "1 pemain per sisi" : "2 pemain per sisi"}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="settingsDescription" className="text-xs font-semibold text-slate-700">
              Deskripsi (opsional)
            </Label>
            <Textarea
              id="settingsDescription"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Catatan tambahan untuk pemain"
              rows={2}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="settingsDate" className="text-xs font-semibold text-slate-700">
                Tanggal
              </Label>
              <Input
                id="settingsDate"
                type="date"
                value={matchDate}
                onChange={(event) => setMatchDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settingsTimeRange" className="text-xs font-semibold text-slate-700">
                Jadwal Match
              </Label>
              <Input
                id="settingsTimeRange"
                value={timeRange}
                onChange={(event) => setTimeRange(event.target.value)}
                placeholder="19:00 - 22:00"
                autoComplete="off"
              />
              <p className="text-[11px] text-slate-500">
                Tulis jam mulai dan jam selesai, mis. 19:00 - 22:00.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="settingsProvince" className="text-xs font-semibold text-slate-700">
                Provinsi
              </Label>
              <select
                id="settingsProvince"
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
              <Label htmlFor="settingsCity" className="text-xs font-semibold text-slate-700">
                Kota / Kabupaten
              </Label>
              <select
                id="settingsCity"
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
            <Label htmlFor="settingsCourt" className="text-xs font-semibold text-slate-700">
              Lokasi / Lapangan
            </Label>
            <Input
              id="settingsCourt"
              value={courtName}
              onChange={(event) => setCourtName(event.target.value)}
              placeholder="Nama lapangan"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="settingsMinRating" className="text-xs font-semibold text-slate-700">
                Rekomendasi MPR (minimum)
              </Label>
              <Input
                id="settingsMinRating"
                type="number"
                min={MPR_MIN}
                max={MPR_MAX}
                step={100}
                value={minRating}
                onChange={(event) => setMinRating(event.target.value)}
                placeholder={String(MPR_MIN)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settingsMaxRating" className="text-xs font-semibold text-slate-700">
                Rekomendasi MPR (maksimum)
              </Label>
              <Input
                id="settingsMaxRating"
                type="number"
                min={MPR_MIN}
                max={MPR_MAX}
                step={100}
                value={maxRating}
                onChange={(event) => setMaxRating(event.target.value)}
                placeholder={String(MPR_MAX)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Batas Gender</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GENDER_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setGender(option)}
                  disabled={isSaving}
                  aria-pressed={gender === option}
                  className={`rounded-xl border p-2.5 text-left text-xs font-bold transition-all ${
                    gender === option
                      ? "border-matchpoin-navy bg-matchpoin-navy/[0.05] text-matchpoin-navy shadow-sm"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  {MATCH_GENDER_LABELS[option]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-700">Privasi</Label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: false, label: "Publik", desc: "Tampil di daftar terbuka." },
                  { id: true, label: "Privat", desc: "Hanya peserta dan undangan." },
                ].map((option) => (
                  <button
                    key={String(option.id)}
                    type="button"
                    onClick={() => setIsPrivate(option.id)}
                    disabled={isSaving}
                    aria-pressed={isPrivate === option.id}
                    className={`flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-all ${
                      isPrivate === option.id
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
            <div className="space-y-2">
              <Label htmlFor="settingsOpenSlots" className="text-xs font-semibold text-slate-700">
                Slot Pemain yang Dibuka
              </Label>
              <Input
                id="settingsOpenSlots"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={openSlots}
                onChange={(event) => setOpenSlots(event.target.value.replace(/\D/g, ""))}
                placeholder="Kosongkan untuk default"
              />
              <p className="text-[11px] text-slate-500">
                Jumlah pemain ditentukan host. Kapasitas tidak turun di bawah pemain
                terkonfirmasi; permohonan yang masih menunggu tidak dihitung.
              </p>
            </div>
          </div>

          {error && (
            <p className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
              {error}
            </p>
          )}
          {notice && (
            <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
              {notice}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="tennis"
              className="h-8 gap-1 text-[11px] font-bold text-matchpoin-navy"
              disabled={isSaving}
              onClick={() => void save()}
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Simpan Pengaturan
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px]"
              disabled={isSaving}
              onClick={resetForm}
            >
              Kembalikan
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 gap-1 text-[11px]"
              disabled={isSaving}
              onClick={close}
            >
              <X className="h-3.5 w-3.5" /> Tutup
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}