import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const service = (
  await readFile(new URL("../../src/lib/services/match-service.ts", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");

test("nama penyelenggara/admin diresolusi dari profil walau tidak tampil di view publik", () => {
  // Admin dan profil privat tidak ada di public_players; fallback harus memakai
  // server admin reader agar nama organisasi tidak jatuh ke "Pemain".
  assert.match(service, /const reader = createAdminClient\(\) \?\? supabase;/);
  assert.match(
    service,
    /reader\.from\("users"\)\.select\("id, full_name, avatar_url"\)\.in\("id", missing\)/
  );
  assert.match(service, /reader\.from\("player_ratings"\)/);
});