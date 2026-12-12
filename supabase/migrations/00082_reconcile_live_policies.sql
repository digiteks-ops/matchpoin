-- ============================================================================
-- 00082 â€” Rekonsiliasi policy RLS yang hanya hidup di produksi (S-8 / P2-2).
-- ============================================================================
-- Audit 2026-12 menemukan 68 policy RLS yang ADA di produksi tetapi TIDAK
-- punya sumber di file migrasi repo (dibuat langsung di luar disiplin migrasi).
-- Migrasi ini membuat ulang policy-policy tersebut dengan definisi PERSIS dari
-- pg_get_expr (DDL mekanis, bukan ketikan ulang), sehingga repo menjadi sumber
-- kebenaran dan proyek baru/staging bisa mereplikasi state produksi.
--
-- Semantik tidak berubah: setiap policy di-DROP lalu di-CREATE dengan definisi
-- identik dalam satu transaksi. Policy yang sudah terlacak di repo TIDAK
-- disertakan di sini.
-- ============================================================================

-- public.admin_users.Admins can view admin users
DROP POLICY IF EXISTS "Admins can view admin users" ON public.admin_users;
CREATE POLICY "Admins can view admin users" ON public.admin_users
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (is_admin());

-- public.admin_users.Super admins can manage admin users
DROP POLICY IF EXISTS "Super admins can manage admin users" ON public.admin_users;
CREATE POLICY "Super admins can manage admin users" ON public.admin_users
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM admin_users admin_users_1
  WHERE ((admin_users_1.user_id = (select auth.uid())) AND (admin_users_1.role = 'super_admin'::admin_role) AND (admin_users_1.is_active = true)))));

-- public.audit_logs.Admins can view audit logs
DROP POLICY IF EXISTS "Admins can view audit logs" ON public.audit_logs;
CREATE POLICY "Admins can view audit logs" ON public.audit_logs
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (is_admin());

-- public.audit_logs.System can insert audit logs
DROP POLICY IF EXISTS "System can insert audit logs" ON public.audit_logs;
CREATE POLICY "System can insert audit logs" ON public.audit_logs
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (true);

-- public.cities.Admins can manage cities
DROP POLICY IF EXISTS "Admins can manage cities" ON public.cities;
CREATE POLICY "Admins can manage cities" ON public.cities
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.cities.Cities are viewable by everyone
DROP POLICY IF EXISTS "Cities are viewable by everyone" ON public.cities;
CREATE POLICY "Cities are viewable by everyone" ON public.cities
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((is_active = true));

-- public.communities.Owners can update communities
DROP POLICY IF EXISTS "Owners can update communities" ON public.communities;
CREATE POLICY "Owners can update communities" ON public.communities
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((((select auth.uid()) = owner_id) OR is_admin()))
  WITH CHECK ((((select auth.uid()) = owner_id) OR is_admin()));

-- public.communities.Public communities are viewable
DROP POLICY IF EXISTS "Public communities are viewable" ON public.communities;
CREATE POLICY "Public communities are viewable" ON public.communities
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (((is_public = true) OR is_community_member(id) OR is_admin()));

-- public.communities.Users can create communities
DROP POLICY IF EXISTS "Users can create communities" ON public.communities;
CREATE POLICY "Users can create communities" ON public.communities
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((select auth.uid()) = owner_id));

-- public.conversation_members.Members can view conversation members
DROP POLICY IF EXISTS "Members can view conversation members" ON public.conversation_members;
CREATE POLICY "Members can view conversation members" ON public.conversation_members
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((is_conversation_member(conversation_id) OR is_admin()));

-- public.conversation_members.Owners can add members
DROP POLICY IF EXISTS "Owners can add members" ON public.conversation_members;
CREATE POLICY "Owners can add members" ON public.conversation_members
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((EXISTS ( SELECT 1
   FROM conversation_members cm
  WHERE ((cm.conversation_id = conversation_members.conversation_id) AND (cm.user_id = (select auth.uid())) AND ((cm.role)::text = ANY ((ARRAY['owner'::character varying, 'admin'::character varying])::text[])) AND (cm.left_at IS NULL)))));

