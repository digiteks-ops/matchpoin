// Aturan susunan pemain: satu nama hanya boleh mengisi satu slot per match.
//
// Dropdown pemain di panel rotasi dan scheduler Mexicano memakai helper ini
// supaya pemain yang sudah menempati slot lain pada match yang sama tidak bisa
// dipilih lagi. Modul ini murni (tanpa React/database) agar aturannya bisa
// diuji lewat `node --test`.

/** Pesan seragam untuk seluruh jalur (UI dan server). */
export const DUPLICATE_PLAYER_MESSAGE =
  "Setiap pemain hanya boleh mengisi satu posisi dalam satu pertandingan.";

/**
 * Daftar pemain yang sudah menempati slot pada satu match.
 *
 * @param {string[]} teamA
 * @param {string[]} teamB
 * @returns {string[]}
 */
export function filledSlotIds(teamA, teamB) {
  return [...(Array.isArray(teamA) ? teamA : []), ...(Array.isArray(teamB) ? teamB : [])].filter(
    (id) => typeof id === "string" && id.length > 0
  );
}

/**
 * Pilihan yang boleh dipakai pada satu slot.
 *
 * `currentId` selalu ikut agar pilihan yang sedang aktif tetap tampil di
 * dropdown; pemain lain yang sudah mengisi slot pada match yang sama dibuang.
 *
 * @template {{ id: string }} T
 * @param {T[]} options seluruh pemain yang tersedia
 * @param {string[]} occupiedIds pemain yang sudah mengisi slot lain di match ini
 * @param {string} currentId nilai slot yang sedang diedit
 * @returns {T[]}
 */
export function selectablePlayers(options, occupiedIds, currentId) {
  const list = Array.isArray(options) ? options : [];
  const occupied = new Set(
    (Array.isArray(occupiedIds) ? occupiedIds : []).filter(
      (id) => typeof id === "string" && id && id !== currentId
    )
  );
  return list.filter((option) => option && !occupied.has(option.id));
}

/**
 * True bila ada id yang muncul lebih dari sekali. Mengembalikan id duplikat
 * pertama supaya pemanggil bisa menyebut nama pemainnya.
 *
 * @param {string[]} ids
 * @returns {string | null}
 */
export function findDuplicatePlayerId(ids) {
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id !== "string" || !id) continue;
    if (seen.has(id)) return id;
    seen.add(id);
  }
  return null;
}