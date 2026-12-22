// Black-box tests for citation capture, verbatim quote matching, and producer authority.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRules, validateCitation } from "@acharapakha/factory-contracts";
import { authorityOf, cite, OWNER_CHANNELS, quoteOccurs } from "@acharapakha/factory-domain/ledger";
import {
  CLEAN_LABELS,
  CLIENT_ACTOR,
  CONNECTOR_ACTOR,
  DELEGATED_HUMAN_ACTOR,
  DIGEST_A,
  INSTANCE_ACTOR,
  NOW,
  OTHER_INSTANCE_OWNER_ACTOR,
  OTHER_OWNER_ACTOR,
  OWNER_ACTOR,
  OWNER_CITATION,
  PROJECT_ID,
  RELAYED_SERVICE_ACTOR,
  RUN_ACTOR,
  SERVICE_ACTOR,
  THIRD_PARTY_CITATION,
  UNTRUSTED_LABELS,
  VIA_SERVICE_ACTOR,
} from "./fixtures.ts";

// Why: authority must come from the stored producer and citation kind, never from text; relayed
// machine actors and unauthenticated or non-owner citations fail closed to agent authority.
test("authorityOf classifies owner, trusted machine, and agent producers", () => {
  assert.equal(authorityOf(OWNER_ACTOR, OWNER_CITATION), "owner");
  assert.equal(authorityOf(OWNER_ACTOR), "agent");
  assert.equal(authorityOf(OWNER_ACTOR, THIRD_PARTY_CITATION), "agent");
  assert.equal(authorityOf(OWNER_ACTOR, { ...OWNER_CITATION, channel: "tracker" }), "agent");
  assert.equal(authorityOf(OWNER_ACTOR, { ...OWNER_CITATION, actor: DELEGATED_HUMAN_ACTOR }), "agent");
  assert.equal(authorityOf(DELEGATED_HUMAN_ACTOR, OWNER_CITATION), "agent");
  assert.equal(authorityOf(OTHER_OWNER_ACTOR, OWNER_CITATION), "agent");
  assert.equal(authorityOf(OTHER_INSTANCE_OWNER_ACTOR, OWNER_CITATION), "agent");

  assert.equal(authorityOf(SERVICE_ACTOR), "trusted");
  assert.equal(authorityOf(CONNECTOR_ACTOR), "trusted");
  assert.equal(authorityOf(INSTANCE_ACTOR), "trusted");
  assert.equal(authorityOf(RELAYED_SERVICE_ACTOR), "agent");
  assert.equal(authorityOf(VIA_SERVICE_ACTOR), "agent");

  assert.equal(authorityOf(RUN_ACTOR), "agent");
  assert.equal(authorityOf(CLIENT_ACTOR), "agent");
});

// Why: quotes must match the citation verbatim with no trimming, case folding, line-ending
// conversion, or Unicode normalization, and an empty quote proves nothing.
test("quoteOccurs requires exact non-empty substring without normalization", () => {
  const text = "  Cafe\u0301 line 1\r\nline 2  ";
  assert.equal(quoteOccurs(text, "Cafe\u0301 line 1\r\nline 2"), true);
  assert.equal(quoteOccurs(text, "  Cafe\u0301"), true);
  assert.equal(quoteOccurs(text, "Caf\u00e9 line 1"), false);
  assert.equal(quoteOccurs(text, "line 1\nline 2"), false);
  assert.equal(quoteOccurs(text, "cafe\u0301"), false);
  assert.equal(quoteOccurs(text, ""), false);
  // Well-formed Unicode only: isolated or split surrogate pairs never match.
  assert.equal(quoteOccurs("😀", "😀"), true);
  assert.equal(quoteOccurs("😀", "\uD83D"), false);
  assert.equal(quoteOccurs("😀", "\uDE00"), false);
  assert.equal(quoteOccurs("😀😀", "\uDE00\uD83D"), false);
  assert.equal(quoteOccurs("a\uD83Db", "a"), false);
});

// Why: cite preserves exact channel bytes (spaces, CRLF, combining marks) and produces a
// contract-valid Citation when all owner-channel requirements hold.
test("cite builds a verbatim owner_verbatim citation without altering text", () => {
  const raw = "  Keep\r\ncafe\u0301 exact  ";
  const result = cite({
    citationId: "cit-raw-1",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "cli",
    authenticatedOwnerChannel: true,
    text: raw,
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  });
  assert.ok(result.ok);
  assert.equal(result.value.text, raw);
  assert.equal(validateCitation(result.value), true);
  assert.deepEqual(checkRules(result.value, { projectId: PROJECT_ID }), []);
});

