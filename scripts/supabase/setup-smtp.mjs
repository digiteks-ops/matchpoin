/**
 * Konfigurasi SMTP Supabase untuk pengiriman email autentikasi (verifikasi
 * pendaftaran, reset kata sandi, ubah email).
 *
 * Kenapa ini perlu: tanpa SMTP kustom, Supabase memakai mailer bawaan yang
 * dibatasi ~2 email/jam untuk seluruh project. Pendaftaran pemain ke-2 langsung
 * gagal dengan `429 email rate limit exceeded` dan tautan verifikasi tidak
 * pernah sampai — pemain terjebak karena emailnya belum dikonfirmasi.
 *
 * Skrip ini menulis konfigurasi lewat Management API, jadi TIDAK perlu membuka
 * dashboard. Aman dijalankan berulang (idempoten).
 *
 * Pemakaian:
 *   node --env-file=.env.local scripts/supabase/setup-smtp.mjs
 *   node --env-file=.env.local scripts/supabase/setup-smtp.mjs --check
 *
 * Variabel yang dibaca (dari environment, jangan ditulis di berkas ini):
 *   SUPABASE_ACCESS_TOKEN   personal access token akun Supabase
 *   SMTP_HOST               default smtp.resend.com
 *   SMTP_PORT               default 465
 *   SMTP_USER               default "resend"
 *   SMTP_PASSWORD           API key Resend (wajib)
 *   SMTP_FROM               default "MATCHPOIN <noreply@matchpoin.web.id>"
 *   SMTP_ADMIN_EMAIL        default alamat di dalam SMTP_FROM
 *   SMTP_SENDER_NAME        default "MATCHPOIN"
 *   AUTH_EMAIL_RATE_LIMIT   email per jam (default 30; maksimum yang diizinkan)
 */
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF ?? "flbiltsyobllkxydyufq";
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`;

const token = (process.env.SUPABASE_ACCESS_TOKEN ?? "").trim();
const checkOnly = process.argv.includes("--check");

if (!token) {
  console.error(
    "SUPABASE_ACCESS_TOKEN kosong. Buat personal access token di\n" +
      "  https://supabase.com/dashboard/account/tokens\n" +
      "lalu jalankan: SUPABASE_ACCESS_TOKEN=sbp_xxx node --env-file=.env.local scripts/supabase/setup-smtp.mjs"
  );
  process.exit(1);
}

/** Alamat email di dalam "Nama <alamat@domain>". */
function addressOf(value) {
  const match = /<([^>]+)>/.exec(value);
  return (match ? match[1] : value).trim();
}

async function readConfig() {
  const response = await fetch(API, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Gagal membaca konfigurasi auth (HTTP ${response.status}): ${body.slice(0, 200)}`);
  }
  return response.json();
}

