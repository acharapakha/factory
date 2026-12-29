// Black-box tests of the code-host port contract and conformance suite through its exported entries.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  OPERATION_ID,
  POC_BRANCH_NAME,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/code-host";
import { codeHostConformance } from "@acharapakha/factory-ports/code-host/conformance";
import { type FaultyConnectorName, openReferenceCodeHost, SHA1, SHA256 } from "./code-host-harness.ts";

const execFileAsync = promisify(execFile);
const FAULT_RUNNER_PATH = fileURLToPath(new URL("./code-host-fault-runner.ts", import.meta.url));

interface ConformanceRunSummary {
  readonly exitCode: number;
  readonly passedTests: readonly string[];
  readonly failedTests: readonly string[];
  readonly output: string;
}

async function runConformanceAgainstFault(fault: FaultyConnectorName): Promise<ConformanceRunSummary> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env, CODE_HOST_FAULT: fault };
  Reflect.deleteProperty(childEnv, "NODE_TEST_CONTEXT");
  let stdout = "";
  let stderr = "";
  let exitCode = 0;
  try {
    const result = await execFileAsync(process.execPath, ["--test", "--test-reporter=tap", FAULT_RUNNER_PATH], {
      env: childEnv,
    });
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (error: unknown) {
    const code = typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;
    const errStdout = typeof error === "object" && error !== null ? Reflect.get(error, "stdout") : undefined;
    const errStderr = typeof error === "object" && error !== null ? Reflect.get(error, "stderr") : undefined;
    exitCode = typeof code === "number" ? code : 1;
    stdout = typeof errStdout === "string" ? errStdout : "";
    stderr = typeof errStderr === "string" ? errStderr : "";
  }
  const passedTests = stdout
    .split("\n")
    .map((line) => /^\s*ok \d+ - (.+)$/.exec(line)?.[1]?.trim())
    .filter((name): name is string => name !== undefined && !name.startsWith("code-host conformance:"));
  const failedTests = stdout
    .split("\n")
    .map((line) => /^\s*not ok \d+ - (.+)$/.exec(line)?.[1]?.trim())
    .filter((name): name is string => name !== undefined && !name.startsWith("code-host conformance:"));
  assert.ok(
    passedTests.length + failedTests.length >= 12,
    `conformance runner did not execute all conformance cases (passed=${passedTests.length}, failed=${failedTests.length}):\n${stdout}\n${stderr}`,
  );
  return { exitCode, passedTests, failedTests, output: `${stdout}\n${stderr}` };
}

codeHostConformance("reference fake", () => openReferenceCodeHost());

describe("code-host conformance rejects faulty connectors", { concurrency: true }, () => {
  const mergeTest =
    "mergePr enforces live head, co-author refusal, green head checks, PR integrity and single-mutation replay, and probeMerge detects post-merge drift";
  const timeoutTest =
    "probe failures surface explicitly and post-dispatch write timeouts return uncertain errors that reconcile via probes";
  const pushTest =
    "pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and absence before creation";
  const secretTest = "no operation, probe or failure writes a configured secret to output or return values";
  const lifecycleTest =
    "openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs, and reject duplicate or ambiguous replays";
  const cases: readonly {
    readonly fault: FaultyConnectorName;
    readonly expectedFailedTest: string;
    readonly why: string;
  }[] = [
    {
      fault: "merge-receipt-omits-first-parent",
      expectedFailedTest: mergeTest,
      why: "a successful receipt must identify the actual first parent",
    },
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
      fault: "merge-repeats-after-timeout",
      expectedFailedTest: timeoutTest,
      why: "retrying a lost response must not execute a second merge",
    },
    {
      fault: "push-races-on-shared-lease",
      expectedFailedTest: pushTest,
      why: "only one concurrent push may consume a lease",
    },
    {
      fault: "merge-checks-cached-base",
      expectedFailedTest: mergeTest,
      why: "approval expires when the live base advances",
    },
    {
      fault: "stale-lease-leaks-secret",
      expectedFailedTest: secretTest,
      why: "a stale non-null lease rejection must redact credentials",
    },
    {
      fault: "copy-is-never-updated",
      expectedFailedTest: "mirrorRepository makes a bare copy, follows new commits and refuses a missing branch",
      why: "a run must not start from the commit of an earlier copy",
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
      fault: "open-pr-allows-identical-replay-after-merge",
      expectedFailedTest: lifecycleTest,
      why: "a connector allowing an identical openPr replay after merge to create a duplicate PR must be rejected",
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
      fault: "merge-executes-twice-same-sha",
      expectedFailedTest: mergeTest,
      why: "a connector that executes a remote merge mutation twice with the same commit SHA on replay must be rejected",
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
      fault: "merge-ignores-required-checks-list",
      expectedFailedTest: mergeTest,
      why: "a connector checking only overall green status while ignoring missing entries in requiredChecksOnHead must be rejected",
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
      const summary = await runConformanceAgainstFault(entry.fault);
      assert.notEqual(
        summary.exitCode,
        0,
        `${entry.why}; conformance unexpectedly passed all tests:\n${summary.output}`,
      );
      assert.ok(
        summary.failedTests.includes(entry.expectedFailedTest),
        `expected "${entry.expectedFailedTest}" to fail, got ${JSON.stringify(summary.failedTests)}`,
      );
    });
  }
});

