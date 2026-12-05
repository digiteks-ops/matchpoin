import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const registerPage = await read("src/app/(auth)/register/page.tsx");
const oauthButtons = await read("src/components/auth/oauth-buttons.tsx");
const callbackRoute = await read("src/app/auth/callback/route.ts");
const referralCard = await read("src/components/community/referral-link-card.tsx");
const adminReferralPage = await read("src/app/admin/referral/page.tsx");
const adminLayout = await read("src/app/admin/layout.tsx");
const referralService = await read("src/lib/supabase/referral-service.ts");
const migration = await read(
  "supabase/migrations/00053_registration_whatsapp_and_referrer.sql"
);

test("registrasi mewajibkan nomor WhatsApp", () => {
  assert.match(registerPage, /Nomor WhatsApp/);
  assert.match(registerPage, /whatsapp_number: normalizedWhatsapp/);
  assert.match(registerPage, /Nomor WhatsApp wajib diisi/);
  assert.match(registerPage, /normalizeWhatsappNumber/);
});

test("tautan verifikasi email kembali ke callback aplikasi", () => {
  // Callback server yang menjalankan sinkronisasi pasca-verifikasi (baris
  // pemain, WhatsApp, referral), jadi tautan verifikasi tetap ke sana.
  assert.match(registerPage, /emailRedirectTo: buildAuthCallbackUrl\(/);
  assert.match(registerPage, /needsEmailVerification/);
  assert.match(registerPage, /Kami sudah mengirim tautan verifikasi ke email Anda/);
  // Pemain harus punya jalan keluar bila emailnya tidak sampai.
  assert.match(registerPage, /Kirim Ulang Tautan Verifikasi/);
});

test("registrasi menyimpan referral host dan meneruskannya ke OAuth", () => {
  assert.match(registerPage, /referral_code: referralCode/);
  assert.match(registerPage, /record_community_referral/);
  assert.match(oauthButtons, /referralCode/);
  assert.match(oauthButtons, /ref=\$\{encodeURIComponent\(normalizedRef\)\}/);
  assert.match(callbackRoute, /record_community_referral/);
  assert.match(callbackRoute, /metadata\.referral_code/);
  assert.match(callbackRoute, /required=phone/);
});

test("callback menyimpan WhatsApp dari metadata akun baru", () => {
  assert.match(callbackRoute, /normalizeWhatsappNumber/);
  assert.match(callbackRoute, /metadata\.whatsapp_number/);
  assert.match(callbackRoute, /update\(\{ phone: signupWhatsapp \}\)/);
});

test("tautan referral host memakai URL lengkap dan domain produksi", () => {
  assert.match(referralCard, /resolveReferralOrigin/);
  // Tautan host kini memakai halaman /r/<kode> yang langsung menggabungkan
  // pemain ke komunitas, bukan lagi formulir /register.
  assert.match(referralCard, /referralJoinUrl/);
  assert.match(referralCard, /https:\/\/wa\.me\/\?text=/);
});

test("migration menyimpan WhatsApp dan host pemilik referral", () => {
  assert.match(migration, /handle_new_user/);
  assert.match(migration, /raw_user_meta_data->>'whatsapp_number'/);
  assert.match(migration, /public\.users \(id, email, full_name, avatar_url, phone/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS referrer_id UUID/);
  assert.match(migration, /SELECT id, admin_id INTO v_community_id, v_referrer_id/);
  assert.match(migration, /referrer_id = COALESCE/);
});

test("Super Admin punya halaman data referral host", () => {
  assert.match(adminReferralPage, /requirePageRole\("super_admin"/);
  assert.match(adminReferralPage, /listAdminReferralRegistrations/);
  assert.match(adminReferralPage, /Referral Host/);
  assert.match(adminLayout, /href: "\/admin\/referral"/);
  assert.match(adminLayout, /isSuperAdmin/);
});

test("host referral tetap terbaca dari komunitas bila referrer_id belum ada", () => {
  assert.match(referralService, /row\.referrer_id \?\? community\?\.admin_id/);
  assert.match(referralService, /select\("id, full_name, email, phone"\)/);
  assert.match(referralService, /playerWhatsapp: player\?\.phone/);
});