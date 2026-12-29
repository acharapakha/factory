// Black-box tests of the code-host port contract and conformance suite through its exported entries.

import { describe, expect, test } from "bun:test";

import {
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  OPERATION_ID,
  POC_BRANCH_NAME,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/code-host";
import { codeHostCases, codeHostConformance } from "@acharapakha/factory-ports/code-host/conformance";
import { type FaultyConnectorName, openReferenceCodeHost, SHA1, SHA256 } from "./code-host-harness.ts";

codeHostConformance("reference fake", () => openReferenceCodeHost());

describe("code-host conformance rejects faulty connectors", () => {
  const mergeTest =
    "mergePr pins the head and rejects co-authors and exploratory work, and probeMerge proves the result";
  const timeoutTest =
    "probe failures surface explicitly and post-dispatch write timeouts return uncertain errors that reconcile via probes";
  const pushTest =
    "pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and absence before creation";
  const secretTest = "no operation, probe or failure writes a configured secret to output or return values";
  const lifecycleTest =
    "openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs, and reject ambiguous history";
  const cases: readonly {
    readonly fault: FaultyConnectorName;
    readonly expectedFailedTest: string;
    readonly why: string;
  }[] = [
    {
      fault: "merge-timeout-probe-omits-commit",
      expectedFailedTest: timeoutTest,
      why: "a lost response cannot be reconciled without the merged commit",
    },
    {
      fault: "probe-merge-trusts-merged-flag",
      expectedFailedTest: mergeTest,
      why: "a merged flag cannot substitute for missing commit or parent proof",
    },
    {
      fault: "probe-merge-ignores-first-parent",
      expectedFailedTest: mergeTest,
      why: "a different first parent conflicts even when the PR base matches",
    },
    {
      fault: "push-races-on-shared-lease",
      expectedFailedTest: pushTest,
      why: "only one concurrent push may consume a lease",
    },
    {
      fault: "stale-lease-leaks-secret",
      expectedFailedTest: secretTest,
      why: "a stale non-null lease rejection must redact credentials",
    },
    {
      fault: "merge-declares-t2",
      expectedFailedTest: "manifest declares the four effect classes with reach floors, reach facts and settle times",
      why: "merge must declare T3",
    },
    {
      fault: "merge-ignores-head-sha-when-both-green",
      expectedFailedTest: mergeTest,
      why: "a connector checking that both requested and live heads are green while ignoring SHA equality must be rejected by merge conformance",
    },
    {
      fault: "probe-pr-ignores-operation-id-with-pr-number",
      expectedFailedTest: lifecycleTest,
      why: "a connector that ignores operationId when prNumber is also supplied to probePr must be rejected",
    },
    {
      fault: "push-non-null-lease-checks-only-proposed-equals-leased",
      expectedFailedTest: pushTest,
      why: "a connector that rejects non-null push leases only when proposed and leased SHAs are equal must be rejected",
    },
    {
      fault: "update-pr-timeout-returns-precondition-failed",
      expectedFailedTest: timeoutTest,
      why: "a connector whose timed-out updatePr commits remotely but returns precondition_failed instead of an uncertain error must be rejected",
    },
    {
      fault: "probe-pr-failure-leaks-secret",
      expectedFailedTest: secretTest,
      why: "a connector leaking a secret inside a failed probePr reason must be rejected",
    },
    {
      fault: "update-pr-timeout-leaks-secret",
      expectedFailedTest: secretTest,
      why: "a connector leaking a secret inside a timed-out updatePr error must be rejected",
    },
    {
      fault: "probe-pr-ignores-head-sha",
      expectedFailedTest: lifecycleTest,
      why: "a connector that ignores expectedHeadSha in probePr when representationDigest matches must be rejected",
    },
    {
      fault: "probe-merge-ignores-head-and-base-sha",
      expectedFailedTest: mergeTest,
      why: "a connector that ignores expectedHeadSha and expectedBaseSha in probeMerge after merge must be rejected",
    },
    {
      fault: "live-facts-caches-by-target",
      expectedFailedTest:
        "liveFacts returns uncached repository facts and provenance reads keep unproven authorship unknown",
      why: "a connector that caches liveFacts responses for identical target parameters must be rejected",
    },
    {
      fault: "head-includes-base-ignores-moved-base",
      expectedFailedTest:
        "liveFacts reports known headIncludesBase across base movement and unknown when ancestry cannot be proved",
      why: "a connector that reports headIncludesBase=true after base advances past the branch point must be rejected",
    },
    {
      fault: "webhook-signature-mismatch-leaks-secret",
      expectedFailedTest: secretTest,
      why: "a connector leaking the webhook secret on a signature-mismatch failure must be rejected",
    },
  ];

  for (const entry of cases) {
    // Why: each faulty connector guards a specific conformance rule against regressions where broken implementations silently pass.
    test(`rejects ${entry.fault}`, async () => {
      const guard = codeHostCases(() => openReferenceCodeHost(entry.fault)).find(
        (c) => c.name === entry.expectedFailedTest,
      );
      if (!guard) expect.unreachable(entry.expectedFailedTest);
      await expect(guard.run(), entry.why).rejects.toThrow();
    });
  }
});

describe("code-host grammars", () => {
  // Why: connectors and callers validate git object IDs before invoking git or REST APIs so both SHA-1 and SHA-256 repos work while malformed or flag-like strings fail closed.
  test("GIT_OBJECT_ID accepts 40-hex SHA-1 and 64-hex SHA-256 lowercase object IDs only", () => {
    expect(SHA1).toMatch(GIT_OBJECT_ID);
    expect(SHA256).toMatch(GIT_OBJECT_ID);
    for (const invalid of [
      "",
      "0123456789abcdef0123456789abcdef0123456",
      "0123456789abcdef0123456789abcdef012345678",
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcde",
      "0123456789ABCDEF0123456789abcdef01234567",
      "g123456789abcdef0123456789abcdef01234567",
      "--upload-pack=evil",
      `${SHA1}\n`,
    ]) {
      expect(invalid, invalid).not.toMatch(GIT_OBJECT_ID);
    }
  });

  // Why: branch names cross into git CLI refspecs and REST URLs; option flags, refs/ prefixes, traversal sequences and lock suffixes must be rejected before execution.
  test("GIT_BRANCH_NAME accepts valid short branch names and rejects unsafe ref forms", () => {
    for (const valid of ["main", "feat/port-code-host", "release/v1.2.3_rc-1", "refs-cleanup", "poc/spike-1"]) {
      expect(valid, valid).toMatch(GIT_BRANCH_NAME);
    }
    for (const invalid of [
      "",
      "-option",
      "feat/-option",
      "--mirror",
      ".hidden",
      "feat/.hidden",
      "feat/./bar",
      "feat/trailing.",
      "/leading-slash",
      "trailing-slash/",
      "double//slash",
      "parent..escape",
      "reflog@{0}",
      "branch.lock",
      "feat/sub.lock/bar",
      "refs/heads/main",
      "space in name",
      "nul\0byte",
      "line\nbreak",
    ]) {
      expect(invalid, invalid).not.toMatch(GIT_BRANCH_NAME);
    }
  });

  // Why: exploratory proof-of-concept work is confined to lowercase poc/* branches and must reject traversal or lock tricks under poc/.
  test("POC_BRANCH_NAME accepts lowercase poc/* branches and rejects non-poc or malformed refs", () => {
    for (const valid of ["poc/spike", "poc/session-assembly", "poc/team/v1.0_test-2"]) {
      expect(valid, valid).toMatch(POC_BRANCH_NAME);
    }
    for (const invalid of [
      "main",
      "poc",
      "poc/",
      "POC/upper",
      "poc/Upper",
      "poc/-flag",
      "poc/.hidden",
      "poc/trailing.",
      "poc/sub.lock/bar",
      "poc/a..b",
      "poc/a//b",
      "poc/x.lock",
      "feat/poc/x",
    ]) {
      expect(invalid, invalid).not.toMatch(POC_BRANCH_NAME);
    }
  });

  // Why: pre-approval and final-check digests must match the canonical sha256:<64 lowercase hex> wire format.
  test("SHA256_DIGEST accepts canonical sha256 digests and rejects non-canonical encodings", () => {
    expect(`sha256:${SHA256}`).toMatch(SHA256_DIGEST);
    for (const invalid of ["", SHA256, `sha256:${SHA1}`, `SHA256:${SHA256}`, `sha256:${SHA256.toUpperCase()}`]) {
      expect(invalid, invalid).not.toMatch(SHA256_DIGEST);
    }
  });

  // Why: operation IDs correlate openPr retries with probePr reconciliation and must reject empty, whitespace or over-long values.
  test("OPERATION_ID accepts compact ASCII identifiers and rejects blank or unsafe values", () => {
    for (const valid of ["op-1", "open_pr:step.1:attempt-2", "A1_b2.c3:d4"]) {
      expect(valid, valid).toMatch(OPERATION_ID);
    }
    for (const invalid of ["", "has space", "slash/id", "line\nbreak", "a".repeat(129)]) {
      expect(invalid, invalid).not.toMatch(OPERATION_ID);
    }
  });
});