-- public.conversation_members.Users can leave conversations
DROP POLICY IF EXISTS "Users can leave conversations" ON public.conversation_members;
CREATE POLICY "Users can leave conversations" ON public.conversation_members
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.conversations.Members can update conversation info
DROP POLICY IF EXISTS "Members can update conversation info" ON public.conversations;
CREATE POLICY "Members can update conversation info" ON public.conversations
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((is_conversation_member(id) AND (EXISTS ( SELECT 1
   FROM conversation_members
  WHERE ((conversation_members.conversation_id = conversations.id) AND (conversation_members.user_id = (select auth.uid())) AND ((conversation_members.role)::text = ANY ((ARRAY['owner'::character varying, 'admin'::character varying])::text[])))))));

-- public.conversations.Members can view conversations
DROP POLICY IF EXISTS "Members can view conversations" ON public.conversations;
CREATE POLICY "Members can view conversations" ON public.conversations
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((is_conversation_member(id) OR is_admin()));

-- public.conversations.Users can create conversations
DROP POLICY IF EXISTS "Users can create conversations" ON public.conversations;
CREATE POLICY "Users can create conversations" ON public.conversations
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((select auth.uid()) = created_by));

-- public.court_reviews.Court reviews are viewable
DROP POLICY IF EXISTS "Court reviews are viewable" ON public.court_reviews;
CREATE POLICY "Court reviews are viewable" ON public.court_reviews
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (true);

-- public.court_reviews.Users can update own reviews
DROP POLICY IF EXISTS "Users can update own reviews" ON public.court_reviews;
CREATE POLICY "Users can update own reviews" ON public.court_reviews
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.court_reviews.Users can write own reviews
DROP POLICY IF EXISTS "Users can write own reviews" ON public.court_reviews;
CREATE POLICY "Users can write own reviews" ON public.court_reviews
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((select auth.uid()) = user_id));

-- public.device_tokens.Users can manage own device tokens
DROP POLICY IF EXISTS "Users can manage own device tokens" ON public.device_tokens;
CREATE POLICY "Users can manage own device tokens" ON public.device_tokens
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.leaderboards.Leaderboards are viewable
DROP POLICY IF EXISTS "Leaderboards are viewable" ON public.leaderboards;
CREATE POLICY "Leaderboards are viewable" ON public.leaderboards
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (true);

-- public.leaderboards.System can update leaderboards
DROP POLICY IF EXISTS "System can update leaderboards" ON public.leaderboards;
CREATE POLICY "System can update leaderboards" ON public.leaderboards
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (true);

-- public.match_invitations.Invitation parties can view
DROP POLICY IF EXISTS "Invitation parties can view" ON public.match_invitations;
CREATE POLICY "Invitation parties can view" ON public.match_invitations
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = inviter_id) OR ((select auth.uid()) = invitee_id) OR is_match_organizer(match_id) OR is_admin()));

-- public.match_invitations.Invitees can respond
DROP POLICY IF EXISTS "Invitees can respond" ON public.match_invitations;
CREATE POLICY "Invitees can respond" ON public.match_invitations
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((((select auth.uid()) = invitee_id) AND (status = 'pending'::invitation_status)))
  WITH CHECK (((select auth.uid()) = invitee_id));

-- public.match_invitations.Organizers can cancel invitations
DROP POLICY IF EXISTS "Organizers can cancel invitations" ON public.match_invitations;
CREATE POLICY "Organizers can cancel invitations" ON public.match_invitations
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (is_match_organizer(match_id))
  WITH CHECK (is_match_organizer(match_id));

