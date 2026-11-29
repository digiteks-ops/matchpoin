export const ADMIN_WHATSAPP_NUMBER: string;
export const LEAGUE_WHATSAPP_GROUP_URL: string;

export const OUTBOX_DELAY_MIN_MS: number;
export const OUTBOX_DELAY_MAX_MS: number;
export const OUTBOX_BATCH_LIMIT: number;
export const OUTBOX_MAX_ATTEMPTS: number;
export const WA_MAX_PER_CREATOR_PER_DAY: number;
export const WA_MAX_GLOBAL_PER_HOUR: number;
export const WA_MAX_FAILURES_PER_NUMBER: number;
export const INVITE_RATING_RANGE: number;
export const MPR_MIN: number;
export const MPR_MAX: number;

/** JID GOWA (`62812...@s.whatsapp.net`); kosong bila nomor tidak sah. */
export function toWhatsappJid(input: string | null | undefined): string;
/** Nomor tersamarkan untuk UI/log, mis. `0812****345`. */
export function maskWhatsappNumber(input: string | null | undefined): string;
/** True bila teks adalah perintah berhenti (BERHENTI/STOP). */
export function isWhatsappStopCommand(text: string | null | undefined): boolean;

/** `0812-3456-7890` -> `6281234567890`; kosong bila nomor tidak sah. */
export function normalizeWhatsappNumber(input: string | null | undefined): string;
export function isValidWhatsappNumber(input: string | null | undefined): boolean;
/** Versi longgar untuk kontak resmi (nomor non-seluler), tetap berawalan 62. */
export function normalizeWhatsappContact(input: string | null | undefined): string;

/** `https://wa.me/<nomor>` dengan pesan opsional. Kosong bila nomor tidak sah. */
export function whatsappChatUrl(number: string | null | undefined, message?: string): string;
export function whatsappContactUrl(number: string | null | undefined, message?: string): string;
export function adminWhatsappUrl(message?: string): string;

export interface ChallengeMessageInput {
  hostName?: string | null;
  matchTitle?: string | null;
  matchDate?: string | null;
  startTime?: string | null;
  courtName?: string | null;
  categoryLabel?: string | null;
  appUrl?: string | null;
  matchId?: string | null;
  groupUrl?: string | null;
}
export function buildChallengeMessage(input: ChallengeMessageInput): string;

export interface JoinRequestMessageInput {
  playerName?: string | null;
  matchTitle?: string | null;
  matchDate?: string | null;
  startTime?: string | null;
  courtName?: string | null;
  appUrl?: string | null;
  matchId?: string | null;
}
export function buildJoinRequestMessage(input: JoinRequestMessageInput): string;

export interface LeagueWelcomeMessageInput {
  playerName?: string | null;
  categoryLabel?: string | null;
  groupUrl?: string | null;
}
export function buildLeagueWelcomeMessage(input: LeagueWelcomeMessageInput): string;

export interface CommunityJoinRequestMessageInput {
  playerName?: string | null;
  communityName?: string | null;
  appUrl?: string | null;
}
export function buildCommunityJoinRequestMessage(
  input: CommunityJoinRequestMessageInput
): string;

export interface CommunityJoinDecisionMessageInput {
  playerName?: string | null;
  communityName?: string | null;
  approved?: boolean;
  appUrl?: string | null;
  communityId?: string | null;
}
export function buildCommunityJoinDecisionMessage(
  input: CommunityJoinDecisionMessageInput
): string;
export interface MatchInvitationMessageInput {
  inviterName?: string | null;
  matchTitle?: string | null;
  matchDate?: string | null;
  startTime?: string | null;
  courtName?: string | null;
  appUrl?: string | null;
  invitationId?: string | null;
}
export function buildMatchInvitationMessage(input: MatchInvitationMessageInput): string;

export interface ResultSubmittedWhatsappMessageInput {
  matchTitle?: string | null;
  appUrl?: string | null;
  matchId?: string | null;
}
export function buildResultSubmittedWhatsappMessage(
  input: ResultSubmittedWhatsappMessageInput
): string;

export const MAX_INVITES_PER_SEND: number;