describe("code-host grammars", () => {
  // Why: connectors and callers validate git object IDs before invoking git or REST APIs so both SHA-1 and SHA-256 repos work while malformed or flag-like strings fail closed.
  test("GIT_OBJECT_ID accepts 40-hex SHA-1 and 64-hex SHA-256 lowercase object IDs only", () => {
    assert.match(SHA1, GIT_OBJECT_ID);
    assert.match(SHA256, GIT_OBJECT_ID);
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
      assert.doesNotMatch(invalid, GIT_OBJECT_ID, invalid);
    }
  });

  // Why: branch names cross into git CLI refspecs and REST URLs; option flags, refs/ prefixes, traversal sequences and lock suffixes must be rejected before execution.
  test("GIT_BRANCH_NAME accepts valid short branch names and rejects unsafe ref forms", () => {
    for (const valid of ["main", "feat/port-code-host", "release/v1.2.3_rc-1", "refs-cleanup", "poc/spike-1"]) {
      assert.match(valid, GIT_BRANCH_NAME, valid);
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
      assert.doesNotMatch(invalid, GIT_BRANCH_NAME, invalid);
    }
  });

  // Why: exploratory proof-of-concept work is confined to lowercase poc/* branches and must reject traversal or lock tricks under poc/.
  test("POC_BRANCH_NAME accepts lowercase poc/* branches and rejects non-poc or malformed refs", () => {
    for (const valid of ["poc/spike", "poc/session-assembly", "poc/team/v1.0_test-2"]) {
      assert.match(valid, POC_BRANCH_NAME, valid);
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
      assert.doesNotMatch(invalid, POC_BRANCH_NAME, invalid);
    }
  });

  // Why: pre-approval and final-check digests must match the canonical sha256:<64 lowercase hex> wire format.
  test("SHA256_DIGEST accepts canonical sha256 digests and rejects non-canonical encodings", () => {
    assert.match(`sha256:${SHA256}`, SHA256_DIGEST);
    for (const invalid of ["", SHA256, `sha256:${SHA1}`, `SHA256:${SHA256}`, `sha256:${SHA256.toUpperCase()}`]) {
      assert.doesNotMatch(invalid, SHA256_DIGEST, invalid);
    }
  });

  // Why: operation IDs correlate openPr retries with probePr reconciliation and must reject empty, whitespace or over-long values.
  test("OPERATION_ID accepts compact ASCII identifiers and rejects blank or unsafe values", () => {
    for (const valid of ["op-1", "open_pr:step.1:attempt-2", "A1_b2.c3:d4"]) {
      assert.match(valid, OPERATION_ID, valid);
    }
    for (const invalid of ["", "has space", "slash/id", "line\nbreak", "a".repeat(129)]) {
      assert.doesNotMatch(invalid, OPERATION_ID, invalid);
    }
  });
});
