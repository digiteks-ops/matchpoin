import assert from "node:assert/strict";
import test from "node:test";

import {
  isReferralCode,
  matchSharePath,
  matchShareUrl,
  normalizeReferralCode,
  referralJoinPath,
  referralJoinUrl,
  referralSignupPath,
  referralSignupUrl,
  resolveReferralOrigin,
} from "../../src/lib/referral/referral-core.mjs";

test("normalizeReferralCode uppercases and strips unsafe characters", () => {
  assert.equal(normalizeReferralCode("  ab-12 cd  "), "AB12CD");
  assert.equal(normalizeReferralCode(null), "");
  assert.equal(normalizeReferralCode("abc1234567890123456"), "ABC1234567890123");
});

test("isReferralCode requires 4-16 characters", () => {
  assert.equal(isReferralCode("ABCD"), true);
  assert.equal(isReferralCode("A1B2C3"), true);
  assert.equal(isReferralCode("ABC"), false);
  assert.equal(isReferralCode(""), false);
});

test("referralSignupPath returns the register route", () => {
  assert.equal(referralSignupPath("ab12cd"), "/register?ref=AB12CD");
  assert.equal(referralSignupPath(""), "/register");
});

test("referralJoinPath mengarahkan pemain ke landing auto-join komunitas", () => {
  assert.equal(referralJoinPath("ab12cd"), "/r/AB12CD");
  assert.equal(referralJoinPath(""), "/communities");
  assert.equal(
    referralJoinUrl("https://matchpoin.web.id/", "ab12cd"),
    "https://matchpoin.web.id/r/AB12CD"
  );
});

test("referralSignupUrl joins the origin without duplicate slashes", () => {
  assert.equal(
    referralSignupUrl("https://matchpoin.app/", "ab12cd"),
    "https://matchpoin.app/register?ref=AB12CD"
  );
  assert.equal(referralSignupUrl("", "ab12cd"), "/register?ref=AB12CD");
});

test("matchSharePath membawa join otomatis dan referral tanpa menghilangkan tujuan laga", () => {
  assert.equal(matchSharePath("abc-123", "ab12cd"), "/matches/abc-123?join=1&ref=AB12CD");
  assert.equal(matchSharePath("abc-123", ""), "/matches/abc-123?join=1");
  assert.equal(matchSharePath("", "ab12cd"), "");
  assert.equal(
    matchShareUrl("https://matchpoin.web.id/", "abc-123", "ab12cd"),
    "https://matchpoin.web.id/matches/abc-123?join=1&ref=AB12CD"
  );
});

test("resolveReferralOrigin ignores a stale localhost APP_URL in production", () => {
  assert.equal(
    resolveReferralOrigin("http://localhost:3000", "https://matchpoin.web.id"),
    "https://matchpoin.web.id"
  );
  assert.equal(
    resolveReferralOrigin("https://matchpoin.web.id/", "https://preview.example.com"),
    "https://matchpoin.web.id"
  );
  assert.equal(
    resolveReferralOrigin("", "https://matchpoin.web.id/"),
    "https://matchpoin.web.id"
  );
  // Local development keeps using the local origin when nothing is configured.
  assert.equal(
    resolveReferralOrigin("http://localhost:3000", "http://localhost:3000"),
    "http://localhost:3000"
  );
  assert.equal(resolveReferralOrigin("", "http://localhost:3000"), "http://localhost:3000");
});

test("tautan referral dan QR selalu memakai domain publik matchpoin.web.id", () => {
  // Dev lokal: tautan/QR tidak boleh berisi localhost.
  assert.equal(
    resolveReferralOrigin("https://matchpoin.web.id", "http://localhost:3000"),
    "https://matchpoin.web.id"
  );
  assert.equal(
    referralSignupUrl(
      resolveReferralOrigin("https://matchpoin.web.id", "http://localhost:3000"),
      "ab12cd"
    ),
    "https://matchpoin.web.id/register?ref=AB12CD"
  );
});