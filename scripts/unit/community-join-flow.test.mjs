import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("migration adds the join request status and keeps legacy members approved", async () => {
  const sql = await read("supabase/migrations/00056_community_join_requests.sql");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS status TEXT/);
  assert.match(sql, /SET status = 'approved'/);
  assert.match(sql, /ALTER COLUMN status SET DEFAULT 'approved'/);
  assert.match(sql, /CHECK \(status IN \('pending', 'approved', 'rejected'\)\)/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS description TEXT/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS decided_by UUID/);
  assert.match(sql, /idx_community_members_status/);
});

test("RLS only lets a player self-insert a pending request", async () => {
  const sql = await read("supabase/migrations/00056_community_join_requests.sql");

  assert.match(sql, /CREATE POLICY community_members_read_public/);
  assert.match(sql, /CREATE POLICY community_members_read_private/);
  assert.match(sql, /USING \(status = 'approved'\)/);
  assert.match(sql, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /AND role = 'player'\s+AND status = 'pending'/);
  assert.match(sql, /c\.admin_id = \(select auth\.uid\(\)\)/);
});

test("notification enum receives community join request and decision types", async () => {
  const sql = await read("supabase/migrations/00056_community_join_requests.sql");
  assert.match(sql, /ADD VALUE IF NOT EXISTS 'community_join_request'/);
  assert.match(sql, /ADD VALUE IF NOT EXISTS 'community_join_decision'/);

  const service = await read("src/lib/notifications/notification-service.ts");
  assert.match(service, /notifyCommunityJoinRequest/);
  assert.match(service, /notifyCommunityJoinDecision/);
  assert.match(service, /Permintaan Bergabung Komunitas/);
});

test("community service enforces the request, cancel, leave and approval flow", async () => {
  const service = await read("src/lib/supabase/community-service.ts");

  for (const fn of [
    "getCommunityMembership",
    "requestJoinCommunity",
    "cancelCommunityJoinRequest",
    "leaveCommunity",
    "listPendingJoinRequests",
    "decideCommunityJoinRequest",
    "listMyCommunities",
  ]) {
    assert.match(service, new RegExp(`export async function ${fn}`));
  }

  assert.match(service, /status: "pending"/);
  assert.match(service, /Permintaan bergabung Anda masih menunggu persetujuan/);
  assert.match(service, /Permintaan bergabung sudah diproses/);
  assert.match(service, /status: approve \? "approved" : "rejected"/);
  assert.match(service, /\.eq\("status", "approved"\)/);
  assert.match(service, /Host tidak dapat keluar dari komunitas sendiri/);
});

test("membership API requires a session and host decisions require the host role", async () => {
  const membership = await read("src/app/api/communities/[id]/membership/route.ts");
  assert.match(membership, /getCurrentUser/);
  assert.match(membership, /status: 401/);
  assert.match(membership, /requestJoinCommunity/);
  assert.match(membership, /cancelCommunityJoinRequest/);
  assert.match(membership, /leaveCommunity/);

  const members = await read("src/app/api/communities/[id]/members/route.ts");
  assert.match(members, /export async function PATCH/);
  assert.match(members, /requireApiRole\("host"\)/);
  assert.match(members, /decideCommunityJoinRequest/);
  assert.match(members, /action !== "approve" && action !== "reject"/);
});

