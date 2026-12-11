import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("migrasi phase 1 menambah multi-host dan pengajuan host", async () => {
  const sql = await read("supabase/migrations/00065_phase1_community_hosts.sql");

  // Enum notifikasi baru harus berada di transaksi terpisah dari pemakaiannya.
  assert.match(sql, /ALTER TYPE public\.notification_type ADD VALUE IF NOT EXISTS 'community_host_request'/);
  assert.match(sql, /ALTER TYPE public\.notification_type ADD VALUE IF NOT EXISTS 'community_host_decision'/);

  // Tabel multi-host dengan jaminan hanya satu host utama per komunitas.
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.community_hosts/);
  assert.match(
    sql,
    /CREATE UNIQUE INDEX IF NOT EXISTS uq_community_hosts_main\s+ON public\.community_hosts \(community_id\)\s+WHERE is_main/
  );

  // Backfill: admin_id lama otomatis menjadi host utama.
  assert.match(sql, /INSERT INTO public\.community_hosts \(community_id, user_id, is_main\)/);
  assert.match(sql, /FROM public\.communities c\s+WHERE c\.admin_id IS NOT NULL/);

  // Pengajuan host: gabung komunitas yang ada atau daftarkan komunitas baru.
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.community_host_requests/);
  assert.match(sql, /kind IN \('join', 'new'\)/);
  assert.match(sql, /uq_community_host_requests_pending_join/);
  assert.match(sql, /uq_community_host_requests_pending_new/);

  // Helper akses host dipakai kebijakan RLS komunitas.
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.is_community_host/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.is_community_main_host/);
});

test("RPC keputusan host memverifikasi aktor dan membuat data secara atomik", async () => {
  const sql = await read("supabase/migrations/00065_phase1_community_hosts.sql");

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.decide_community_host_request/);
  // Anti-spoof: aktor harus sama dengan sesi pemanggil.
  assert.match(
    sql,
    /IF \(select auth\.uid\(\)\) IS NOT NULL AND \(select auth\.uid\(\)\) <> p_actor_id THEN\s+RAISE EXCEPTION 'Aktor tidak sesuai dengan sesi\.'/
  );
  // Jalur "new" hanya boleh diputuskan Super Admin.
  assert.match(sql, /has_role\(p_actor_id, 'super_admin'\)/);
  // Persetujuan komunitas baru membuat komunitas + host utama + keanggotaan + role host.
  assert.match(sql, /INSERT INTO public\.communities/);
  assert.match(sql, /INSERT INTO public\.community_members/);
  assert.match(sql, /INSERT INTO public\.user_roles/);
});

test("service pengajuan host menegakkan jalur join dan new", async () => {
  const service = await read("src/lib/supabase/community-host-service.ts");

  assert.match(service, /export async function requestJoinAsHost/);
  assert.match(service, /export async function requestNewCommunity/);
  assert.match(service, /export async function cancelMyHostRequest/);
  assert.match(service, /export async function listPendingHostJoinRequests/);
  assert.match(service, /export async function listPendingCommunityApplications/);
  assert.match(service, /export async function decideHostRequest/);
  assert.match(service, /rpc\(\s*"decide_community_host_request"/);
  assert.match(service, /export async function listCommunityHosts/);
  assert.match(service, /export async function deleteCommunityAsAdmin/);
});

test("halaman Super Admin menyediakan setujui, tolak, dan hapus komunitas", async () => {
  const page = await read("src/app/admin/communities/page.tsx");
  assert.match(page, /requirePageRole\("super_admin"/);
  assert.match(page, /listPendingCommunityApplications/);
  assert.match(page, /listCommunitiesForAdmin/);

  const client = await read("src/app/admin/communities/CommunityApprovalsClient.tsx");
  assert.match(client, /method: "PATCH"/);
  assert.match(client, /method: "DELETE"/);
  assert.match(client, /Setujui/);
  assert.match(client, /Tolak/);

  const route = await read("src/app/api/admin/communities/[id]/route.ts");
  assert.match(route, /requireApiRole\("super_admin"\)/);
  assert.match(route, /deleteCommunityAsAdmin/);

  const layout = await read("src/app/admin/layout.tsx");
  assert.match(layout, /href: "\/admin\/communities"/);
});

test("pemain dapat mengajukan diri sebagai host dari dasbor", async () => {
  const page = await read("src/app/(protected)/jadi-host/page.tsx");
  assert.match(page, /requirePageUser\("\/jadi-host"\)/);
  assert.match(page, /getMyHostRequest/);
  assert.match(page, /listHostableCommunities/);

  const player = await read("src/app/(protected)/player/page.tsx");
  assert.match(player, /href="\/jadi-host"/);

  const route = await read("src/app/api/host-requests/route.ts");
  assert.match(route, /payload\.action === "join"/);
  assert.match(route, /payload\.action === "new"/);
  assert.match(route, /payload\.action === "cancel"/);
  assert.match(route, /requireApiRole\("host"\)/);
});

test("host utama menerima kotak masuk pengajuan host di halaman komunitas", async () => {
  const page = await read("src/app/communities/[id]/page.tsx");
  assert.match(page, /const isMainHost = Boolean\(user && community\.admin_id === user\.id\)/);
  assert.match(page, /listPendingHostJoinRequests/);
  assert.match(page, /<HostRequestInbox requests=\{hostRequests\} \/>/);
  assert.match(page, /<CommunityHostList hosts=\{hosts\} \/>/);
});
