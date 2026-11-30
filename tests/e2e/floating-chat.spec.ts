import type { Page } from "@playwright/test";
import {
  test,
  expect,
  login,
  playerCreds,
  player2Creds,
  requireEnv,
  serviceRest,
} from "./helpers";

requireEnv(
  test,
  [
    "TEST_PLAYER_EMAIL",
    "TEST_PLAYER_PASSWORD",
    "TEST_PLAYER2_EMAIL",
    "TEST_PLAYER2_PASSWORD",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ],
  "two player accounts are required for the floating chat flow"
);

// Dev server compiles each route on first hit in this suite.
test.setTimeout(120_000);

const createdConversationIds = new Set<string>();

async function openWidget(page: Page) {
  const launcher = page.getByRole("button", { name: "Buka chat" });
  await expect(launcher).toBeVisible({ timeout: 30_000 });
  await launcher.click();
  const dialog = page.getByRole("dialog", { name: "Chat" });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  return dialog;
}

async function deleteConversation(conversationId: string) {
  // Messages and members reference the conversation, so remove them first.
  await serviceRest(`messages?conversation_id=eq.${conversationId}`, { method: "DELETE" });
  await serviceRest(`conversation_members?conversation_id=eq.${conversationId}`, {
    method: "DELETE",
  });
  await serviceRest(`conversations?id=eq.${conversationId}`, { method: "DELETE" });
}

test.afterAll(async () => {
  for (const conversationId of Array.from(createdConversationIds)) {
    await deleteConversation(conversationId);
  }
});

test("pemain mencari pemain lain lalu memulai chat pribadi dari widget", async ({ page }) => {
  const player = playerCreds();
  const player2 = player2Creds();
  await login(page, player.email, player.password);

  const dialog = await openWidget(page);

  // Buka mode pencarian dari header daftar percakapan.
  await dialog.getByRole("button", { name: "Cari pemain" }).click();
  await expect(dialog.getByText("Pemain atau host mana pun")).toBeVisible();

  const searchInput = dialog.getByRole("searchbox", { name: "Cari pemain atau host" });
  const searchResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/chat/search") && response.request().method() === "GET"
  );
  await searchInput.fill("Rizky");
  expect((await searchResponse).status()).toBe(200);

  // Hasil pencarian adalah pemain lain (bukan admin), lengkap dengan rating MPR.
  const target = dialog.getByRole("button", { name: /Rizky Tennis/ });
  await expect(target).toBeVisible({ timeout: 15_000 });
  await expect(target).toContainText("MPR");

  const openResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/chat") && response.request().method() === "POST"
  );
  await target.click();
  const opened = await openResponse;
  expect(opened.status()).toBe(200);
  const payload = (await opened.json()) as { conversationId?: string };
  const conversationId = payload.conversationId;
  expect(conversationId).toBeTruthy();
  if (conversationId) createdConversationIds.add(conversationId);

  // Percakapan langsung terbuka di widget, tanpa berpindah halaman.
  await expect(dialog.getByText(/Rizky Tennis/).first()).toBeVisible({ timeout: 20_000 });
  expect(page.url()).not.toContain("/chat/");

  const greeting = `Halo dari widget ${Date.now()}`;
  await dialog.getByRole("textbox", { name: "Pesan" }).fill(greeting);
  const sendResponse = page.waitForResponse(
    (response) =>
      response.url().includes(`/api/chat/${conversationId}/messages`) &&
      response.request().method() === "POST"
  );
  await dialog.getByRole("button", { name: "Kirim pesan" }).click();
  expect((await sendResponse).status()).toBe(200);
  await expect(dialog.getByText(greeting)).toBeVisible({ timeout: 20_000 });

  // Kembali ke daftar: percakapan baru muncul di sana.
  await dialog.getByRole("button", { name: "Kembali ke daftar percakapan" }).click();
  await expect(dialog.getByText("Chat", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Rizky Tennis/ })).toBeVisible({
    timeout: 20_000,
  });
});

test("filter host hanya menampilkan pemain dengan role host", async ({ page }) => {
  const player = playerCreds();
  await login(page, player.email, player.password);

  const dialog = await openWidget(page);
  await dialog.getByRole("button", { name: "Cari pemain" }).click();

  const hostTab = dialog.getByRole("tab", { name: "Host saja" });
  await hostTab.click();
  await expect(hostTab).toHaveAttribute("aria-selected", "true");

  const hostResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/chat/search") && response.url().includes("role=host")
  );
  await dialog.getByRole("searchbox", { name: "Cari pemain atau host" }).fill("Admin");
  expect((await hostResponse).status()).toBe(200);

  // Setiap hasil membawa badge "Host" (bukan sekadar label tab).
  const firstResult = dialog.locator("ul > li").first();
  await expect(firstResult).toBeVisible({ timeout: 15_000 });
  await expect(firstResult.getByText("Host", { exact: true })).toBeVisible();
});

test("tamu tidak melihat tombol chat mengambang", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("banner").getByRole("link", { name: /^masuk$/i })
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Buka chat" })).toHaveCount(0);
});