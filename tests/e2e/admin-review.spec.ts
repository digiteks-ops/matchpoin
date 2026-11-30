import {
  test,
  expect,
  login,
  adminCreds,
  playerCreds,
  player2Creds,
  requireEnv,
  serviceRest,
  userIdByEmail,
  cronAuthHeaders,
} from "./helpers";

/**
 * Smoke test manual Phase 4 (admin review) yang dijalankan lewat browser:
 *   1. Pemain membuat TANTANGAN, lawan menerima.
 *   2. Pemain membuat OPEN MATCH, pemain kedua bergabung, host menerima.
 *   3. Host mengirim hasil + foto bukti, lawan mengonfirmasi.
 *   4. Admin mengganti pemenang lalu membatalkan (void) pertandingan.
 *   5. Cron kedaluwarsa tantangan menandai tantangan yang jadwalnya lewat.
 *
 * Butuh: TEST_PLAYER_*, TEST_PLAYER2_*, TEST_ADMIN_* dan service role key.
 */

requireEnv(
  test,
  [
    "TEST_PLAYER_EMAIL",
    "TEST_PLAYER_PASSWORD",
    "TEST_PLAYER2_EMAIL",
    "TEST_PLAYER2_PASSWORD",
    "TEST_ADMIN_EMAIL",
    "TEST_ADMIN_PASSWORD",
    "SUPABASE_SERVICE_ROLE_KEY",
  ],
  "akun uji / service role belum diisi"
);

// 1x1 PNG: cukup untuk melewati verifikasi magic bytes dan kompresi browser.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const PREFIX = `E2E-Review-${Date.now()}`;

/**
 * Anti rating-farming blocks a new challenge when the same pair already played
 * SAME_PAIR_MAX_MATCHES times in SAME_PAIR_WINDOW_DAYS. These specs are re-run
 * often against the shared test accounts, so leftover matches from earlier runs
 * make later runs fail with a 400 that looks unrelated to what is being tested.
 * Clear only this suite's own matches (identified by its E2E-Review prefix).
 */
async function clearStaleReviewMatches() {
  const { body } = await serviceRest(
    `matches?select=id&title=like.${encodeURIComponent("E2E-Review-%")}`
  );
  for (const row of Array.isArray(body) ? body : []) {
    await deleteMatch(row.id);
  }
}

async function deleteMatch(matchId: string) {
  await serviceRest(`disputes?match_id=eq.${matchId}`, { method: "DELETE" });
  await serviceRest(`rating_history?match_id=eq.${matchId}`, { method: "DELETE" });
  await serviceRest(`match_results?match_id=eq.${matchId}`, { method: "DELETE" });
  await serviceRest(`match_participants?match_id=eq.${matchId}`, { method: "DELETE" });
  await serviceRest(`matches?id=eq.${matchId}`, { method: "DELETE" });
}

