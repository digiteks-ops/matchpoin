/**
 * Assign a main host to communities that have none, using the dummy host
 * accounts created for local/staging testing.
 *
 * Idempotent: safe to run repeatedly. For every mapping it
 *   1. sets communities.admin_id to the host account,
 *   2. upserts community_hosts (is_main = TRUE),
 *   3. upserts community_members as role host / status approved,
 *   4. grants the global "host" role when missing.
 *
 * Usage:
 *   node --env-file=.env.local scripts/supabase/assign-community-hosts.mjs --dry-run
 *   node --env-file=.env.local scripts/supabase/assign-community-hosts.mjs
 */
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

// Node 20 has no global WebSocket (used by Supabase Realtime on init).
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  process.exit(1);
}

const DRY_RUN = new Set(process.argv.slice(2)).has("--dry-run");

/** Community name -> dummy host account email. */
const HOST_MAPPING = [
  ["Competitive Tennis Makassar", "admin.komunitas2@gmail.com"],
  ["Makassar Tennis Club", "admin.komunitas3@gmail.com"],
  ["Junior Tennis Academy Makassar", "admin.komunitas4@gmail.com"],
  ["Ladies Tennis Makassar", "admin.komunitas5@gmail.com"],
];

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { enabled: false },
});

async function lookup(communityName, email) {
  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("id, name, admin_id")
    .eq("name", communityName)
    .maybeSingle();
  if (communityError) throw new Error(`${communityName}: ${communityError.message}`);
  if (!community) throw new Error(`Community not found: ${communityName}`);

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, email, full_name")
    .eq("email", email)
    .maybeSingle();
  if (userError) throw new Error(`${email}: ${userError.message}`);
  if (!user) throw new Error(`User not found: ${email}`);

  return { community, user };
}

async function assign(community, user) {
  const now = new Date().toISOString();

  const { error: adminError } = await supabase
    .from("communities")
    .update({ admin_id: user.id })
    .eq("id", community.id);
  if (adminError) throw new Error(`admin_id ${community.name}: ${adminError.message}`);

  const { error: hostError } = await supabase
    .from("community_hosts")
    .upsert(
      { community_id: community.id, user_id: user.id, is_main: true, created_at: now },
      { onConflict: "community_id,user_id" }
    );
  if (hostError) throw new Error(`community_hosts ${community.name}: ${hostError.message}`);

  const { data: member } = await supabase
    .from("community_members")
    .select("community_id, user_id")
    .eq("community_id", community.id)
    .eq("user_id", user.id)
    .maybeSingle();

  const membership = {
    role: "host",
    status: "approved",
    joined_at: now,
    decided_at: now,
  };
  const { error: memberError } = member
    ? await supabase
        .from("community_members")
        .update(membership)
        .eq("community_id", community.id)
        .eq("user_id", user.id)
    : await supabase.from("community_members").insert({
        community_id: community.id,
        user_id: user.id,
        requested_at: now,
        ...membership,
      });
  if (memberError) throw new Error(`community_members ${community.name}: ${memberError.message}`);

  const { data: role } = await supabase
    .from("roles")
    .select("id")
    .eq("code", "host")
    .maybeSingle();
  if (role?.id) {
    const { data: existing } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("user_id", user.id)
      .eq("role_id", role.id)
      .is("revoked_at", null)
      .maybeSingle();
    if (!existing) {
      const { error: roleError } = await supabase.from("user_roles").insert({
        user_id: user.id,
        role_id: role.id,
        reason: "Assigned as community host",
      });
      if (roleError) throw new Error(`user_roles ${user.email}: ${roleError.message}`);
    }
  }
}

async function main() {
  console.log(`${DRY_RUN ? "[dry-run] " : ""}Assigning community hosts...`);
  for (const [communityName, email] of HOST_MAPPING) {
    const { community, user } = await lookup(communityName, email);
    const current = community.admin_id ? `admin_id=${community.admin_id}` : "no host";
    console.log(`  ${communityName} (${current}) -> ${email} (${user.full_name ?? "-"})`);
    if (!DRY_RUN) await assign(community, user);
  }
  console.log(DRY_RUN ? "Dry run only; nothing written." : "Done.");
}

main().catch((error) => {
  console.error("Failed:", error.message);
  process.exit(1);
});
