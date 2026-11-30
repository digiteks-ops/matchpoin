import {
  test,
  expect,
  login,
  playerCreds,
  adminCreds,
  requireEnv,
} from "./helpers";

requireEnv(
  test,
  [
    "TEST_PLAYER_EMAIL",
    "TEST_PLAYER_PASSWORD",
    "TEST_ADMIN_EMAIL",
    "TEST_ADMIN_PASSWORD",
  ],
  "player + admin accounts are required"
);

/**
 * The audit asks for login/logout on every role and for the role gates in both
 * directions: a player must not reach the admin area, and an admin (which is
 * also a player) must still reach the player area.
 */
const ACCOUNTS = [
  { label: "player", creds: playerCreds, landing: /\/player/, canAdmin: false },
  { label: "super admin", creds: adminCreds, landing: /\/player/, canAdmin: true },
] as const;

for (const account of ACCOUNTS) {
  test(`${account.label} logs in, reaches the right area, and logs out`, async ({ page }) => {
    const { email, password } = account.creds();
    await login(page, email, password);
    await expect(page).toHaveURL(account.landing, { timeout: 25_000 });

    if (account.canAdmin) {
      await page.goto("/admin");
      await expect(page.getByText(/matchpoin admin/i).first()).toBeVisible({
        timeout: 20_000,
      });
    } else {
      // A player must never see the admin shell.
      await page.goto("/admin");
      await expect(page).toHaveURL(/\/(player|login)/, { timeout: 20_000 });
      await expect(page.getByText(/matchpoin admin/i)).toHaveCount(0);
    }

    // Logout is a navigation to /auth/logout; the app must land on /login.
    await page.goto("/auth/logout");
    await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });

    // The session must be gone: a protected route now bounces back to /login.
    await page.goto("/player");
    await expect(page).toHaveURL(/\/login\?redirectTo=/, { timeout: 20_000 });
  });
}

test("logging out clears the Supabase auth cookies", async ({ page, context }) => {
  const { email, password } = playerCreds();
  await login(page, email, password);

  const before = await context.cookies();
  expect(before.some((cookie) => /^sb-.*-auth-token/.test(cookie.name))).toBe(true);

  await page.goto("/auth/logout");
  await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });

  const after = await context.cookies();
  const live = after.filter(
    (cookie) => /^sb-.*-auth-token/.test(cookie.name) && cookie.value !== ""
  );
  expect(live).toHaveLength(0);
});