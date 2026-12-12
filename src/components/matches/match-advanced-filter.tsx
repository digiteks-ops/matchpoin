"use client";

import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

interface MatchAdvancedFilterProps {
  date: string;
  city: string;
  sport: string;
  minRating: number;
  maxRating: number;
  includeFull: boolean;
  hasFilter: boolean;
}

/**
 * Filter lanjutan (MPR + tampilkan laga penuh) untuk daftar pertandingan.
 *
 * Tanggal, kota, dan olahraga yang sedang dipilih dikirim sebagai input
 * tersembunyi supaya konteks pilihan pengguna tidak hilang saat filter MPR
 * diterapkan. Filter ini sengaja dilipat: pemilih hari adalah filter utama.
 */
export function MatchAdvancedFilter({
  date,
  city,
  sport,
  minRating,
  maxRating,
  includeFull,
  hasFilter,
}: MatchAdvancedFilterProps) {
  return (
    <form
      method="GET"
      action="/matches"
      className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-2 lg:grid-cols-4 sm:items-end"
    >
      <input type="hidden" name="date" value={date} />
      {city !== "all" && <input type="hidden" name="city" value={city} />}
      {sport !== "tennis" && <input type="hidden" name="sport" value={sport} />}

      <div className="space-y-1.5">
        <Label htmlFor="minRating" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          MPR Minimal
        </Label>
        <Input
          id="minRating"
          name="minRating"
          type="number"
          min={0}
          placeholder="Contoh: 1000"
          defaultValue={Number.isFinite(minRating) && minRating > 0 ? String(minRating) : ""}
          className="h-10"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="maxRating" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          MPR Maksimal
        </Label>
        <Input
          id="maxRating"
          name="maxRating"
          type="number"
          min={0}
          placeholder="Contoh: 1400"
          defaultValue={Number.isFinite(maxRating) && maxRating > 0 ? String(maxRating) : ""}
          className="h-10"
        />
      </div>

      <div className="flex items-center sm:pb-2">
        <label
          htmlFor="includeFull"
          className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600"
        >
          <input
            id="includeFull"
            name="includeFull"
            type="checkbox"
            value="1"
            defaultChecked={includeFull}
            className="h-4 w-4 rounded border-line text-matchpoin-tennis focus:ring-matchpoin-tennis"
          />
          Tampilkan yang penuh
        </label>
      </div>

      <div className="flex gap-2">
        <Button type="submit" variant="tennis" size="sm" className="w-full font-bold text-matchpoin-navy">
          Terapkan
        </Button>
        {hasFilter && (
          <Link href="/matches" className="w-full">
            <Button type="button" variant="outline" size="sm" className="w-full">
              Reset
            </Button>
          </Link>
        )}
      </div>
    </form>
  );
}