test("community page exposes status-aware actions and host management", async () => {
  const page = await read("src/app/communities/[id]/page.tsx");
  assert.match(page, /CommunityMembershipActions/);
  assert.match(page, /getCommunityMembership/);
  assert.match(page, /membership=\{membership\}/);

  const actions = await read("src/components/community/community-membership-actions.tsx");
  assert.match(actions, /Menunggu Persetujuan/);
  assert.match(actions, /Request Join/);
  assert.match(actions, /Batalkan/);
  assert.match(actions, /Keluar/);
  assert.match(actions, /redirectTo=\/communities\//);
  assert.match(actions, /Permintaan sebelumnya ditolak/);
});

test("host dashboard lists pending requests with accept/reject and a badge", async () => {
  // Pengelolaan komunitas (termasuk permintaan bergabung) kini ada di halaman
  // komunitas dan hanya dirender untuk host komunitas tersebut.
  const page = await read("src/app/communities/[id]/page.tsx");
  assert.match(page, /listPendingJoinRequests/);
  assert.match(page, /CommunityJoinRequests/);
  assert.match(page, /menunggu/);

  const component = await read("src/components/community/community-join-requests.tsx");
  assert.match(component, /action: "approve" \| "reject"/);
  assert.match(component, /Tolak permintaan bergabung dari/);
  assert.match(component, /method: "PATCH"/);
});

test("dashboard shows the player's communities and their status", async () => {
  const page = await read("src/app/(protected)/player/page.tsx");
  assert.match(page, /listMyCommunities/);
  assert.match(page, /Komunitas Saya/);
  assert.match(page, /community\.status === "approved"/);
});

test("pending and rejected members never inflate member counts or community rankings", async () => {
  const service = await read("src/lib/supabase/community-service.ts");
  assert.match(
    service,
    /\.eq\("community_id", community\.id\)\s*\.eq\("status", "approved"\)/
  );
  assert.match(service, /\.eq\("status", "approved"\)\s*\.order\("joined_at"/);

  const leaderboard = await read("src/app/api/leaderboard/route.ts");
  assert.match(leaderboard, /\.eq\("status", "approved"\)/);
});

test("profile page renders the player's communities with their status", async () => {
  const page = await read("src/app/(protected)/profile/page.tsx");

  assert.match(page, /myCommunities/);
  assert.match(page, /Komunitas Saya/);
  assert.match(page, /myCommunities\.map/);
  assert.match(page, /COMMUNITY_STATUS\[community\.status\]/);
  assert.match(page, /<CommunityLogo/);
});

test("join request and decision also notify through the existing WhatsApp gateway", async () => {
  const service = await read("src/lib/supabase/community-service.ts");
  assert.match(service, /notifyCommunityJoinRequestViaWhatsapp/);
  assert.match(service, /notifyCommunityJoinDecisionViaWhatsapp/);

  const whatsapp = await read("src/lib/notifications/whatsapp-service.ts");
  assert.match(whatsapp, /export async function notifyCommunityJoinRequestViaWhatsapp/);
  assert.match(whatsapp, /export async function notifyCommunityJoinDecisionViaWhatsapp/);
  assert.match(whatsapp, /buildCommunityJoinRequestMessage/);
  assert.match(whatsapp, /buildCommunityJoinDecisionMessage/);

  const core = await read("src/lib/notifications/whatsapp-core.mjs");
  assert.match(core, /export function buildCommunityJoinRequestMessage/);
  assert.match(core, /export function buildCommunityJoinDecisionMessage/);
});

test("migration 00063 stores host invitations separately from player requests", async () => {
  const sql = await read(
    "supabase/migrations/00063_community_invites_require_confirmation.sql"
  );

  assert.match(sql, /ADD COLUMN IF NOT EXISTS invited_by UUID/);
  assert.match(sql, /CREATE POLICY community_members_insert/);
  assert.match(sql, /AND invited_by IS NULL/);
  assert.match(sql, /ADD VALUE IF NOT EXISTS 'community_invite'/);
  assert.match(sql, /ADD VALUE IF NOT EXISTS 'community_invite_decision'/);
});

test("host additions create pending invitations answered by the player", async () => {
  const service = await read("src/lib/supabase/community-service.ts");

  assert.match(service, /export async function addCommunityMember/);
  assert.match(service, /status: "pending",\s+invited_by: hostId/);
  assert.match(service, /export async function listPendingInvites/);
  assert.match(service, /export async function getCommunityMembershipDetail/);
  assert.match(service, /export async function respondToCommunityInvite/);
  assert.match(
    service,
    /status: "approved",\s+joined_at: now,\s+decided_at: now,\s+decided_by: userId/
  );

  const membership = await read("src/app/api/communities/[id]/membership/route.ts");
  assert.match(membership, /export async function PATCH/);
  assert.match(membership, /action !== "accept" && action !== "decline"/);
  assert.match(membership, /respondToCommunityInvite/);

  const actions = await read(
    "src/components/community/community-membership-actions.tsx"
  );
  assert.match(actions, /Undangan Bergabung/);
  assert.match(actions, /void respondInvite\(true\)/);
  assert.match(actions, /void respondInvite\(false\)/);
});