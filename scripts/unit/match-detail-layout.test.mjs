import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (
  await readFile(
    new URL("../../src/components/matches/match-detail-client.tsx", import.meta.url),
    "utf8"
  )
).replace(/\r\n/g, "\n");

test("aturan pertandingan tampil di sidebar tepat di atas alur verifikasi", () => {
  const actionsCard = source.indexOf('>Aksi</CardTitle>');
  const rulesCard = source.indexOf(
    "<MatchRulesCard raceToScore={raceTo} courtSwitchAt={switchAt} />"
  );
  const verificationFlow = source.indexOf("Alur Verifikasi");

  assert.ok(actionsCard >= 0, "kartu Aksi harus ada");
  assert.ok(rulesCard >= 0, "kartu Aturan Pertandingan harus ada");
  assert.ok(verificationFlow >= 0, "Alur Verifikasi harus ada");
  assert.ok(rulesCard > actionsCard, "aturan harus berada di sidebar setelah kartu Aksi");
  assert.ok(rulesCard < verificationFlow, "aturan harus berada di atas Alur Verifikasi");
  // Hanya satu kartu aturan di halaman detail (tidak lagi di kolom utama).
  assert.equal(source.match(/<MatchRulesCard/g)?.length, 1);
});

test("tombol kirim hasil di sidebar dihapus, tetap tersedia di kartu hasil bawah", () => {
  assert.doesNotMatch(source, /viewer\.id && viewer\.isParticipant && !result/);
  assert.match(source, /canSubmitResult && \(\s*<Button/);
});

test("saran format aturan pertandingan memakai race to 6 poin", () => {
  assert.match(source, /const raceTo = DEFAULT_RACE_TO_SCORE;/);
});

test("kartu Aksi mobile tampil paling atas, sebelum kartu detail pertandingan", () => {
  const mobileActions = source.indexOf('<Card className="lg:hidden border-slate-200">');
  const detailCard = source.indexOf('<Card className="border-slate-200">\n          <CardHeader className="space-y-3">');
  assert.ok(mobileActions >= 0, "kartu Aksi mobile harus ada");
  assert.ok(detailCard >= 0, "kartu detail pertandingan harus ada");
  assert.ok(
    mobileActions < detailCard,
    "aksi ajukan slot di mobile harus muncul sebelum info pertandingan"
  );
});

test("pemohon dapat membatalkan pengajuan slot dari kartu Aksi", () => {
  const actionContent = source.indexOf("const actionCardContent = (");
  const cancel = source.indexOf("Batalkan Pengajuan Slot");
  assert.ok(actionContent >= 0, "konten Aksi bersama harus ada");
  assert.ok(cancel > actionContent, "tombol batalkan harus berada di konten Aksi");
  // Konten yang sama dipakai versi mobile dan desktop.
  assert.equal(
    (source.match(/\{actionCardContent\}/g) ?? []).length,
    2,
    "kartu Aksi mobile dan desktop memakai konten bersama"
  );
  assert.match(source, /\{viewer\.id && viewer\.isPending && \(/);
  assert.match(source, /onClick=\{handleCancelRequest\}/);
});

test("daftar permohonan bergabung terlihat semua pengunjung, tombol aksi khusus host", () => {
  // Visibilitas kartu tidak boleh digerbangi isOrganizer lagi.
  assert.match(
    source,
    /const showPendingRequests =\s*match\.pendingRequests\.length > 0;/
  );
  // Terima/Tolak tetap eksklusif untuk penyelenggara.
  const acceptButton = source.indexOf("onClick={() => handleAccept(p.userId)}");
  const rejectButton = source.indexOf("onClick={() => handleReject(p.userId)}");
  const organizerGuard = source.lastIndexOf("{viewer.isOrganizer && (", acceptButton);
  assert.ok(organizerGuard >= 0, "tombol aksi harus berada di dalam guard penyelenggara");
  assert.ok(organizerGuard < acceptButton, "guard penyelenggara mendahului tombol Terima");
  assert.ok(organizerGuard < rejectButton, "guard penyelenggara mendahului tombol Tolak");
});

test("kartu daftar pertandingan, aktivitas, dan komunitas memakai min-w-0 agar tidak melebar di mobile", async () => {
  const matchesPage = (
    await readFile(new URL("../../src/app/matches/page.tsx", import.meta.url), "utf8")
  ).replace(/\r\n/g, "\n");
  const communitiesPage = (
    await readFile(new URL("../../src/app/communities/page.tsx", import.meta.url), "utf8")
  ).replace(/\r\n/g, "\n");
  // Grid item tanpa min-w-0 melebar mengikuti min-content sehingga halaman
  // bisa di-scroll horizontal di layar sempit. Radius kartu boleh berubah
  // mengikuti tema, jadi yang diuji hanya jaminan min-w-0-nya.
  assert.match(matchesPage, /group flex h-full min-w-0 flex-col rounded-\w+/);
  assert.match(
    matchesPage,
    /group flex h-full min-w-0 flex-col rounded-\w+ border border-line bg-paper p-4/
  );
  assert.match(communitiesPage, /flex h-full min-w-0 flex-col/);
});
