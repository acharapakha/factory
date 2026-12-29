// Black-box tests for citation capture, verbatim quote matching, and producer authority.

import { describe, expect, it } from "bun:test";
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

describe("cite and quotes", () => {
  // Why: authority must come from the stored producer and citation kind, never from text; relayed
  // machine actors and unauthenticated or non-owner citations fail closed to agent authority.
  it("authorityOf classifies owner, trusted machine, and agent producers", () => {
    expect(authorityOf(OWNER_ACTOR, OWNER_CITATION)).toBe("owner");
    expect(authorityOf(OWNER_ACTOR)).toBe("agent");
    expect(authorityOf(OWNER_ACTOR, THIRD_PARTY_CITATION)).toBe("agent");
    expect(authorityOf(OWNER_ACTOR, { ...OWNER_CITATION, channel: "tracker" })).toBe("agent");
    expect(authorityOf(OWNER_ACTOR, { ...OWNER_CITATION, actor: DELEGATED_HUMAN_ACTOR })).toBe("agent");
    expect(authorityOf(DELEGATED_HUMAN_ACTOR, OWNER_CITATION)).toBe("agent");
    expect(authorityOf(OTHER_OWNER_ACTOR, OWNER_CITATION)).toBe("agent");
    expect(authorityOf(OTHER_INSTANCE_OWNER_ACTOR, OWNER_CITATION)).toBe("agent");

    expect(authorityOf(SERVICE_ACTOR)).toBe("trusted");
    expect(authorityOf(CONNECTOR_ACTOR)).toBe("trusted");
    expect(authorityOf(INSTANCE_ACTOR)).toBe("trusted");
    expect(authorityOf(RELAYED_SERVICE_ACTOR)).toBe("agent");
    expect(authorityOf(VIA_SERVICE_ACTOR)).toBe("agent");

    expect(authorityOf(RUN_ACTOR)).toBe("agent");
    expect(authorityOf(CLIENT_ACTOR)).toBe("agent");
  });

  // Why: quotes must match the citation verbatim with no trimming, case folding, line-ending
  // conversion, or Unicode normalization, and an empty quote proves nothing.
  it("quoteOccurs requires exact non-empty substring without normalization", () => {
    const text = "  Cafe\u0301 line 1\r\nline 2  ";
    expect(quoteOccurs(text, "Cafe\u0301 line 1\r\nline 2")).toBe(true);
    expect(quoteOccurs(text, "  Cafe\u0301")).toBe(true);
    expect(quoteOccurs(text, "Caf\u00e9 line 1")).toBe(false);
    expect(quoteOccurs(text, "line 1\nline 2")).toBe(false);
    expect(quoteOccurs(text, "cafe\u0301")).toBe(false);
    expect(quoteOccurs(text, "")).toBe(false);
    // Well-formed Unicode only: isolated or split surrogate pairs never match.
    expect(quoteOccurs("😀", "😀")).toBe(true);
    expect(quoteOccurs("😀", "\uD83D")).toBe(false);
    expect(quoteOccurs("😀", "\uDE00")).toBe(false);
    expect(quoteOccurs("😀😀", "\uDE00\uD83D")).toBe(false);
    expect(quoteOccurs("a\uD83Db", "a")).toBe(false);
  });

  // Why: cite preserves exact channel bytes (spaces, CRLF, combining marks) and produces a
  // contract-valid Citation when all owner-channel requirements hold.
  it("cite builds a verbatim owner_verbatim citation without altering text", () => {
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
    if (!result.ok) expect.unreachable();
    if (result.value.text !== raw) expect.unreachable();
    expect(validateCitation(result.value)).toBe(true);
    expect(checkRules(result.value, { projectId: PROJECT_ID })).toStrictEqual([]);
  });

  // Why: every authenticated owner channel is accepted, while an unauthenticated channel, a
  // third-party channel, or a non-human/delegated actor is refused for owner_verbatim.
  it("cite refuses owner_verbatim without an authenticated owner channel and human owner", () => {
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
      if (!okResult.ok) expect.unreachable(`expected ${channel} to succeed`);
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
    if (unauth.ok !== false) expect.unreachable();
    if (unauth.error.rule !== "channel_not_authenticated") expect.unreachable();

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
    if (tracker.ok !== false) expect.unreachable();
    if (tracker.error.rule !== "channel_not_authenticated") expect.unreachable();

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
    if (delegated.ok !== false) expect.unreachable();
    if (delegated.error.rule !== "actor_not_owner") expect.unreachable();
  });

  // Why: text with U+0000 cannot be stored verbatim in Postgres, and suspected secrets must be
  // refused before storage naming only the matching location/rule, never the secret value.
  it("cite refuses NUL bytes and suspected secrets without echoing values", () => {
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
    if (nul.ok !== false) expect.unreachable();
    if (nul.error.rule !== "contains_nul") expect.unreachable();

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
    if (secret.ok !== false) expect.unreachable();
    if (secret.error.rule !== "secret_suspected") expect.unreachable();
    expect(secret.error.parts).toStrictEqual([{ ruleId: "generic-token", location: "line 1, bytes 6-30" }]);
    expect(JSON.stringify(secret.error).includes("SUPER_SECRET_DO_NOT_ECHO")).toBe(false);
  });

  // Why: third-party and pasted citations must carry the untrusted label so downstream readers never
  // mistake them for owner instructions.
  it("cite accepts untrusted quoted_third_party and refuses clean labels on it", () => {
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
    if (!okThird.ok) expect.unreachable();
    expect(validateCitation(okThird.value)).toBe(true);
    expect(checkRules(okThird.value, { projectId: PROJECT_ID })).toStrictEqual([]);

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
    if (cleanThird.ok !== false) expect.unreachable();
    if (cleanThird.error.rule !== "third_party_not_untrusted") expect.unreachable();
  });
});