async function poll<T>(probe: () => Promise<T | null>, label: string, timeoutMs = 25_000): Promise<T> {
  const startedAt = Date.now();
  let last: T | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    last = await probe();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timeout menunggu ${label} (nilai terakhir: ${JSON.stringify(last)})`);
}

async function opponentDisplayName(userId: string): Promise<string> {
  const { body } = await serviceRest(
    `public_players?select=display_name&user_id=eq.${userId}`
  );
  const name = Array.isArray(body) ? body[0]?.display_name : null;
  if (!name) throw new Error("Akun pemain kedua tidak punya profil publik.");
  return name as string;
}

async function fillMatchBasics(page: Parameters<typeof login>[0], title: string) {
  await page.locator("#title").fill(title);
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.locator("#matchDate").fill(tomorrow);
  await page.locator("#startTime").fill("18:00");
  await page.locator("#courtName").fill("E2E Court");

  const provinceSelect = page.locator("#province");
  await provinceSelect.selectOption({ label: "Sulawesi Selatan" }).catch(async () => {
    await provinceSelect.selectOption({ index: 1 });
  });
  // Cities load asynchronously after the province changes. Waiting for the
  // option to be *attached* avoids selecting from a still-empty list (which
  // left the form incomplete and hung the flow).
  const citySelect = page.locator("#cityName");
  await page
    .waitForFunction(() => document.querySelectorAll("#cityName option").length > 1, undefined, {
      timeout: 30_000,
    })
    .catch(() => undefined);
  await citySelect.selectOption({ label: "Makassar" }).catch(async () => {
    await citySelect.selectOption({ index: 1 });
  });
}

async function createChallengeViaUi(
  page: Parameters<typeof login>[0],
  title: string,
  opponentId: string
) {
  await page.goto("/matches/new");
  await page.getByRole("button", { name: /^Tantang/ }).click();
  await fillMatchBasics(page, title);

  const opponentSelect = page.locator("#singlesOpponent");
  await page
    .locator(`#singlesOpponent option[value="${opponentId}"]`)
    .waitFor({ state: "attached", timeout: 30_000 });
  await opponentSelect.selectOption(opponentId);

  const submit = page.getByRole("button", { name: /^Buat Pertandingan$/ });
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await submit.click();
  await page.waitForURL(/\/matches\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const matchId = page.url().match(/\/matches\/([0-9a-f-]{36})/)?.[1];
  if (!matchId) throw new Error("Tantangan tidak menghasilkan URL pertandingan.");
  return matchId;
}

async function createOpenMatchViaUi(
  page: Parameters<typeof login>[0],
  title: string
) {
  await page.goto("/matches/new");
  await page.getByRole("button", { name: /^Open Match/ }).click();
  await fillMatchBasics(page, title);
  // Open matches default to a narrow MPR range, which can exclude the second
  // test account. Widen it so the join in the next step is allowed.
  await page.locator("#minRating").fill("1000").catch(() => undefined);
  await page.locator("#maxRating").fill("16500").catch(() => undefined);

  const submit = page.getByRole("button", { name: /^Buat Pertandingan Terbuka$/ });
  await expect(submit).toBeEnabled({ timeout: 30_000 });
  await submit.click();
  await page.waitForURL(/\/matches\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const matchId = page.url().match(/\/matches\/([0-9a-f-]{36})/)?.[1];
  if (!matchId) throw new Error("Open match tidak menghasilkan URL pertandingan.");
  return matchId;
}

async function acceptChallenge(page: Parameters<typeof login>[0], matchId: string) {
  await page.goto(`/matches/${matchId}`);
  const button = page.getByRole("button", { name: /^Terima$/ }).first();
  await expect(button).toBeVisible({ timeout: 30_000 });
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/invites/") && res.request().method() === "POST"
    ),
    button.click(),
  ]);
  expect(response.status()).toBe(200);
}

async function submitResultWithPhoto(
  page: Parameters<typeof login>[0],
  matchId: string,
  team1Score: number,
  team2Score: number
) {
  await page.goto(`/matches/${matchId}`);
  await page.getByRole("button", { name: /^Kirim Hasil$/ }).first().click();

  const form = page.locator("form[aria-busy]");
  await form.locator("#team1Score").fill(String(team1Score));
  await form.locator("#team2Score").fill(String(team2Score));

  await form
    .locator('input[type="file"]')
    .setInputFiles({ name: "bukti-e2e.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText(/1 foto diunggah/)).toBeVisible({ timeout: 40_000 });

  await form.locator('input[type="checkbox"]').check();

  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes(`/api/matches/${matchId}/submit-result`) && res.request().method() === "POST"
    ),
    form.getByRole("button", { name: /^Kirim Hasil$/ }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.getByText(/Hasil terkirim/i).first()).toBeVisible({ timeout: 20_000 });
}

async function confirmResult(page: Parameters<typeof login>[0], matchId: string) {
  await page.goto(`/matches/${matchId}`);
  const button = page.getByRole("button", { name: /Terima Hasil/ });
  await expect(button).toBeVisible({ timeout: 30_000 });
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes(`/api/matches/${matchId}/confirm`) && res.request().method() === "POST"
    ),
    button.click(),
  ]);
  expect(response.status()).toBe(200);
  await poll(async () => {
    const { body } = await serviceRest(`match_results?select=status&match_id=eq.${matchId}`);
    return Array.isArray(body) && body[0]?.status === "confirmed" ? true : null;
  }, "hasil terkonfirmasi");
}

async function adminResolve(
  page: Parameters<typeof login>[0],
  title: string,
  action: "change_winner" | "void",
  scores?: { team1: number; team2: number }
) {
  await page.goto("/admin/sengketa");
  const card = page
    .locator("div.rounded-xl.border-slate-200")
    .filter({ hasText: title })
    .first();
  await expect(card).toBeVisible({ timeout: 30_000 });

  await card
    .getByRole("button", { name: action === "void" ? /^Void$/ : /Ganti Pemenang/ })
    .click();

  if (action === "change_winner") {
    const inputs = card.locator('input[type="number"]');
    await inputs.nth(0).fill(String(scores?.team1 ?? 0));
    await inputs.nth(1).fill(String(scores?.team2 ?? 0));
  }
  await card
    .locator("textarea")
    .fill(action === "void" ? "E2E: pertandingan dibatalkan admin" : "E2E: skor dikoreksi admin");

  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/resolve") && res.request().method() === "POST"
    ),
    card.getByRole("button", { name: /Simpan Keputusan/ }).click(),
  ]);
  expect(response.status()).toBe(200);
  const json = (await response.json()) as { success?: boolean; message?: string };
  expect(json.success, json.message).toBe(true);
  return json;
}