-- public.match_invitations.Users can send invitations
DROP POLICY IF EXISTS "Users can send invitations" ON public.match_invitations;
CREATE POLICY "Users can send invitations" ON public.match_invitations
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((((select auth.uid()) = inviter_id) AND is_match_participant(match_id) AND (invitee_id <> (select auth.uid())) AND (NOT are_users_blocked((select auth.uid()), invitee_id)) AND (EXISTS ( SELECT 1
   FROM matches
  WHERE ((matches.id = match_invitations.match_id) AND (matches.status = 'open'::match_status))))));

-- public.match_result_confirmations.Participants can view confirmations
DROP POLICY IF EXISTS "Participants can view confirmations" ON public.match_result_confirmations;
CREATE POLICY "Participants can view confirmations" ON public.match_result_confirmations
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) OR is_match_participant(( SELECT match_results.match_id
   FROM match_results
  WHERE (match_results.id = match_result_confirmations.match_result_id))) OR is_admin()));

-- public.match_result_confirmations.Users can confirm/reject
DROP POLICY IF EXISTS "Users can confirm/reject" ON public.match_result_confirmations;
CREATE POLICY "Users can confirm/reject" ON public.match_result_confirmations
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) AND (status = 'pending'::confirmation_status)))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.match_reviews.Participants can write reviews
DROP POLICY IF EXISTS "Participants can write reviews" ON public.match_reviews;
CREATE POLICY "Participants can write reviews" ON public.match_reviews
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((((select auth.uid()) = reviewer_id) AND is_match_participant(match_id) AND (reviewer_id <> reviewee_id)));

-- public.match_reviews.Review parties can view
DROP POLICY IF EXISTS "Review parties can view" ON public.match_reviews;
CREATE POLICY "Review parties can view" ON public.match_reviews
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = reviewer_id) OR ((select auth.uid()) = reviewee_id) OR is_admin()));

-- public.membership_plans.Active plans are viewable
DROP POLICY IF EXISTS "Active plans are viewable" ON public.membership_plans;
CREATE POLICY "Active plans are viewable" ON public.membership_plans
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((is_active = true));

-- public.membership_plans.Admins can manage plans
DROP POLICY IF EXISTS "Admins can manage plans" ON public.membership_plans;
CREATE POLICY "Admins can manage plans" ON public.membership_plans
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.memberships.Admins can manage memberships
DROP POLICY IF EXISTS "Admins can manage memberships" ON public.memberships;
CREATE POLICY "Admins can manage memberships" ON public.memberships
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.memberships.System can manage memberships
DROP POLICY IF EXISTS "System can manage memberships" ON public.memberships;
CREATE POLICY "System can manage memberships" ON public.memberships
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (true);

-- public.memberships.Users can view own membership
DROP POLICY IF EXISTS "Users can view own membership" ON public.memberships;
CREATE POLICY "Users can view own membership" ON public.memberships
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) OR is_admin()));

-- public.messages.Admins can manage messages
DROP POLICY IF EXISTS "Admins can manage messages" ON public.messages;
CREATE POLICY "Admins can manage messages" ON public.messages
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.messages.Members can send messages
DROP POLICY IF EXISTS "Members can send messages" ON public.messages;
CREATE POLICY "Members can send messages" ON public.messages
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((((select auth.uid()) = sender_id) AND is_conversation_member(conversation_id)));

-- public.messages.Members can view messages
DROP POLICY IF EXISTS "Members can view messages" ON public.messages;
CREATE POLICY "Members can view messages" ON public.messages
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((is_conversation_member(conversation_id) OR is_admin()));

-- public.messages.Senders can delete own messages
DROP POLICY IF EXISTS "Senders can delete own messages" ON public.messages;
CREATE POLICY "Senders can delete own messages" ON public.messages
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (((select auth.uid()) = sender_id))
  WITH CHECK (((select auth.uid()) = sender_id));

-- public.messages.Senders can edit own messages
DROP POLICY IF EXISTS "Senders can edit own messages" ON public.messages;
CREATE POLICY "Senders can edit own messages" ON public.messages
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((((select auth.uid()) = sender_id) AND (deleted_at IS NULL)))
  WITH CHECK (((select auth.uid()) = sender_id));

