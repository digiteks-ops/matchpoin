"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";

export interface PlayerOption {
  user_id: string;
  display_name: string;
  gender: string | null;
}

interface PlayerPickerProps {
  id: string;
  value: string;
  onChange: (userId: string) => void;
  players: PlayerOption[];
  placeholder?: string;
  loading?: boolean;
  disabled?: boolean;
  /** Pemain yang sudah dipilih di slot lain agar tidak muncul dua kali. */
  excludeIds?: string[];
}

/**
 * Pilihan pemain dengan pencarian ketik langsung.
 *
 * `<select>` bawaan sulit dipakai saat daftar pemain panjang, terutama di
 * ponsel. Komponen ini menampilkan input teks yang memfilter nama pemain
 * sambil mengetik, lalu menyimpan `user_id` pilihan.
 */
export function PlayerPicker({
  id,
  value,
  onChange,
  players,
  placeholder = "Ketik nama pemain...",
  loading = false,
  disabled = false,
  excludeIds = [],
}: PlayerPickerProps) {
  const selected = useMemo(
    () => players.find((player) => player.user_id === value) ?? null,
    [players, value]
  );
  const [query, setQuery] = useState(selected?.display_name ?? "");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Sinkronkan teks input ketika pilihan berubah dari luar (mis. reset mode).
  useEffect(() => {
    setQuery(selected?.display_name ?? "");
  }, [selected?.display_name, value]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [open]);

  const excluded = useMemo(() => new Set(excludeIds.filter(Boolean)), [excludeIds]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = players.filter((player) => {
      if (player.user_id === value) return true;
      if (excluded.has(player.user_id)) return false;
      if (!term) return true;
      return player.display_name.toLowerCase().includes(term);
    });
    return list.slice(0, 40);
  }, [players, query, value, excluded]);

  const selectPlayer = (player: PlayerOption) => {
    onChange(player.user_id);
    setQuery(player.display_name);
    setOpen(false);
  };

  const clear = () => {
    onChange("");
    setQuery("");
    setOpen(true);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          autoComplete="off"
          value={query}
          disabled={disabled || loading}
          placeholder={loading ? "Memuat pemain..." : placeholder}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm disabled:bg-slate-100 disabled:text-slate-500"
        />
        {value ? (
          <button
            type="button"
            onClick={clear}
            disabled={disabled}
            aria-label="Hapus pilihan pemain"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {open && !disabled && (
        <div
          id={`${id}-options`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-500">Tidak ada pemain yang cocok.</p>
          ) : (
            filtered.map((player) => {
              const isSelected = player.user_id === value;
              return (
                <button
                  key={player.user_id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectPlayer(player)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? "bg-matchpoin-navy/[0.06] font-semibold text-matchpoin-navy"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className="truncate">{player.display_name}</span>
                  {isSelected && <span className="shrink-0 text-[10px] text-slate-400">Terpilih</span>}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}