async function writeConfig(patch) {
  const response = await fetch(API, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(patch),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Gagal menyimpan konfigurasi (HTTP ${response.status}): ${body.slice(0, 400)}`);
  }
  return body ? JSON.parse(body) : {};
}

const current = await readConfig();
const configured = Boolean(current.smtp_host && current.smtp_user);

if (checkOnly) {
  console.log(`SMTP project ${PROJECT_REF}`);
  console.log(`  host          : ${current.smtp_host ?? "(belum diatur)"}`);
  console.log(`  port          : ${current.smtp_port ?? "-"}`);
  console.log(`  user          : ${current.smtp_user ?? "-"}`);
  console.log(`  pengirim      : ${current.smtp_sender_name ?? "-"} <${current.smtp_admin_email ?? "-"}>`);
  console.log(`  konfirmasi    : ${current.mailer_autoconfirm ? "tidak wajib" : "wajib"}`);
  console.log(`  batas email   : ${current.rate_limit_email_sent ?? "-"} per jam`);
  // SMTP kustom tidak otomatis menaikkan batas email. Selama batas masih 2/jam,
  // pendaftaran ke-3 di jam yang sama tetap gagal 429 walau SMTP sudah benar.
  const rateLimitOk = Number(current.rate_limit_email_sent ?? 0) > 2;
  console.log(
    configured && rateLimitOk
      ? "\nStatus: SMTP kustom aktif dan batas email dinaikkan — email verifikasi memakai kuota penyedia."
      : !configured
        ? "\nStatus: BELUM ada SMTP kustom. Mailer bawaan hanya ~2 email/jam; pendaftaran akan gagal 429."
        : `\nStatus: SMTP aktif TETAPI batas email masih ${current.rate_limit_email_sent}/jam. Jalankan tanpa --check untuk menaikkannya.`
  );
  process.exitCode = configured && rateLimitOk ? 0 : 1;
  process.exit();
}

const host = (process.env.SMTP_HOST ?? "smtp.resend.com").trim();
const port = Number(process.env.SMTP_PORT ?? 465);
const user = (process.env.SMTP_USER ?? "resend").trim();
const password = process.env.SMTP_PASSWORD ?? "";
const from = (process.env.SMTP_FROM ?? "MATCHPOIN <noreply@matchpoin.web.id>").trim();
const adminEmail = (process.env.SMTP_ADMIN_EMAIL ?? addressOf(from)).trim();
const senderName = (process.env.SMTP_SENDER_NAME ?? "MATCHPOIN").trim();
// Dengan SMTP kustom Supabase mengizinkan batas hingga 30 email/jam. Nilai
// bawaan 2/jam tetap berlaku bila tidak diubah, sehingga pendaftaran ramai
// gagal 429 meski kredensial SMTP sudah benar.
const emailRateLimit = Math.min(
  Math.max(Number(process.env.AUTH_EMAIL_RATE_LIMIT ?? 30) || 30, 1),
  30
);

if (!password) {
  console.error(
    "SMTP_PASSWORD kosong. Untuk Resend, isi dengan API key (re_...):\n" +
      "  1. Buat akun di https://resend.com lalu tambahkan domain matchpoin.web.id\n" +
      "  2. Salin API key ke SMTP_PASSWORD\n" +
      "  3. Jalankan ulang skrip ini"
  );
  process.exit(1);
}

// Resend memakai "resend" sebagai username dan API key sebagai password.
// Port 465 = TLS implisit; 587 = STARTTLS.
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`SMTP_PORT tidak valid: ${process.env.SMTP_PORT}`);
  process.exit(1);
}

console.log(`Mengatur SMTP untuk project ${PROJECT_REF}...`);
console.log(`  host     : ${host}:${port}`);
console.log(`  user     : ${user}`);
console.log(`  pengirim : ${senderName} <${adminEmail}>`);
console.log(`  batas    : ${emailRateLimit} email/jam`);

const updated = await writeConfig({
  smtp_host: host,
  smtp_port: String(port),
  smtp_user: user,
  smtp_pass: password,
  smtp_admin_email: adminEmail,
  smtp_sender_name: senderName,
  // Naikkan kuota pengiriman email auth. Tanpa ini Supabase tetap membatasi
  // 2 email/jam walau SMTP kustom sudah aktif.
  rate_limit_email_sent: emailRateLimit,
  // Verifikasi email tetap diwajibkan; yang diperbaiki adalah jalur
  // pengirimannya, bukan syaratnya.
  mailer_autoconfirm: false,
});

const active =
  Boolean(updated.smtp_host && updated.smtp_user) &&
  Number(updated.rate_limit_email_sent ?? 0) > 2;
console.log(
  active
    ? "\nSelesai. SMTP kustom aktif — tautan verifikasi dan reset kata sandi kini dikirim lewat penyedia."
    : "\nPeringatan: API menerima permintaan tetapi smtp_host masih kosong. Periksa kredensial."
);
process.exitCode = active ? 0 : 1;

// Catatan operasional untuk pembaca skrip ini:
// - Verifikasi domain (SPF/DKIM) tetap harus dilakukan di dashboard penyedia.
//   Tanpa itu Resend menolak mengirim dari @matchpoin.web.id.
// - Kuota Resend gratis 3.000 email/bulan, jauh di atas mailer bawaan Supabase.