-- public.notifications.System can create notifications
DROP POLICY IF EXISTS "System can create notifications" ON public.notifications;
CREATE POLICY "System can create notifications" ON public.notifications
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (true);

-- public.notifications.Users can mark own as read
DROP POLICY IF EXISTS "Users can mark own as read" ON public.notifications;
CREATE POLICY "Users can mark own as read" ON public.notifications
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.notifications.Users can view own notifications
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications" ON public.notifications
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (((select auth.uid()) = user_id));

-- public.payment_transactions.Service role manages transactions
DROP POLICY IF EXISTS "Service role manages transactions" ON public.payment_transactions;
CREATE POLICY "Service role manages transactions" ON public.payment_transactions
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (true);

-- public.payments.System can manage payments
DROP POLICY IF EXISTS "System can manage payments" ON public.payments;
CREATE POLICY "System can manage payments" ON public.payments
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (true);

-- public.payments.Users can view own payments
DROP POLICY IF EXISTS "Users can view own payments" ON public.payments;
CREATE POLICY "Users can view own payments" ON public.payments
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) OR is_admin()));

-- public.player_preferences.Admins can view preferences
DROP POLICY IF EXISTS "Admins can view preferences" ON public.player_preferences;
CREATE POLICY "Admins can view preferences" ON public.player_preferences
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (is_admin());

-- public.player_preferences.Users can manage own preferences
DROP POLICY IF EXISTS "Users can manage own preferences" ON public.player_preferences;
CREATE POLICY "Users can manage own preferences" ON public.player_preferences
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.player_profiles.Admins can manage all profiles
DROP POLICY IF EXISTS "Admins can manage all profiles" ON public.player_profiles;
CREATE POLICY "Admins can manage all profiles" ON public.player_profiles
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.player_profiles.Friends can view friends_only profiles
DROP POLICY IF EXISTS "Friends can view friends_only profiles" ON public.player_profiles;
CREATE POLICY "Friends can view friends_only profiles" ON public.player_profiles
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (((profile_visibility = 'friends_only'::profile_visibility) AND (((select auth.uid()) = user_id) OR is_admin() OR (EXISTS ( SELECT 1
   FROM (conversation_members cm1
     JOIN conversation_members cm2 ON ((cm1.conversation_id = cm2.conversation_id)))
  WHERE ((cm1.user_id = (select auth.uid())) AND (cm2.user_id = player_profiles.user_id) AND (cm1.left_at IS NULL) AND (cm2.left_at IS NULL)))))));

-- public.player_profiles.Public profiles are viewable
DROP POLICY IF EXISTS "Public profiles are viewable" ON public.player_profiles;
CREATE POLICY "Public profiles are viewable" ON public.player_profiles
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((is_profile_public = true) AND (profile_visibility = 'public'::profile_visibility)) OR ((select auth.uid()) = user_id) OR is_admin()));

-- public.player_profiles.Users can manage own profile
DROP POLICY IF EXISTS "Users can manage own profile" ON public.player_profiles;
CREATE POLICY "Users can manage own profile" ON public.player_profiles
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (((select auth.uid()) = user_id))
  WITH CHECK (((select auth.uid()) = user_id));

-- public.referral_rewards.Users can view own rewards
DROP POLICY IF EXISTS "Users can view own rewards" ON public.referral_rewards;
CREATE POLICY "Users can view own rewards" ON public.referral_rewards
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) OR is_admin()));

-- public.referrals.Referral parties can view
DROP POLICY IF EXISTS "Referral parties can view" ON public.referrals;
CREATE POLICY "Referral parties can view" ON public.referrals
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = referrer_id) OR ((select auth.uid()) = referred_id) OR is_admin()));

-- public.referrals.Users can create referrals
DROP POLICY IF EXISTS "Users can create referrals" ON public.referrals;
CREATE POLICY "Users can create referrals" ON public.referrals
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((select auth.uid()) = referrer_id));

