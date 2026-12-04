import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  RESEND_COOLDOWN_SECONDS,
  isEmailNotConfirmedError,
  mapResendError,
  resendCooldownRemaining,
} from "../../src/lib/auth/resend-core.mjs";
import {
  EMAIL_VERIFICATION_PATH,
  buildAuthCallbackUrl,
} from "../../src/lib/auth/callback-url.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("cooldown kirim ulang mencegah tombol ditekan berulang", () => {
  const now = 1_700_000_000_000;
  // Belum pernah mengirim: boleh langsung.
  assert.equal(resendCooldownRemaining(null, now), 0);
  assert.equal(resendCooldownRemaining(undefined, now), 0);

  // Baru saja mengirim: tunggu penuh.
  assert.equal(resendCooldownRemaining(now, now), RESEND_COOLDOWN_SECONDS);
  assert.equal(resendCooldownRemaining(now - 30_000, now), RESEND_COOLDOWN_SECONDS - 30);

  // Sudah lewat batas: boleh lagi, tidak pernah negatif.
  assert.equal(resendCooldownRemaining(now - 90_000, now), 0);
  assert.equal(resendCooldownRemaining(now - 999_000, now), 0);
});

test("cooldown aman terhadap jam yang mundur", () => {
  const now = 1_700_000_000_000;
  // Waktu kirim di masa depan (jam perangkat mundur) tidak membuka tombol.
  assert.equal(resendCooldownRemaining(now + 60_000, now), RESEND_COOLDOWN_SECONDS);
  assert.equal(resendCooldownRemaining(Number.NaN, now), RESEND_COOLDOWN_SECONDS);
});

test("pesan kirim ulang berbahasa Indonesia dan tidak membocorkan teks mentah", () => {
  const rate = mapResendError("email rate limit exceeded");
  assert.match(rate, /tunggu beberapa menit/i);

  const confirmed = mapResendError("Email already confirmed");
  assert.match(confirmed, /sudah diverifikasi/i);
  assert.match(confirmed, /masuk/i);

  const unknown = mapResendError("Some unexpected upstream failure");
  assert.match(unknown, /Gagal mengirim ulang/i);
  assert.doesNotMatch(unknown, /unexpected upstream/i);
});

test("hanya error 'email not confirmed' yang menampilkan tombol verifikasi", () => {
  assert.equal(isEmailNotConfirmedError("Email not confirmed"), true);
  assert.equal(isEmailNotConfirmedError("EMAIL NOT CONFIRMED"), true);
  // Kesalahan lain tidak boleh memunculkan tombol kirim ulang.
  assert.equal(isEmailNotConfirmedError("Invalid login credentials"), false);
  assert.equal(isEmailNotConfirmedError("email rate limit exceeded"), false);
  assert.equal(isEmailNotConfirmedError(undefined), false);
});

test("tautan verifikasi lewat callback server agar sinkronisasi tetap berjalan", () => {
  // Route server ini yang membuat baris pemain, menyimpan WhatsApp/referral, dan
  // mencatat terakhir login. Tautan yang langsung ke halaman klien akan
  // melewati semua itu.
  const url = buildAuthCallbackUrl("https://matchpoin.web.id", "/player");
  assert.equal(url, "https://matchpoin.web.id/auth/callback?next=%2Fplayer");

  // Percobaan open-redirect ditolak.
  assert.match(buildAuthCallbackUrl("https://x.id", "//evil.com"), /next=%2Fplayer/);
  assert.match(buildAuthCallbackUrl("https://x.id", "https://evil.com"), /next=%2Fplayer/);

  // Garis miring di akhir origin tidak menghasilkan garis miring ganda.
  assert.match(buildAuthCallbackUrl("https://x.id/", "/player"), /^https:\/\/x\.id\/auth\/callback/);
});

test("callback tetap meneruskan ke halaman verifikasi bila code tidak ada", async () => {
  // Fragment tidak sampai ke server. Alih-alih halaman error, pemain diarahkan
  // ke /auth/verify yang menukar token di browser.
  const callback = await read("src/app/auth/callback/route.ts");
  assert.match(callback, /EMAIL_VERIFICATION_PATH|auth\/verify/);
  assert.doesNotMatch(callback, /login\?error=missing_code/);

  // Halaman verifikasi ada dan menangani kedua bentuk tautan.
  const verify = await read("src/app/auth/verify/page.tsx");
  assert.match(verify, /getSession/);
  assert.match(verify, /onAuthStateChange/);
  assert.match(verify, /window\.location\.hash/);
  assert.match(verify, /Tautan Tidak Valid/);
  assert.equal(EMAIL_VERIFICATION_PATH, "/auth/verify");
});

test("pendaftaran dan login memakai tautan verifikasi yang benar", async () => {
  const register = await read("src/app/(auth)/register/page.tsx");
  const login = await read("src/app/(auth)/login/page.tsx");

  assert.match(register, /emailRedirectTo: buildAuthCallbackUrl/);
  assert.match(register, /auth\.resend/);
  assert.match(register, /Kirim Ulang Tautan Verifikasi/);
  assert.match(register, /mapResendError/);

  assert.match(login, /auth\.resend/);
  assert.match(login, /isEmailNotConfirmedError/);
  assert.match(login, /Kirim Ulang Tautan Verifikasi/);
});

test("middleware tidak memantulkan halaman verifikasi", async () => {
  const middleware = await read("src/middleware.ts");
  assert.match(middleware, /pathname\.startsWith\("\/auth"\)/);
});

test("skrip SMTP menjelaskan kegagalan mailer bawaan", async () => {
  const script = await read("scripts/supabase/setup-smtp.mjs");
  assert.match(script, /smtp_host/);
  assert.match(script, /smtp_pass/);
  assert.match(script, /mailer_autoconfirm/);
  // Password tidak boleh tertulis di berkas.
  assert.doesNotMatch(script, /re_[A-Za-z0-9]{10,}/);

  const audit = await read("scripts/supabase/check-auth-config.mjs");
  assert.match(audit, /checkSmtp/);
  assert.match(audit, /429/);
});
