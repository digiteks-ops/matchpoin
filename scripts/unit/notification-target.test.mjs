import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { resolveNotificationTarget } from "../../src/lib/notifications/notification-target-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("permohonan slot pertandingan mengarah ke detail pertandingan", () => {
  // Kasus yang dilaporkan: notifikasi "Permohonan Bergabung" dari pemain yang
  // mengajukan slot pertandingan tidak membuka halaman apa pun saat diklik.
  assert.equal(
    resolveNotificationTarget({
      type: "player_joined",
      referenceId: "m-123",
      data: { matchId: "m-123", matchTitle: "Open Match" },
    }),
    "/matches/m-123"
  );
});

test("semua notifikasi pertandingan memakai detail pertandingan", () => {
  for (const type of [
    "match_challenge",
    "challenge_accepted",
    "challenge_rejected",
    "challenge_expired",
    "match_cancelled",
    "result_submitted",
    "result_confirmed",
    "result_disputed",
    "result_resolved",
    "player_joined",
  ]) {
    assert.equal(resolveNotificationTarget({ type, referenceId: "m-1" }), "/matches/m-1", type);
  }
  assert.equal(
    resolveNotificationTarget({ type: "match_invitation", referenceId: "m-9" }),
    "/undangan/m-9"
  );
});

test("id rujukan boleh datang dari data notifikasi", () => {
  assert.equal(
    resolveNotificationTarget({ type: "result_submitted", data: { matchId: "m-7" } }),
    "/matches/m-7"
  );
  assert.equal(
    resolveNotificationTarget({ type: "community_invite", data: { communityId: "c-3" } }),
    "/communities/c-3"
  );
});

test("pengajuan host diarahkan ke kotak masuk yang tepat", () => {
  assert.equal(
    resolveNotificationTarget({ type: "community_host_request", data: { kind: "join" } }),
    "/host"
  );
  assert.equal(
    resolveNotificationTarget({ type: "community_host_request", data: { kind: "new" } }),
    "/admin/communities"
  );
  assert.equal(resolveNotificationTarget({ type: "community_join_request" }), "/host");
  assert.equal(
    resolveNotificationTarget({ type: "community_host_decision", data: { approved: true, communityId: "c-1" } }),
    "/communities/c-1"
  );
  assert.equal(
    resolveNotificationTarget({ type: "community_host_decision", data: { approved: true } }),
    "/host"
  );
  assert.equal(
    resolveNotificationTarget({ type: "community_host_decision", data: { approved: false } }),
    "/jadi-host"
  );
});

test("notifikasi tanpa halaman tujuan mengembalikan null", () => {
  assert.equal(resolveNotificationTarget({ type: "admin_announcement", title: "Halo" }), null);
  assert.equal(resolveNotificationTarget({ type: "player_joined" }), null);
  assert.equal(resolveNotificationTarget(null), null);
  assert.equal(resolveNotificationTarget({}), null);
});

test("lonceng dan halaman notifikasi memakai resolver yang sama", async () => {
  const bell = await read("src/components/notifications/notification-bell.tsx");
  const page = await read("src/app/notifications/page.tsx");

  // Regresi: dulu keduanya menduplikasi percabangan tipe dan melewatkan
  // `player_joined`, sehingga klik tidak berpindah halaman.
  for (const source of [bell, page]) {
    assert.match(source, /resolveNotificationTarget/);
    assert.match(source, /notification-target-core\.mjs/);
    assert.doesNotMatch(source, /community_join_request"\) \{\s*router\.push\("\/host"\)/);
  }
  assert.match(bell, /router\.push\(target\)/);
});