-- public.subscriptions.System can insert subscriptions
DROP POLICY IF EXISTS "System can insert subscriptions" ON public.subscriptions;
CREATE POLICY "System can insert subscriptions" ON public.subscriptions
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (true);

-- public.subscriptions.Users can view own subscriptions
DROP POLICY IF EXISTS "Users can view own subscriptions" ON public.subscriptions;
CREATE POLICY "Users can view own subscriptions" ON public.subscriptions
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = user_id) OR is_admin()));

-- public.tennis_courts.Admins can manage courts
DROP POLICY IF EXISTS "Admins can manage courts" ON public.tennis_courts;
CREATE POLICY "Admins can manage courts" ON public.tennis_courts
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.tennis_courts.Available courts are viewable
DROP POLICY IF EXISTS "Available courts are viewable" ON public.tennis_courts;
CREATE POLICY "Available courts are viewable" ON public.tennis_courts
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING (((status = ANY (ARRAY['available'::court_status, 'occupied'::court_status])) OR ((select auth.uid()) = created_by) OR is_admin()));

-- public.tennis_courts.Court creators can update
DROP POLICY IF EXISTS "Court creators can update" ON public.tennis_courts;
CREATE POLICY "Court creators can update" ON public.tennis_courts
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((((select auth.uid()) = created_by) OR is_admin()))
  WITH CHECK ((((select auth.uid()) = created_by) OR is_admin()));

-- public.user_blocks.Users can block others
DROP POLICY IF EXISTS "Users can block others" ON public.user_blocks;
CREATE POLICY "Users can block others" ON public.user_blocks
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((select auth.uid()) = blocker_id));

-- public.user_blocks.Users can unblock
DROP POLICY IF EXISTS "Users can unblock" ON public.user_blocks;
CREATE POLICY "Users can unblock" ON public.user_blocks
  AS PERMISSIVE
  FOR DELETE
  TO PUBLIC
  USING (((select auth.uid()) = blocker_id));

-- public.user_blocks.Users can view own blocks
DROP POLICY IF EXISTS "Users can view own blocks" ON public.user_blocks;
CREATE POLICY "Users can view own blocks" ON public.user_blocks
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = blocker_id) OR ((select auth.uid()) = blocked_id)));

-- public.user_reports.Reporters can view own reports
DROP POLICY IF EXISTS "Reporters can view own reports" ON public.user_reports;
CREATE POLICY "Reporters can view own reports" ON public.user_reports
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = reporter_id) OR is_admin_or_moderator()));

-- public.user_reports.Users can create reports
DROP POLICY IF EXISTS "Users can create reports" ON public.user_reports;
CREATE POLICY "Users can create reports" ON public.user_reports
  AS PERMISSIVE
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((((select auth.uid()) = reporter_id) AND (reporter_id <> reported_id) AND (NOT are_users_blocked(reporter_id, reported_id))));

-- public.users.Admins can manage users
DROP POLICY IF EXISTS "Admins can manage users" ON public.users;
CREATE POLICY "Admins can manage users" ON public.users
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());

-- public.users.Users can update own profile
DROP POLICY IF EXISTS "Users can update own profile" ON public.users;
CREATE POLICY "Users can update own profile" ON public.users
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING (((select auth.uid()) = id))
  WITH CHECK (((select auth.uid()) = id));

-- public.users.Users can view own profile
DROP POLICY IF EXISTS "Users can view own profile" ON public.users;
CREATE POLICY "Users can view own profile" ON public.users
  AS PERMISSIVE
  FOR SELECT
  TO PUBLIC
  USING ((((select auth.uid()) = id) OR is_admin()));

-- public.conversation_members.Admins can manage members
-- (Nama policy sama dengan yang di-DROP 00068 di community_members, tetapi yang
-- hidup ada di conversation_members â€” generator name-based melewatkannya.)
DROP POLICY IF EXISTS "Admins can manage members" ON public.conversation_members;
CREATE POLICY "Admins can manage members" ON public.conversation_members
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (is_admin());
