import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("host yang sudah aktif tetap dapat mendaftarkan komunitas baru", async () => {
  // Regresi: halaman /jadi-host dulu menyembunyikan seluruh formulir ketika
  // pengguna sudah punya role host, sehingga host tanpa komunitas (dan host
  // yang ingin menambah komunitas) berhenti di pesan "Anda sudah memiliki
  // akses host".
  const page = await read("src/app/(protected)/jadi-host/page.tsx");
  assert.match(page, /const isHost = hasRole\(roles, "host"\)/);
  assert.match(page, /<HostRequestPanel[\s\S]*?initialTab=\{isHost \? "new" : "join"\}/);
  assert.doesNotMatch(page, /\) : \(\s*<HostRequestPanel/);

  const panel = await read("src/components/community/host-request-panel.tsx");
  assert.match(panel, /initialTab\?: "join" \| "new"/);
  assert.match(panel, /<Tabs defaultValue=\{initialTab\}>/);
});

test("tautan Buat Komunitas tidak lagi berputar ke dasbor host", async () => {
  const hostPage = await read("src/app/host/page.tsx");
  assert.match(hostPage, /href="\/jadi-host"[\s\S]{0,200}Buat Komunitas/);

  const recordPage = await read("src/app/host/matches/record/page.tsx");
  assert.match(recordPage, /href="\/jadi-host"[\s\S]{0,200}Buat Komunitas/);
  assert.doesNotMatch(recordPage, /href="\/host"[\s\S]{0,200}Buat Komunitas/);
});

test("menu admin rata di mobile dan menandai halaman aktif", async () => {
  const nav = await read("src/app/admin/admin-nav.tsx");
  assert.match(nav, /grid grid-cols-2/);
  assert.match(nav, /sm:flex sm:flex-wrap/);
  assert.match(nav, /usePathname/);
  assert.match(nav, /aria-current=\{isActive \? "page" : undefined\}/);

  const layout = await read("src/app/admin/layout.tsx");
  assert.match(layout, /<AdminNav/);
  assert.doesNotMatch(layout, /flex gap-1 overflow-x-auto/);
});

test("tabel liga komunitas muat di layar 360px tanpa scroll samping", async () => {
  const page = await read("src/app/communities/[id]/page.tsx");
  assert.match(page, /<table className="w-full table-fixed text-xs">/);
  assert.match(page, /<colgroup>/);
  // Kolom "Main" disembunyikan di mobile dan nilainya dipindah ke sub-baris nama.
  assert.match(page, /hidden w-\[14%\] sm:table-column/);
  assert.match(page, /sm:hidden">\s*\{row\.played\} main/);
  assert.doesNotMatch(page, /min-w-\[300px\]/);
});

test("grid kartu admin dan host memakai track minmax agar tidak melebar", async () => {
  const review = await read("src/app/admin/sengketa/AdminReviewClient.tsx");
  assert.match(review, /grid-cols-\[minmax\(0,1fr\)\] gap-3 lg:grid-cols-\[repeat\(2,minmax\(0,1fr\)\)\]/);
  assert.doesNotMatch(review, /"grid gap-3 lg:grid-cols-2"/);

  const host = await read("src/app/host/page.tsx");
  assert.match(host, /grid-cols-\[minmax\(0,1fr\)\] gap-5 lg:grid-cols-\[repeat\(2,minmax\(0,1fr\)\)\]/);
});