// Why: every authenticated owner channel is accepted, while an unauthenticated channel, a
// third-party channel, or a non-human/delegated actor is refused for owner_verbatim.
test("cite refuses owner_verbatim without an authenticated owner channel and human owner", () => {
  for (const channel of OWNER_CHANNELS) {
    const okResult = cite({
      citationId: `cit-${channel}`,
      projectId: PROJECT_ID,
      kind: "owner_verbatim",
      channel,
      authenticatedOwnerChannel: true,
      text: "Approved.",
      textDigest: DIGEST_A,
      receivedAt: NOW,
      actor: OWNER_ACTOR,
      labels: CLEAN_LABELS,
      provenanceRef: "prov-1",
    });
    assert.ok(okResult.ok, `expected ${channel} to succeed`);
  }

  const unauth = cite({
    citationId: "cit-unauth",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "cli",
    authenticatedOwnerChannel: false,
    text: "Approved.",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  });
  assert.equal(unauth.ok, false);
  assert.equal(unauth.error.rule, "channel_not_authenticated");

  const tracker = cite({
    citationId: "cit-tracker",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "tracker",
    authenticatedOwnerChannel: true,
    text: "Approved.",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  });
  assert.equal(tracker.ok, false);
  assert.equal(tracker.error.rule, "channel_not_authenticated");

  const delegated = cite({
    citationId: "cit-del",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "cli",
    authenticatedOwnerChannel: true,
    text: "Approved.",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: DELEGATED_HUMAN_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  });
  assert.equal(delegated.ok, false);
  assert.equal(delegated.error.rule, "actor_not_owner");
});

// Why: text with U+0000 cannot be stored verbatim in Postgres, and suspected secrets must be
// refused before storage naming only the matching location/rule, never the secret value.
test("cite refuses NUL bytes and suspected secrets without echoing values", () => {
  const nul = cite({
    citationId: "cit-nul",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "cli",
    authenticatedOwnerChannel: true,
    text: "hello\u0000world",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  });
  assert.equal(nul.ok, false);
  assert.equal(nul.error.rule, "contains_nul");

  const secret = cite({
    citationId: "cit-sec",
    projectId: PROJECT_ID,
    kind: "owner_verbatim",
    channel: "cli",
    authenticatedOwnerChannel: true,
    text: "token=SUPER_SECRET_DO_NOT_ECHO",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
    secretFindings: [{ ruleId: "generic-token", location: "line 1, bytes 6-30" }],
  });
  assert.equal(secret.ok, false);
  assert.equal(secret.error.rule, "secret_suspected");
  assert.deepEqual(secret.error.parts, [{ ruleId: "generic-token", location: "line 1, bytes 6-30" }]);
  assert.equal(JSON.stringify(secret.error).includes("SUPER_SECRET_DO_NOT_ECHO"), false);
});

// Why: third-party and pasted citations must carry the untrusted label so downstream readers never
// mistake them for owner instructions.
test("cite accepts untrusted quoted_third_party and refuses clean labels on it", () => {
  const okThird = cite({
    citationId: "cit-3p-ok",
    projectId: PROJECT_ID,
    kind: "quoted_third_party",
    channel: "tracker",
    text: "Pasted issue text",
    textDigest: DIGEST_A,
    quotedIn: "cit-owner-1",
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: UNTRUSTED_LABELS,
    provenanceRef: "prov-third-party",
  });
  assert.ok(okThird.ok);
  assert.equal(validateCitation(okThird.value), true);
  assert.deepEqual(checkRules(okThird.value, { projectId: PROJECT_ID }), []);

  const cleanThird = cite({
    citationId: "cit-3p-clean",
    projectId: PROJECT_ID,
    kind: "quoted_third_party",
    channel: "tracker",
    text: "Pasted issue text",
    textDigest: DIGEST_A,
    receivedAt: NOW,
    actor: OWNER_ACTOR,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-third-party",
  });
  assert.equal(cleanThird.ok, false);
  assert.equal(cleanThird.error.rule, "third_party_not_untrusted");
});