test.describe.serial("Phase 4 admin review smoke", () => {
  test.setTimeout(240_000);

  let challengeId = "";
  let openMatchId = "";
  let expiredChallengeId = "";

  test.beforeAll(async () => {
    await clearStaleReviewMatches();
  });

  test.afterAll(async () => {
    for (const id of [challengeId, openMatchId, expiredChallengeId]) {
      if (id) await deleteMatch(id);
    }
    await clearStaleReviewMatches();
  });

  test("pemain membuat Tantang dan lawan menerimanya", async ({ page, browser }) => {
    const player = playerCreds();
    const player2 = player2Creds();
    const player2Id = await userIdByEmail(player2.email);
    test.skip(!player2Id, "BLOCKED: akun pemain kedua tidak ada");

    await login(page, player.email, player.password);
    challengeId = await createChallengeViaUi(page, `${PREFIX} Tantang`, player2Id!);

    const { body: inviteRows } = await serviceRest(
      `match_participants?select=user_id,metadata&match_id=eq.${challengeId}`
    );
    const invite = (inviteRows as { user_id: string; metadata: { status?: string } }[]).find(
      (row) => row.user_id === player2Id
    );
    expect(invite?.metadata?.status).toBe("invited");

    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    await login(page2, player2.email, player2.password);
    await acceptChallenge(page2, challengeId);

    await poll(async () => {
      const { body } = await serviceRest(
        `match_participants?select=metadata&match_id=eq.${challengeId}&user_id=eq.${player2Id}`
      );
      return Array.isArray(body) && body[0]?.metadata?.status === "confirmed" ? true : null;
    }, "tantangan diterima");
    await context2.close();
  });

  test("pemain membuat Open Match, pemain kedua bergabung dan host menerima", async ({
    page,
    browser,
  }) => {
    const player = playerCreds();
    const player2 = player2Creds();
    const player2Id = await userIdByEmail(player2.email);
    test.skip(!player2Id, "BLOCKED: akun pemain kedua tidak ada");

    await login(page, player.email, player.password);
    openMatchId = await createOpenMatchViaUi(page, `${PREFIX} Open`);
    expect(openMatchId).toBeTruthy();

    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    await login(page2, player2.email, player2.password);
    await page2.goto(`/matches/${openMatchId}`);
    const [joinResponse] = await Promise.all([
      page2.waitForResponse(
        (res) => res.url().includes(`/api/matches/${openMatchId}/join`) && res.request().method() === "POST"
      ),
      page2.getByRole("button", { name: /ajukan slot|gabung/i }).first().click(),
    ]);
    expect(joinResponse.status()).toBe(200);

    await page.goto(`/matches/${openMatchId}`);
    const accept = page.getByRole("button", { name: /^Terima$/ }).first();
    await expect(accept).toBeVisible({ timeout: 30_000 });
    await accept.click();
    await poll(async () => {
      const { body } = await serviceRest(
        `match_participants?select=metadata&match_id=eq.${openMatchId}&user_id=eq.${player2Id}`
      );
      return Array.isArray(body) && body[0]?.metadata?.status === "confirmed" ? true : null;
    }, "slot open match diterima");
    await context2.close();
  });

  test("hasil + foto bukti dikirim lalu dikonfirmasi lawan", async ({ page, browser }) => {
    const player = playerCreds();
    const player2 = player2Creds();

    await login(page, player.email, player.password);
    await submitResultWithPhoto(page, challengeId, 6, 3);

    const { body: proofs } = await serviceRest(
      `match_results?select=metadata&match_id=eq.${challengeId}`
    );
    const proofPaths = (proofs as { metadata?: { photo_proofs?: string[] } }[])[0]?.metadata
      ?.photo_proofs;
    expect(proofPaths?.length).toBe(1);
    expect(proofPaths?.[0]).toContain(`matches/${challengeId}/proof/`);

    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    await login(page2, player2.email, player2.password);
    await confirmResult(page2, challengeId);
    await context2.close();
  });

  test("admin mengganti pemenang lalu membatalkan (void) tantangan", async ({ page }) => {
    const admin = adminCreds();
    await login(page, admin.email, admin.password);

    // Ganti pemenang: skor 8-3 untuk host diubah menjadi 3-8 (Tim 2 menang).
    await adminResolve(page, `${PREFIX} Tantang`, "change_winner", { team1: 3, team2: 8 });
    const { body: changed } = await serviceRest(
      `match_results?select=winner_team,team1_score,team2_score,status&match_id=eq.${challengeId}`
    );
    expect(changed[0]).toMatchObject({
      winner_team: 2,
      team1_score: 3,
      team2_score: 8,
      status: "confirmed",
    });

    // Void: pertandingan dibatalkan, hasil ditolak, kartu hilang dari antrean.
    await adminResolve(page, `${PREFIX} Tantang`, "void");
    await poll(async () => {
      const { body } = await serviceRest(`matches?select=status&id=eq.${challengeId}`);
      return Array.isArray(body) && body[0]?.status === "cancelled" ? true : null;
    }, "pertandingan dibatalkan");
    const { body: voided } = await serviceRest(
      `match_results?select=status&match_id=eq.${challengeId}`
    );
    expect(voided[0]?.status).toBe("rejected");
    await expect(page.getByText(`${PREFIX} Tantang`, { exact: true })).toHaveCount(0, {
      timeout: 20_000,
    });
  });

  test("admin mengganti pemenang open match yang sudah dikonfirmasi", async ({
    page,
    browser,
  }) => {
    const player = playerCreds();
    const player2 = player2Creds();
    const admin = adminCreds();

    await login(page, player.email, player.password);
    await submitResultWithPhoto(page, openMatchId, 6, 2);

    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    await login(page2, player2.email, player2.password);
    await confirmResult(page2, openMatchId);
    await context2.close();

    await page.context().clearCookies();
    await login(page, admin.email, admin.password);
    await adminResolve(page, `${PREFIX} Open`, "change_winner", { team1: 2, team2: 8 });
    const { body } = await serviceRest(
      `match_results?select=winner_team,team1_score,team2_score,status&match_id=eq.${openMatchId}`
    );
    expect(body[0]).toMatchObject({ winner_team: 2, team1_score: 2, team2_score: 8, status: "confirmed" });
  });

  test("cron kedaluwarsa tantangan menandai tantangan yang jadwalnya lewat", async ({
    page,
  }) => {
    const player = playerCreds();
    const player2 = player2Creds();
    const organizerId = await userIdByEmail(player.email);
    const player2Id = await userIdByEmail(player2.email);
    test.skip(!organizerId || !player2Id, "BLOCKED: akun pemain tidak lengkap");

    // Fixture dibuat lewat service role: pasangan ini sudah bertemu 2x di suite
    // ini, sehingga aturan anti rating-farming (maks 2 per 7 hari) akan menolak
    // tantangan ketiga bila dibuat lewat UI. Yang diuji di sini adalah cron-nya.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const created = await serviceRest("matches", {
      method: "POST",
      body: JSON.stringify({
        title: `${PREFIX} Expired`,
        organizer_id: organizerId,
        match_date: yesterday,
        start_time: "08:00:00",
        max_players: 2,
        is_challenge: true,
        is_private: true,
        status: "open",
        metadata: { category: "mens_singles", race_to: 8 },
      }),
    });
    expect(created.ok, JSON.stringify(created.body)).toBe(true);
    expiredChallengeId = (created.body as { id: string }[])[0].id;

    const invited = await serviceRest("match_participants", {
      method: "POST",
      body: JSON.stringify([
        {
          match_id: expiredChallengeId,
          user_id: organizerId,
          team: 1,
          is_organizer: true,
          metadata: { status: "confirmed" },
        },
        {
          match_id: expiredChallengeId,
          user_id: player2Id,
          team: 2,
          is_organizer: false,
          metadata: { status: "invited" },
        },
      ]),
    });
    expect(invited.ok, JSON.stringify(invited.body)).toBe(true);

    const cron = await page.request.get("/api/cron/expire-challenges", {
      headers: cronAuthHeaders(),
    });
    // Without the secret the endpoint correctly refuses the call; that is an
    // environment gap, not a cron defect, so report it as blocked.
    test.skip(cron.status() === 401, "BLOCKED: CRON_SECRET belum diset di .env.test.local");
    expect(cron.status()).toBe(200);
    expect((await cron.json()).success).toBe(true);

    await poll(async () => {
      const { body } = await serviceRest(`matches?select=status&id=eq.${expiredChallengeId}`);
      return Array.isArray(body) && body[0]?.status === "expired" ? true : null;
    }, "tantangan kedaluwarsa");

    const { body: notifications } = await serviceRest(
      `notifications?select=type,data&type=eq.challenge_expired&order=created_at.desc&limit=20`
    );
    expect(
      (notifications as { type: string; data?: { matchId?: string } }[]).some(
        (row) => row.type === "challenge_expired" && row.data?.matchId === expiredChallengeId
      )
    ).toBe(true);
  });
});
