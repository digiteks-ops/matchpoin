import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const widget = await read("src/components/chat/floating-chat-widget.tsx");
const loader = await read("src/components/chat/floating-chat-loader.tsx");
const events = await read("src/components/chat/floating-chat-events.ts");
const searchRoute = await read("src/app/api/chat/search/route.ts");
const searchService = await read("src/lib/services/chat-search-service.ts");
const chatService = await read("src/lib/services/chat-service.ts");
const messagesRoute = await read("src/app/api/chat/[conversationId]/messages/route.ts");
const layout = await read("src/app/layout.tsx");
const navbar = await read("src/components/layout/navbar.tsx");
const matchDetail = await read("src/components/matches/match-detail-client.tsx");
const globalsCss = await read("src/app/globals.css");

test("widget chat mengambang terpasang di root layout untuk semua halaman", () => {
  assert.match(layout, /import \{ FloatingChatLoader \} from "@\/components\/chat\/floating-chat-loader"/);
  assert.match(layout, /<FloatingChatLoader \/>/);

  // Dimuat setelah hidrasi supaya tidak menambah bundel awal setiap halaman.
  assert.match(loader, /dynamic\(/);
  assert.match(loader, /ssr: false/);
  assert.match(loader, /FloatingChatWidget/);

  // Tombol mengambang + panel dialog, bukan halaman /chat.
  assert.match(widget, /aria-label=\{isOpen \? "Tutup chat" : "Buka chat"\}/);
  assert.match(widget, /role="dialog"/);
  // Posisi vertikal FAB diatur kelas .fab-chat di globals.css (menghitung
  // safe-area, tab bar mobile, dan banner pasang), bukan utilitas Tailwind.
  assert.match(widget, /fab-chat fixed right-4/);
  assert.match(globalsCss, /\.fab-chat\s*\{[^}]*bottom:/);
  assert.match(globalsCss, /\.chat-panel-bottom\s*\{[^}]*bottom:/);
});

test("navbar tidak lagi menampilkan menu chat; chat hanya lewat widget mengambang", () => {
  // Menu Chat di header (desktop & drawer mobile) dihapus agar tidak duplikat
  // dengan tombol mengambang. Widget tetap satu-satunya pintu masuk chat.
  assert.doesNotMatch(navbar, /openChatWidget/);
  assert.doesNotMatch(navbar, /MessageSquare/);
  assert.doesNotMatch(navbar, /const chatHref = "\/chat"/);
  assert.match(layout, /<FloatingChatLoader \/>/);
});

test("detail pertandingan membuka percakapan di widget mengambang", () => {
  assert.match(matchDetail, /import \{ openChatWidget \} from "@\/components\/chat\/floating-chat-events"/);
  assert.match(matchDetail, /openChatWidget\(\{ conversationId \}\)/);
  assert.doesNotMatch(matchDetail, /router\.push\(`\/chat\/\$\{conversationId\}`\)/);
  // Kedua tombol lama tetap ada: grup semua peserta dan chat host.
  assert.match(matchDetail, /handleOpenChat\(\{ matchId: match\.id \}\)/);
  assert.match(matchDetail, /handleOpenChat\(\{ userId: hostId \}\)/);
});

test("event pembuka menunggu widget yang dimuat malas", () => {
  assert.match(events, /export const OPEN_CHAT_EVENT/);
  assert.match(events, /pendingOpen = detail/);
  assert.match(events, /export function consumePendingOpenChat/);
  assert.match(widget, /consumePendingOpenChat\(\)/);
  assert.match(widget, /window\.addEventListener\(OPEN_CHAT_EVENT/);
});

test("widget memuat daftar percakapan dan menandai pesan belum dibaca", () => {
  assert.match(widget, /fetch\("\/api\/chat"/);
  assert.match(widget, /hasUnread/);
  assert.match(widget, /totalUnread/);
  assert.match(widget, /LIST_POLL_MS = 45000/);
  // Polling hanya saat tab terlihat.
  assert.match(widget, /document\.visibilityState === "visible"/);
});

test("widget dapat mencari pemain atau host lalu memulai chat pribadi", () => {
  assert.match(widget, /fetch\(`\/api\/chat\/search\?\$\{params\.toString\(\)\}`/);
  assert.match(widget, /keyword\.length < 2/);
  assert.match(widget, /"Semua Pemain"/);
  assert.match(widget, /"Host saja"/);
  assert.match(widget, /role,/);
  assert.match(widget, /body: JSON\.stringify\(\{ userId: target\.userId \}\)/);
  assert.match(widget, /openThread\(result\.conversationId\)/);
  // Hasil pencarian menampilkan badge host.
  assert.match(widget, /target\.isHost/);
  assert.match(widget, />\s*Host\s*</);
});

test("widget membuka thread, mengirim pesan, dan memperbarui otomatis", () => {
  assert.match(widget, /fetch\(`\/api\/chat\/\$\{conversationId\}\/messages`/);
  assert.match(widget, /THREAD_POLL_MS = 5000/);
  assert.match(widget, /method: "POST"/);
  assert.match(widget, /body: JSON\.stringify\(\{ content \}\)/);
  assert.match(widget, /messageListRef\.current/);
  // Tamu tidak melihat tombol widget sama sekali.
  assert.match(widget, /if \(!isEnabled\) return null;/);
  assert.match(widget, /supabase\.auth\.onAuthStateChange/);
});

test("API pencarian chat hanya untuk sesi aktif dan memakai service pencarian", () => {
  assert.match(searchRoute, /export async function GET/);
  assert.match(searchRoute, /export const dynamic = "force-dynamic"/);
  assert.match(searchRoute, /await supabase\.auth\.getUser\(\)/);
  assert.match(searchRoute, /status: 401/);
  assert.match(searchRoute, /searchChatTargets\(\{/);
  assert.match(searchRoute, /excludeUserId: user\.id/);
});

test("pencarian chat memakai direktori publik dan menandai role host", () => {
  // Sumber data sama dengan direktori pemain: profil publik, bukan tabel users.
  assert.match(searchService, /queryPublicPlayerPage\(\{/);
  assert.match(searchService, /excludeUserId: options\.excludeUserId/);
  assert.match(searchService, /order: "last_active"/);
  assert.match(searchService, /signAvatarUrls/);

  // Host dibaca lewat service client karena RLS user_roles hanya untuk diri sendiri.
  assert.match(searchService, /createAdminClient\(\)/);
  assert.match(searchService, /from\("user_roles"\)/);
  assert.match(searchService, /is\("revoked_at", null\)/);
  assert.match(searchService, /codes\.includes\("host"\)/);
  assert.match(searchService, /role === "host" \? targets\.filter/);

  // Kata kunci minimal 2 huruf dan hasil dibatasi.
  assert.match(searchService, /CHAT_SEARCH_MIN_QUERY = 2/);
  assert.match(searchService, /CHAT_SEARCH_MAX_LIMIT = 30/);
});

test("judul chat pribadi memakai nama dari direktori publik", () => {
  // users/player_profiles disembunyikan RLS untuk pemain lain.
  assert.match(chatService, /from\("public_players"\)/);
  assert.match(chatService, /publicNameById\.get\(row\.id\) \|\| row\.full_name/);
  assert.match(chatService, /name: publicNameById\.get\(userId\) \|\| "Pemain"/);
});

test("unread chat dihitung dari last_read_at dan ditandai sudah dibaca saat dibuka", () => {
  assert.match(chatService, /\.select\("conversation_id, last_read_at"\)/);
  assert.match(chatService, /hasUnread: isUnread\(/);
  assert.match(chatService, /function isUnread\(/);
  assert.match(chatService, /export async function markConversationRead/);
  assert.match(chatService, /rpc\("mark_conversation_read"/);
  // Fallback bila migrasi 00010 belum diterapkan.
  assert.match(chatService, /error\.code !== "PGRST202"/);
  assert.match(chatService, /\.update\(\{ last_read_at: new Date\(\)\.toISOString\(\) \}\)/);

  // GET pesan hanya menulis read receipt bila memang ada yang belum dibaca.
  assert.match(messagesRoute, /if \(conversation\.hasUnread\)/);
  assert.match(messagesRoute, /await markConversationRead\(params\.conversationId\)/);
  assert.match(messagesRoute, /hasUnread: false/);
});