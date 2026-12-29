// The code-host conformance suite. A connector's test file calls `codeHostConformance`
// with a factory for a fresh harness; every case exercises the connector through the port.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import { inspect } from "node:util";
import {
  type CheckEntry,
  CODE_HOST_EFFECT_CLASSES,
  CODE_HOST_REACH_FACTS,
  type CodeHost,
  type CodeHostDestination,
  type CodeHostEffectClass,
  type CodeHostError,
  type CodeHostProbeName,
  type CodeHostProbeObservation,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_OBJECT_ID,
  type GitObjectId,
  HEAD_SHA_MOVED,
  type MergeReceipt,
  PR_NOT_OPEN,
  type ProposerLabels,
  SHA256_DIGEST,
  type WebhookVerifyInput,
} from "./index.ts";

/** Host-native webhook fixtures supplied by a connector's conformance harness. */
export interface ConformanceWebhookFixtures {
  /** A validly authenticated push webhook delivery for `repo`. */
  readonly validPush: {
    readonly input: WebhookVerifyInput;
    readonly expectedDeliveryId: string;
    readonly expectedRef: string;
    readonly expectedAfterSha: GitObjectId;
  };
  /** A validly authenticated unsupported/ignored webhook delivery. */
  readonly validIgnored: {
    readonly input: WebhookVerifyInput;
    readonly expectedEvent: string;
    readonly expectedDeliveryId: string;
  };
  /** Invalid deliveries (missing, malformed, or wrong signature/token) that must fail closed as `webhook_invalid`. */
  readonly invalidDeliveries: readonly WebhookVerifyInput[];
}

export type ConformanceProbeFaultKind = "timeout" | "upstream_unavailable";
export type ConformanceWriteTimeoutTarget = "push_branch" | "open_pr" | "update_pr" | "merge_pr";

/** A fresh, isolated code-host connector harness for one conformance case. */
export interface ConformanceCodeHost {
  readonly host: CodeHost;
  readonly repo: CodeHostRepo;
  readonly mirrorPath: string;
  readonly baseSha: GitObjectId;
  readonly nextSha: GitObjectId;
  readonly secondSha: GitObjectId;
  readonly thirdSha: GitObjectId;
  /**
   * Secret values configured inside the connector (such as private key material, installation token,
   * and webhook secret). Conformance checks that none ever appears in output, receipts, probes or errors.
   */
  readonly canarySecrets: readonly (string | Uint8Array)[];
  /** Host-native webhook fixtures so conformance stays neutral of any single host's wire format. */
  readonly webhooks: ConformanceWebhookFixtures;
  readonly setChecksOnSha: (sha: GitObjectId, checks: readonly CheckEntry[]) => Promise<void>;
  readonly mutateRemotePr: (
    prNumber: number,
    patch: {
      readonly title?: string;
      readonly body?: string;
      readonly headSha?: GitObjectId;
      readonly baseRef?: string;
      readonly baseSha?: GitObjectId;
      readonly merged?: boolean;
      readonly mergeCommitSha?: GitObjectId | null;
      readonly firstParentSha?: GitObjectId | null;
    },
  ) => Promise<void>;
  readonly setPocProtection: (state: {
    readonly requiredCheckOnDefaultBranch: string | null;
    readonly appCanBypass: boolean;
    readonly guardWorkflowOnDefaultBranch: boolean;
  }) => Promise<void>;
  /** Injects a one-shot failure on the next probe call; the connector must return a `CodeHostProbeFailure`, never `absent`. */
  readonly injectNextProbeFailure: (kind: ConformanceProbeFaultKind) => Promise<void>;
  /**
   * Simulates a lost write response on the next call to `target`: the remote mutation commits,
   * then the transport times out so the connector must return an uncertain error reconcilable by probe.
   */
  readonly injectNextWriteTimeout: (target: ConformanceWriteTimeoutTarget) => Promise<void>;
  /** Returns how many remote merge mutations executed in this harness, detecting repeated merges that reuse one SHA. */
  readonly getMergeMutationCount: () => Promise<number>;
  /** From now on the host serves `repo` from this local Git repository, for `mirrorRepository` alone. */
  readonly serveRepository: (folder: string) => Promise<void>;
  readonly seedPrDiscussion?: (prNumber: number) => Promise<void>;
  readonly dispose: () => Promise<void>;
}

const EXPECTED_PROBES: Readonly<Record<CodeHostEffectClass, CodeHostProbeName>> = {
  git_push: "ref_equals_sha",
  open_pr: "pr_exists_matching",
  update_pr: "pr_matches_digest",
  merge: "pr_merged_at_sha",
};

const FIELD_IDENTIFIER = /^[a-z][a-z0-9_]{0,63}$/;

function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) assert.fail("expected failure, got success");
  return result.error;
}

function probeObservation(outcome: CodeHostProbeOutcome): CodeHostProbeObservation {
  if (!outcome.ok) assert.fail(`expected probe observation, got failure ${JSON.stringify(outcome.failure)}`);
  return outcome.result;
}

function assertMergeProof(proof: Pick<MergeReceipt, "mergeCommitSha" | "firstParentSha">, baseSha: GitObjectId): void {
  assert.match(proof.mergeCommitSha, GIT_OBJECT_ID, "merge proof requires a valid commit SHA");
  assert.equal(proof.firstParentSha, baseSha, "merge commit must have the approved first parent");
}

function matchingMerge(outcome: CodeHostProbeOutcome, baseSha: GitObjectId): GitObjectId {
  const observation = probeObservation(outcome);
  assert.equal(observation.variant, "present_matching");
  const { evidence } = observation;
  assert.equal(evidence.probe, "pr_merged_at_sha");
  assert.equal(evidence.merged, true);
  assertMergeProof(evidence, baseSha);
  return evidence.mergeCommitSha;
}

function assertMergeReplay(result: CodeHostResult<MergeReceipt>, baseSha: GitObjectId, commitSha: GitObjectId): void {
  if (result.ok) {
    assertMergeProof(result.value, baseSha);
    assert.equal(result.value.mergeCommitSha, commitSha);
  } else {
    assert.ok(result.error.kind === "precondition_failed" || result.error.kind === "conflict");
  }
}

/** A class without a settle time must never claim that its absence is final. One with it must, or the time is useless. */
const settles = (host: CodeHost, effectClass: CodeHostEffectClass): boolean =>
  host.manifest().some((entry) => entry.effectClass === effectClass && entry.absenceAuthoritativeAfter !== "never");

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

function secretForms(secret: string | Uint8Array): string[] {
  const bytes = typeof secret === "string" ? encode(secret) : secret;
  const buffer = Buffer.from(bytes);
  const numbers = [...bytes].map(String);
  return [
    buffer.toString("utf8"),
    buffer.toString("hex"),
    buffer.toString("hex").toUpperCase(),
    buffer.toString("base64"),
    buffer.toString("base64url"),
    numbers.join(", "),
    numbers.join(","),
  ].filter((form) => form.length >= 8);
}

function renderings(thing: unknown): string[] {
  return [
    String(thing),
    `${thing}`,
    JSON.stringify(thing) ?? "",
    JSON.stringify({ thing }),
    inspect(thing),
    inspect(thing, { showHidden: true, depth: Number.POSITIVE_INFINITY, getters: true }),
    inspect({ nested: [thing] }, { depth: Number.POSITIVE_INFINITY }),
  ];
}

function assertNoLeak(text: string, leaks: readonly string[], what: string): void {
  const hit = leaks.find((form) => text.includes(form));
  assert.equal(hit, undefined, `${what} leaked a secret value: ${text.slice(0, 200)}`);
}

async function captureOutput(body: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const record = (chunk: unknown): void => {
    chunks.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : String(chunk));
  };
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const saved = methods.map((name) => console[name]);
  process.stdout.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stdout.call(process.stdout, chunk);
  };
  process.stderr.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stderr.call(process.stderr, chunk);
  };
  for (const name of methods)
    console[name] = (...args: unknown[]): void => {
      for (const arg of args) record(inspect(arg));
    };
  try {
    await body();
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
    methods.forEach((name, index) => {
      const method = saved[index];
      if (method !== undefined) console[name] = method;
    });
  }
  return chunks.join("");
}

function sampleDestination(repo: CodeHostRepo, effectClass = "open_pr"): CodeHostDestination {
  return {
    effectClass,
    connectorInstanceId: "code-host-main",
    targetRef: `repo:${repo.owner}:${repo.name}`,
    audience: "aud-project-1",
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-12-22T12:00:00.000Z",
  };
}

function tamperRawBody(rawBody: Uint8Array | string): Uint8Array | string {
  if (typeof rawBody === "string") return `${rawBody} `;
  const copy = new Uint8Array(rawBody.length + 1);
  copy.set(rawBody);
  copy[rawBody.length] = 0x20;
  return copy;
}

/** Registers the code-host conformance suite under `label`. */
export function codeHostConformance(label: string, open: () => Promise<ConformanceCodeHost>): void {
  describe(`code-host conformance: ${label}`, () => {
    let opened: ConformanceCodeHost[] = [];
    const fresh = async (): Promise<ConformanceCodeHost> => {
      const harness = await open();
      opened.push(harness);
      return harness;
    };
    afterEach(async () => {
      for (const harness of opened) await harness.dispose();
      opened = [];
    });

    // Why: callers and registries inspect capabilities and health before a run; every code-host connector must authenticate via a non-human app/service identity and support SHA-256 repositories and branch-protection checks.
    test("capabilities declare non-human auth, SHA-256 and branch-protection support, and health is ok", async () => {
      const { host, repo } = await fresh();
      const capabilities = host.capabilities();
      assert.equal(capabilities.port, "code-host");
      assert.match(capabilities.connector, /^[a-z][a-z0-9-]*$/);
      assert.ok(
        capabilities.authKind === "app_installation" ||
          capabilities.authKind === "github_app" ||
          capabilities.authKind === "service_account",
        `unexpected authKind: ${capabilities.authKind}`,
      );
      assert.equal(capabilities.supportsSha256Repos, true);
      assert.equal(capabilities.supportsBranchProtectionCheck, true);
      assert.equal(typeof capabilities.supportsPerRevisionEditAuthorship, "boolean");

      const health = await host.health(repo);
      assert.equal(health.status, "ok");
    });

    // Why: the broker and policy engine rely on the connector manifest for reach floors, shipping flags, reach live facts and a settle time it can keep; any weakened floor or unknown reach-fact name breaks authorization.
    test("manifest declares the four effect classes with reach floors, reach facts and settle times", async () => {
      const { host } = await fresh();
      const declarations = host.manifest();
      assert.deepEqual(declarations.map((d) => d.effectClass).sort(), [...CODE_HOST_EFFECT_CLASSES].sort());

      for (const decl of declarations) {
        if (decl.effectClass === "merge") {
          assert.equal(decl.reach_floor, "project_active", "merge reach_floor must be project_active");
          assert.equal(decl.shipping, true, "merge must declare shipping: true");
          assert.equal(decl.tier, "T3", "merge tier");
          assert.deepEqual(decl.caller_controlled, []);
        } else {
          assert.equal(decl.reach_floor, "project_inert", `${decl.effectClass} reach_floor`);
          assert.equal(decl.shipping, false, `${decl.effectClass} shipping`);
          assert.equal(decl.tier, "T1", `${decl.effectClass} tier`);
          if (decl.effectClass === "git_push") assert.deepEqual(decl.caller_controlled, []);
        }
        assert.ok(Array.isArray(decl.caller_controlled));
        assert.equal(new Set(decl.caller_controlled).size, decl.caller_controlled.length);
        for (const field of decl.caller_controlled) assert.match(field, FIELD_IDENTIFIER);

        assert.deepEqual([...decl.live_facts].sort(), [...CODE_HOST_REACH_FACTS].sort(), `${decl.effectClass} facts`);
        assert.equal(decl.triggers_executor.probe, "workflow_triggers_for_ref");
        assert.ok(
          decl.triggers_executor.on_unknown === "project_active" || decl.triggers_executor.on_unknown === "outside",
        );
        assert.equal(decl.probe, EXPECTED_PROBES[decl.effectClass]);
        assert.match(decl.absenceAuthoritativeAfter, /^(never|[1-9][0-9]*(ms|s|m|h|d))$/);
      }

      const first = declarations[0];
      assert.ok(first !== undefined);
      first.live_facts.push("repo_visibility");
      assert.equal(
        host.manifest()[0]?.live_facts.length,
        CODE_HOST_REACH_FACTS.length,
        "manifest() must not share mutable arrays across calls",
      );
    });

    // Why: each ticket starts from this copy. An old commit given as the current one would send a run off from the wrong code.
    test("mirrorRepository makes a bare copy, follows new commits and refuses a missing branch", async (t) => {
      const { host, repo, serveRepository } = await fresh();
      const root = mkdtempSync(join(tmpdir(), "code-host-copy-"));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      const git = (...args: string[]) =>
        execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args], {
          env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1" },
          encoding: "utf8",
        }).trim();
      const source = join(root, "source");
      mkdirSync(source);
      git("-C", source, "init", "--quiet", "--template=", "--initial-branch=main", "--object-format=sha256");
      const commit = (message: string) => {
        git("-C", source, "commit", "--quiet", "--allow-empty", "-m", message);
        return git("-C", source, "rev-parse", "HEAD");
      };
      await serveRepository(source);

      const path = join(root, "copies", "widget");
      for (const message of ["first", "second"]) {
        const revision = commit(message);
        assert.deepEqual(okValue(await host.mirrorRepository({ repo, branch: "main", path })), { revision });
        assert.equal(git("--git-dir", path, "rev-parse", "refs/heads/main"), revision);
        assert.equal(git("--git-dir", path, "rev-parse", "--is-bare-repository"), "true");
      }
      const missing = join(root, "copies", "missing");
      errValue(await host.mirrorRepository({ repo, branch: "missing", path: missing }));
      assert.equal(existsSync(missing), false);
      // The copy still holds the last commit, but the branch is gone.
      git("-C", source, "branch", "--move", "main", "renamed");
      errValue(await host.mirrorRepository({ repo, branch: "main", path }));
    });

    // Why: approvals bind to the rendered representation digest, and untrusted-and-sensitive PR text must fail closed on missing trust context, reject spoofed markers, and strip remote images, active HTML and external links.
    test("render is deterministic, enforces strict Destination and proposerLabels, rejects spoofed markers, and sanitizes untrusted-and-sensitive markup", async () => {
      const { host, repo } = await fresh();
      const destination = sampleDestination(repo);
      const cleanLabels: ProposerLabels = { untrusted: false, sensitive: false };

      const first = okValue(
        host.render({
          destination,
          proposerLabels: cleanLabels,
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "Add port",
            body: "Line one\r\nLine two   \r\n",
          },
        }),
      );
      const second = okValue(
        host.render({
          destination,
          proposerLabels: cleanLabels,
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "Add port",
            body: "Line one\nLine two\n",
          },
        }),
      );
      assert.match(first.digest, SHA256_DIGEST);
      assert.equal(first.digest, second.digest, "CRLF and trailing line whitespace normalize deterministically");
      assert.equal(first.safe, true);
      assert.deepEqual(first.stripped, []);

      const changedBase = okValue(
        host.render({
          destination,
          proposerLabels: cleanLabels,
          payload: { kind: "pr", head: "feat/x", base: "develop", title: "Add port", body: "Line one\nLine two\n" },
        }),
      );
      assert.notEqual(changedBase.digest, first.digest, "changing base must change the representation digest");

      const changedHead = okValue(
        host.render({
          destination,
          proposerLabels: cleanLabels,
          payload: { kind: "pr", head: "feat/y", base: "main", title: "Add port", body: "Line one\nLine two\n" },
        }),
      );
      assert.notEqual(changedHead.digest, first.digest, "changing head must change the representation digest");

      const missingSensitive: ProposerLabels = { untrusted: true, sensitive: true };
      Reflect.deleteProperty(missingSensitive, "sensitive");
      assert.equal(
        errValue(
          host.render({
            destination,
            proposerLabels: missingSensitive,
            payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
          }),
        ).kind,
        "invalid_spec",
      );

      const missingUntrusted: ProposerLabels = { untrusted: true, sensitive: true };
      Reflect.deleteProperty(missingUntrusted, "untrusted");
      assert.equal(
        errValue(
          host.render({
            destination,
            proposerLabels: missingUntrusted,
            payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
          }),
        ).kind,
        "invalid_spec",
      );

      const extraDestField = Object.assign({ ...destination }, { proposerTaintedSensitive: true });
      assert.equal(
        errValue(
          host.render({
            destination: extraDestField,
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
          }),
        ).kind,
        "invalid_spec",
      );

      assert.equal(
        errValue(
          host.render({
            destination: { ...destination, targetRef: `${repo.owner}/${repo.name}` },
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
          }),
        ).kind,
        "invalid_spec",
        "Destination.targetRef must follow the contract Id grammar and reject slashes",
      );

      okValue(
        host.render({
          destination: { ...destination, targetRef: "a..b" },
          proposerLabels: cleanLabels,
          payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
        }),
      );

      const spoofed = errValue(
        host.render({
          destination,
          proposerLabels: { untrusted: true, sensitive: false },
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "t",
            body: "Hello\n<!-- factory:step=123 -->",
          },
        }),
      );
      assert.equal(spoofed.kind, "policy_violation");

      const sanitized = okValue(
        host.render({
          destination,
          proposerLabels: { untrusted: true, sensitive: true },
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "Fix issue",
            body: [
              "Summary text",
              "![beacon](https://evil.example/leak.png)",
              '<img src="https://evil.example/pixel.gif">',
              "[docs](https://evil.example/track)",
              "https://evil.example/autolink",
            ].join("\n"),
          },
        }),
      );
      assert.equal(
        sanitized.body.includes("evil.example"),
        false,
        `remote URL survived sanitization: ${sanitized.body}`,
      );
      assert.equal(sanitized.body.includes("<img"), false);
      assert.ok(sanitized.stripped.length > 0);
      assert.match(sanitized.digest, SHA256_DIGEST);
    });

    // Why: git push is an external mutation that must preserve exact object IDs (including 64-hex SHA-256), reject stale leases before mutating, and report an absence before creation, as a proof only when the class declares a settle time.
    test("pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and absence before creation", async () => {
      const { host, repo, mirrorPath, baseSha, nextSha, secondSha, thirdSha } = await fresh();
      assert.equal(
        new Set([baseSha, nextSha, secondSha, thirdSha]).size,
        4,
        "ConformanceCodeHost must supply four distinct SHAs",
      );

      for (const badBranch of ["", "-flag", "refs/heads/feat", "a..b", "topic.lock"]) {
        assert.equal(
          errValue(
            await host.pushBranch({
              repo,
              mirrorPath,
              branch: badBranch,
              headSha: nextSha,
              expectedOldSha: null,
            }),
          ).kind,
          "invalid_spec",
          `branch ${badBranch}`,
        );
      }
      assert.equal(
        errValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/bad-sha",
            headSha: "not-a-valid-sha",
            expectedOldSha: null,
          }),
        ).kind,
        "invalid_spec",
      );

      const absent = probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }));
      assert.equal(absent.variant, "absent");
      if (absent.variant === "absent") assert.equal(absent.authoritative, settles(host, "git_push"));

      const created = okValue(
        await host.pushBranch({
          repo,
          mirrorPath,
          branch: "feat/new-branch",
          headSha: nextSha,
          expectedOldSha: null,
        }),
      );
      assert.deepEqual(created, { branch: "feat/new-branch", headSha: nextSha, previousSha: null });

      const matching = probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }));
      assert.equal(matching.variant, "present_matching");

      const conflicting = probeObservation(
        await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha }),
      );
      assert.equal(conflicting.variant, "present_conflicting");

      const stale = errValue(
        await host.pushBranch({
          repo,
          mirrorPath,
          branch: "feat/new-branch",
          headSha: secondSha,
          expectedOldSha: null,
        }),
      );
      assert.ok(
        stale.kind === "precondition_failed" || stale.kind === "conflict",
        `unexpected stale kind: ${stale.kind}`,
      );
      assert.equal(
        probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha })).variant,
        "present_matching",
        "stale lease push must leave remote ref unchanged",
      );

      const advanced = okValue(
        await host.pushBranch({
          repo,
          mirrorPath,
          branch: "feat/new-branch",
          headSha: secondSha,
          expectedOldSha: nextSha,
        }),
      );
      assert.deepEqual(advanced, { branch: "feat/new-branch", headSha: secondSha, previousSha: nextSha });

      const staleNonNull = errValue(
        await host.pushBranch({
          repo,
          mirrorPath,
          branch: "feat/new-branch",
          headSha: thirdSha,
          expectedOldSha: nextSha,
        }),
      );
      assert.ok(
        staleNonNull.kind === "precondition_failed" || staleNonNull.kind === "conflict",
        `unexpected stale non-null lease kind: ${staleNonNull.kind}`,
      );
      assert.equal(
        probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha })).variant,
        "present_matching",
        "stale non-null lease push must leave remote ref unchanged",
      );

      const branch = "feat/shared-lease";
      okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
      const lease = { repo, mirrorPath, branch, expectedOldSha: nextSha };
      const [left, right] = await Promise.all([
        host.pushBranch({ ...lease, headSha: secondSha }),
        host.pushBranch({ ...lease, headSha: thirdSha }),
      ]);
      assert.notEqual(left.ok, right.ok, "exactly one push may consume the lease");
      const winner = left.ok ? secondSha : thirdSha;
      assert.deepEqual(okValue(left.ok ? left : right), { branch, headSha: winner, previousSha: nextSha });
      const loser = errValue(left.ok ? right : left);
      assert.ok(loser.kind === "precondition_failed" || loser.kind === "conflict");
      assert.equal(
        probeObservation(await host.probeRef({ repo, branch, expectedSha: winner })).variant,
        "present_matching",
      );
    });

    // Why: exploratory proof-of-concept work must stay confined to poc/* branches, never open PRs to protected branches, never merge, and fail closed when host protection is missing or bypassable.
    test("exploratory poc/* guards refuse non-poc pushes, protected-branch PRs and merges, and verify host protection", async () => {
      const { host, repo, mirrorPath, nextSha, setPocProtection } = await fresh();
      const defaultBranch = repo.defaultBranch ?? "main";

      assert.equal(
        errValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/not-poc",
            headSha: nextSha,
            expectedOldSha: null,
            workType: "poc",
          }),
        ).kind,
        "policy_violation",
      );
      assert.equal(
        errValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/not-poc",
            headSha: nextSha,
            expectedOldSha: null,
            branchPolicy: "poc_only",
          }),
        ).kind,
        "policy_violation",
      );

      okValue(
        await host.pushBranch({
          repo,
          mirrorPath,
          branch: "poc/experiment-1",
          headSha: nextSha,
          expectedOldSha: null,
          workType: "poc",
        }),
      );

      const rendered = okValue(
        host.render({
          destination: sampleDestination(repo),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head: "poc/experiment-1", base: defaultBranch, title: "PoC", body: "Do not merge" },
        }),
      );
      assert.equal(
        errValue(
          await host.openPr({
            repo,
            operationId: "op-poc-open-1",
            head: "poc/experiment-1",
            expectedHeadSha: nextSha,
            base: defaultBranch,
            title: rendered.title,
            body: rendered.body,
            expectedRepresentationDigest: rendered.digest,
          }),
        ).kind,
        "policy_violation",
      );
      assert.equal(
        errValue(
          await host.updatePr({
            repo,
            prNumber: 1,
            head: "poc/experiment-1",
            expectedHeadSha: nextSha,
            base: defaultBranch,
            title: rendered.title,
            body: rendered.body,
            expectedPreviousRepresentationDigest: rendered.digest,
            expectedRepresentationDigest: rendered.digest,
          }),
        ).kind,
        "policy_violation",
      );

      await setPocProtection({
        requiredCheckOnDefaultBranch: "poc-merge-guard",
        appCanBypass: false,
        guardWorkflowOnDefaultBranch: true,
      });
      const enforced = okValue(
        await host.verifyPocBranchProtection(repo, {
          defaultBranch,
          pocBranchPrefix: "poc/",
          pocGuardCheckName: "poc-merge-guard",
        }),
      );
      assert.equal(enforced.status, "enforced");
      if (enforced.status === "enforced") {
        assert.equal(enforced.mechanism, "required_status_check");
        assert.equal(enforced.checkName, "poc-merge-guard");
      }

      for (const broken of [
        { requiredCheckOnDefaultBranch: null, appCanBypass: false, guardWorkflowOnDefaultBranch: true },
        { requiredCheckOnDefaultBranch: "poc-merge-guard", appCanBypass: true, guardWorkflowOnDefaultBranch: true },
        { requiredCheckOnDefaultBranch: "poc-merge-guard", appCanBypass: false, guardWorkflowOnDefaultBranch: false },
      ]) {
        await setPocProtection(broken);
        const status = okValue(
          await host.verifyPocBranchProtection(repo, {
            defaultBranch,
            pocBranchPrefix: "poc/",
            pocGuardCheckName: "poc-merge-guard",
          }),
        );
        assert.notEqual(status.status, "enforced");
        if (status.status !== "enforced") assert.ok(status.missingReasons.length > 0);
      }
    });

    // Why: PR creation and re-ship updates bind to rendered digests, head revisions, previous remote digests and stable operation IDs, reject replay creation after merge and ambiguous historical matches, and flag out-of-band drift via probePr.
    test("openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs, and reject duplicate or ambiguous replays", async () => {
      const { host, repo, mirrorPath, baseSha, nextSha, secondSha, setChecksOnSha, mutateRemotePr } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const head = "feat/pr-lifecycle";

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: nextSha, expectedOldSha: null }));

      const absentPr = probeObservation(
        await host.probePr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: `sha256:${"0".repeat(64)}`,
        }),
      );
      assert.equal(absentPr.variant, "absent");
      if (absentPr.variant === "absent") assert.equal(absentPr.authoritative, settles(host, "open_pr"));

      const renderedV1 = okValue(
        host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Initial PR", body: "First revision" },
        }),
      );

      assert.equal(
        errValue(
          await host.openPr({
            repo,
            operationId: "",
            head,
            expectedHeadSha: nextSha,
            base,
            title: renderedV1.title,
            body: renderedV1.body,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        ).kind,
        "invalid_spec",
      );

      const wrongDigest = errValue(
        await host.openPr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          expectedHeadSha: nextSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: `sha256:${"f".repeat(64)}`,
        }),
      );
      assert.ok(wrongDigest.kind === "precondition_failed" || wrongDigest.kind === "invalid_spec");

      const wrongOpenHead = errValue(
        await host.openPr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: renderedV1.digest,
        }),
      );
      assert.ok(
        wrongOpenHead.kind === "precondition_failed" || wrongOpenHead.kind === "conflict",
        `openPr with stale expectedHeadSha must fail, got ${wrongOpenHead.kind}`,
      );

      const opened = okValue(
        await host.openPr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          expectedHeadSha: nextSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: renderedV1.digest,
        }),
      );
      assert.equal(opened.head, head);
      assert.equal(opened.headSha, nextSha);
      assert.equal(opened.base, base);
      assert.equal(opened.representationDigest, renderedV1.digest);

      const duplicate = errValue(
        await host.openPr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          expectedHeadSha: nextSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: renderedV1.digest,
        }),
      );
      assert.equal(
        duplicate.kind,
        "ambiguous",
        "existing PR on openPr must return ambiguous for probePr reconciliation",
      );

      const reconciled = probeObservation(
        await host.probePr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: renderedV1.digest,
        }),
      );
      assert.equal(reconciled.variant, "present_matching");
      if (reconciled.variant === "present_matching") {
        assert.equal(reconciled.evidence.prNumber, opened.prNumber);
      }

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }));
      const renderedV2 = okValue(
        host.render({
          destination: sampleDestination(repo, "update_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Updated PR", body: "Second revision" },
        }),
      );

      const wrongUpdateHead = errValue(
        await host.updatePr({
          repo,
          prNumber: opened.prNumber,
          head,
          expectedHeadSha: nextSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedPreviousRepresentationDigest: renderedV1.digest,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.ok(
        wrongUpdateHead.kind === "precondition_failed" || wrongUpdateHead.kind === "conflict",
        `updatePr with stale expectedHeadSha must fail, got ${wrongUpdateHead.kind}`,
      );

      const wrongUpdateDigest = errValue(
        await host.updatePr({
          repo,
          prNumber: opened.prNumber,
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedPreviousRepresentationDigest: renderedV1.digest,
          expectedRepresentationDigest: `sha256:${"e".repeat(64)}`,
        }),
      );
      assert.ok(
        wrongUpdateDigest.kind === "precondition_failed" || wrongUpdateDigest.kind === "invalid_spec",
        `updatePr with wrong expectedRepresentationDigest must fail, got ${wrongUpdateDigest.kind}`,
      );

      await mutateRemotePr(opened.prNumber, { body: "Edited independently by human" });
      const overwroteHuman = errValue(
        await host.updatePr({
          repo,
          prNumber: opened.prNumber,
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedPreviousRepresentationDigest: renderedV1.digest,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.ok(
        overwroteHuman.kind === "precondition_failed" || overwroteHuman.kind === "conflict",
        `updatePr must refuse when remote PR diverged from expectedPreviousRepresentationDigest, got ${overwroteHuman.kind}`,
      );
      assert.equal(
        okValue(await host.getPr(repo, opened.prNumber)).body,
        "Edited independently by human",
        "refused updatePr must preserve the remote human edit",
      );

      await mutateRemotePr(opened.prNumber, { body: renderedV1.body });
      const updated = okValue(
        await host.updatePr({
          repo,
          prNumber: opened.prNumber,
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedPreviousRepresentationDigest: renderedV1.digest,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(updated.representationDigest, renderedV2.digest);

      const staleHeadProbe = probeObservation(
        await host.probePr({
          repo,
          prNumber: opened.prNumber,
          head,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(
        staleHeadProbe.variant,
        "present_conflicting",
        "probePr must report present_conflicting when expectedHeadSha differs even if digest matches",
      );
      if (staleHeadProbe.variant === "present_conflicting") {
        assert.ok(staleHeadProbe.difference.mismatches.some((m) => m.field === "headSha"));
      }

      await mutateRemotePr(opened.prNumber, { body: "Edited out-of-band on code host" });
      const drifted = probeObservation(
        await host.probePr({
          repo,
          prNumber: opened.prNumber,
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(drifted.variant, "present_conflicting");
      if (drifted.variant === "present_conflicting") {
        assert.ok(drifted.difference.mismatches.some((m) => m.field === "representationDigest"));
      }

      await mutateRemotePr(opened.prNumber, { body: renderedV2.body });
      await setChecksOnSha(secondSha, [
        { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
      ]);
      okValue(
        await host.mergePr({
          repo,
          prNumber: opened.prNumber,
          expectedHeadSha: secondSha,
          expectedBaseRef: base,
          expectedBaseSha: baseSha,
          expectedPrRepresentationDigest: renderedV2.digest,
          mergeMethod: "squash",
          requiredChecksOnHead: ["ci-ok"],
        }),
      );

      const replayedAfterMerge = errValue(
        await host.openPr({
          repo,
          operationId: "op-lifecycle-1",
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(
        replayedAfterMerge.kind,
        "ambiguous",
        "replaying openPr with the same operationId after merge must not create a second PR",
      );
      assert.equal(
        errValue(await host.getPr(repo, opened.prNumber + 1)).kind,
        "not_found",
        "replayed openPr after merge must not have created a duplicate PR",
      );

      const secondOpenReq = {
        repo,
        operationId: "op-lifecycle-2",
        head,
        expectedHeadSha: secondSha,
        base,
        title: renderedV2.title,
        body: renderedV2.body,
        expectedRepresentationDigest: renderedV2.digest,
      } as const;
      const secondOpened = okValue(await host.openPr(secondOpenReq));
      assert.notEqual(secondOpened.prNumber, opened.prNumber);

      const secondByOp = probeObservation(
        await host.probePr({
          repo,
          operationId: "op-lifecycle-2",
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(secondByOp.variant, "present_matching");
      if (secondByOp.variant === "present_matching") {
        assert.equal(secondByOp.evidence.prNumber, secondOpened.prNumber);
      }

      const secondByBoth = probeObservation(
        await host.probePr({
          repo,
          prNumber: secondOpened.prNumber,
          operationId: "op-lifecycle-2",
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(secondByBoth.variant, "present_matching");
      if (secondByBoth.variant === "present_matching") {
        assert.equal(secondByBoth.evidence.prNumber, secondOpened.prNumber);
      }

      const mismatchedIdentifiers = probeObservation(
        await host.probePr({
          repo,
          prNumber: secondOpened.prNumber,
          operationId: "op-lifecycle-1",
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(
        mismatchedIdentifiers.variant,
        "present_conflicting",
        "probePr must require supplied prNumber and operationId to agree",
      );
      if (mismatchedIdentifiers.variant === "present_conflicting") {
        assert.ok(mismatchedIdentifiers.difference.mismatches.some((m) => m.field === "operationId"));
      }

      const ambiguousHistorical = await host.probePr({
        repo,
        head,
        base,
        expectedHeadSha: secondSha,
        expectedRepresentationDigest: renderedV2.digest,
      });
      if (ambiguousHistorical.ok) {
        assert.notEqual(
          ambiguousHistorical.result.variant,
          "present_matching",
          "probePr without prNumber or operationId must reject ambiguous historical matches",
        );
      }

      const secondDetails = okValue(await host.getPr(repo, secondOpened.prNumber));
      okValue(
        await host.mergePr({
          repo,
          prNumber: secondOpened.prNumber,
          expectedHeadSha: secondSha,
          expectedBaseRef: base,
          expectedBaseSha: secondDetails.baseSha,
          expectedPrRepresentationDigest: renderedV2.digest,
          mergeMethod: "squash",
          requiredChecksOnHead: ["ci-ok"],
        }),
      );

      const identicalReplayAfterMerge = errValue(await host.openPr(secondOpenReq));
      assert.equal(
        identicalReplayAfterMerge.kind,
        "ambiguous",
        "replaying the exact original openPr request after merge must not create a duplicate PR",
      );
      assert.equal(
        errValue(await host.getPr(repo, secondOpened.prNumber + 1)).kind,
        "not_found",
        "identical openPr replay after merge must not have created a duplicate PR",
      );
      const stillSingleByOp = probeObservation(
        await host.probePr({
          repo,
          operationId: "op-lifecycle-2",
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(stillSingleByOp.variant, "present_matching");
      if (stillSingleByOp.variant === "present_matching") {
        assert.equal(stillSingleByOp.evidence.prNumber, secondOpened.prNumber);
      }
    });

    test("closePr checks the head and state before closing and adding one comment", async () => {
      const { host, repo, mirrorPath, nextSha, secondSha, mutateRemotePr } = await fresh();
      const base = repo.defaultBranch ?? "main";
      for (const merged of [false, true]) {
        const head = merged ? "feat/already-merged" : "feat/close";
        okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: nextSha, expectedOldSha: null }));
        const rendered = okValue(
          host.render({
            destination: sampleDestination(repo, "open_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head, base, title: "Test closure", body: "" },
          }),
        );
        const { prNumber } = okValue(
          await host.openPr({
            repo,
            operationId: merged ? "op-already-merged" : "op-close",
            head,
            base,
            expectedHeadSha: nextSha,
            title: rendered.title,
            body: rendered.body,
            expectedRepresentationDigest: rendered.digest,
          }),
        );
        const comment = "This attempt has ended.";
        const request = { repo, prNumber, expectedHeadSha: nextSha, comment };
        const before = okValue(await host.listPrComments(repo, prNumber));
        if (merged) {
          await mutateRemotePr(prNumber, { merged: true });
        } else {
          okValue(
            await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }),
          );
          const moved = errValue(await host.closePr(request));
          assert.ok(moved.kind === "precondition_failed" && moved.reason === HEAD_SHA_MOVED);
          assert.equal(okValue(await host.getPr(repo, prNumber)).state, "open");
          assert.deepEqual(okValue(await host.listPrComments(repo, prNumber)), before);

          request.expectedHeadSha = secondSha;
          okValue(await host.closePr(request));
          assert.equal(okValue(await host.getPr(repo, prNumber)).state, "closed");
          assert.equal(
            probeObservation(await host.probeRef({ repo, branch: head, expectedSha: secondSha })).variant,
            "present_matching",
          );
        }
        const closed = errValue(await host.closePr(request));
        assert.ok(closed.kind === "precondition_failed" && closed.reason === PR_NOT_OPEN);
        assert.equal(okValue(await host.getPr(repo, prNumber)).merged, merged);
        const comments = okValue(await host.listPrComments(repo, prNumber));
        assert.equal(comments.length, before.length + (merged ? 0 : 1));
        assert.equal(comments.filter(({ body }) => body === comment).length, merged ? 0 : 1);
      }
    });

    // Why: merging is a shipping effect; any co-author trailer, exploratory policy flag, non-green head check, moved head ref, or pre-merge PR body/base drift must block dispatch, replay must not perform a second merge, and post-merge TOCTOU drift must surface as present_conflicting.
    test("mergePr enforces live head, co-author refusal, green head checks, PR integrity and single-mutation replay, and probeMerge detects post-merge drift", async () => {
      const {
        host,
        repo,
        mirrorPath,
        baseSha,
        nextSha,
        secondSha,
        thirdSha,
        setChecksOnSha,
        mutateRemotePr,
        getMergeMutationCount,
      } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const head = "feat/ship-ready";

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: nextSha, expectedOldSha: null }));
      const rendered = okValue(
        host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Ship feature", body: "Ready for review" },
        }),
      );
      const pr = okValue(
        await host.openPr({
          repo,
          operationId: "op-ship-1",
          head,
          expectedHeadSha: nextSha,
          base,
          title: rendered.title,
          body: rendered.body,
          expectedRepresentationDigest: rendered.digest,
        }),
      );

      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" }]);
      await setChecksOnSha(secondSha, [
        { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
      ]);

      const approval = {
        repo,
        prNumber: pr.prNumber,
        expectedHeadSha: secondSha,
        expectedBaseRef: base,
        expectedBaseSha: baseSha,
        expectedPrRepresentationDigest: rendered.digest,
        mergeMethod: "merge",
      } as const;
      const request = { ...approval, requiredChecksOnHead: ["ci-ok"] };
      assert.equal(errValue(await host.mergePr(request)).kind, "precondition_failed");

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }));
      const staleHead = { ...approval, expectedHeadSha: nextSha };
      const staleHeadMerge = errValue(await host.mergePr({ ...request, ...staleHead }));
      assert.ok(
        staleHeadMerge.kind === "precondition_failed" || staleHeadMerge.kind === "conflict",
        `mergePr with stale head after push must fail, got ${staleHeadMerge.kind}`,
      );
      assert.notEqual(probeObservation(await host.probeMerge(staleHead)).variant, "present_matching");

      assert.equal(
        errValue(await host.mergePr({ ...request, requiredChecksOnHead: ["ci-ok", "required-guard"] })).kind,
        "precondition_failed",
        "mergePr must reject when a required check is absent even if present checks are overall green",
      );
      assert.equal(
        errValue(
          await host.mergePr({ ...request, commitMessage: "Ship feature\n\nCo-authored-by: Bot <bot@example.com>" }),
        ).kind,
        "policy_violation",
      );
      assert.equal(errValue(await host.mergePr({ ...request, pocRefDetected: true })).kind, "policy_violation");

      await setChecksOnSha(secondSha, [
        { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "failure" },
      ]);
      assert.equal(errValue(await host.mergePr(request)).kind, "precondition_failed");

      await setChecksOnSha(secondSha, [
        { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
      ]);
      await mutateRemotePr(pr.prNumber, { body: "Mutated right before merge" });
      assert.equal(errValue(await host.mergePr(request)).kind, "precondition_failed");
      assert.notEqual(probeObservation(await host.probeMerge(approval)).variant, "present_matching");

      await mutateRemotePr(pr.prNumber, { body: rendered.body });
      assert.equal(errValue(await host.mergePr({ ...request, expectedBaseSha: nextSha })).kind, "precondition_failed");
      // Advance the ref independently of the PR snapshot, then retry the original approval.
      okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: nextSha, expectedOldSha: baseSha }));
      const staleBase = await host.mergePr(request);
      assert.equal(staleBase.ok, false, "advancing the base must invalidate the original approval");
      assert.equal(staleBase.error.kind, "precondition_failed");
      assert.equal(await getMergeMutationCount(), 0, "refused merges must leave the remote untouched");

      const renewed = { ...approval, expectedBaseSha: nextSha };
      const merge = { ...renewed, requiredChecksOnHead: request.requiredChecksOnHead };
      const merged = okValue(await host.mergePr(merge));
      assert.equal(merged.merged, true);
      assert.equal(merged.headSha, secondSha);
      assertMergeProof(merged, nextSha);
      assert.equal(await getMergeMutationCount(), 1);
      assert.equal(matchingMerge(await host.probeMerge(renewed), nextSha), merged.mergeCommitSha);

      for (const [field, patch] of [
        ["headSha", { expectedHeadSha: nextSha }],
        ["baseSha", { expectedBaseSha: thirdSha }],
      ] as const) {
        const conflict = probeObservation(await host.probeMerge({ ...renewed, ...patch }));
        assert.equal(conflict.variant, "present_conflicting");
        assert.ok(conflict.difference.mismatches.some((m) => m.field === field));
      }

      assertMergeReplay(await host.mergePr(merge), nextSha, merged.mergeCommitSha);
      assert.equal(await getMergeMutationCount(), 1, "replay must not execute a second merge");
      assert.equal(matchingMerge(await host.probeMerge(renewed), nextSha), merged.mergeCommitSha);

      for (const missing of ["mergeCommitSha", "firstParentSha"] as const) {
        await mutateRemotePr(pr.prNumber, { [missing]: null });
        const outcome = await host.probeMerge(renewed);
        assert.ok(
          !outcome.ok || outcome.result.variant !== "present_matching",
          `missing ${missing} cannot prove a merge`,
        );
        await mutateRemotePr(pr.prNumber, { [missing]: merged[missing] });
      }
      await mutateRemotePr(pr.prNumber, { firstParentSha: thirdSha });
      const conflict = probeObservation(await host.probeMerge(renewed));
      assert.equal(
        conflict.variant,
        "present_conflicting",
        "a different first parent conflicts with the approved base",
      );
      assert.equal(conflict.evidence.firstParentSha, thirdSha);
      assert.deepEqual(
        conflict.difference.mismatches.find((m) => m.field === "firstParentSha"),
        {
          field: "firstParentSha",
          expected: nextSha,
          actual: thirdSha,
        },
      );

      await mutateRemotePr(pr.prNumber, { firstParentSha: nextSha, title: "Title edited during merge TOCTOU window" });
      assert.equal(probeObservation(await host.probeMerge(renewed)).variant, "present_conflicting");
    });

    // Why: lost write responses must return uncertain errors that reconcile via probes, and probe transport failures must return explicit CodeHostProbeFailure values rather than silently reporting absent.
    test("probe failures surface explicitly and post-dispatch write timeouts return uncertain errors that reconcile via probes", async () => {
      const {
        host,
        repo,
        mirrorPath,
        baseSha,
        nextSha,
        setChecksOnSha,
        getMergeMutationCount,
        injectNextProbeFailure,
        injectNextWriteTimeout,
      } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const branch = "feat/uncertain-outcomes";

      await injectNextProbeFailure("timeout");
      const failedRefProbe = await host.probeRef({ repo, branch, expectedSha: nextSha });
      assert.equal(failedRefProbe.ok, false, "timeout on probeRef must return failure, never absent");
      if (!failedRefProbe.ok) {
        assert.equal(failedRefProbe.failure.code, "timeout");
        assert.equal(typeof failedRefProbe.failure.retryable, "boolean");
        assert.ok(failedRefProbe.failure.reason.length > 0);
      }

      await injectNextWriteTimeout("push_branch");
      const uncertainPush = errValue(
        await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }),
      );
      assert.ok(
        uncertainPush.kind === "ambiguous" ||
          uncertainPush.kind === "unavailable" ||
          uncertainPush.kind === "rate_limited",
        `post-dispatch push timeout must return an uncertain error, got ${uncertainPush.kind}`,
      );
      assert.equal(
        probeObservation(await host.probeRef({ repo, branch, expectedSha: nextSha })).variant,
        "present_matching",
        "probeRef must reconcile a committed push whose response timed out",
      );

      const rendered = okValue(
        host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head: branch, base, title: "Uncertain PR", body: "Reconcile me" },
        }),
      );

      await injectNextProbeFailure("upstream_unavailable");
      const failedPrProbe = await host.probePr({
        repo,
        operationId: "op-uncertain-1",
        head: branch,
        base,
        expectedHeadSha: nextSha,
        expectedRepresentationDigest: rendered.digest,
      });
      assert.equal(failedPrProbe.ok, false, "upstream failure on probePr must return failure, never absent");
      if (!failedPrProbe.ok) {
        assert.equal(failedPrProbe.failure.code, "upstream_unavailable");
      }

      await injectNextWriteTimeout("open_pr");
      const uncertainOpen = errValue(
        await host.openPr({
          repo,
          operationId: "op-uncertain-1",
          head: branch,
          expectedHeadSha: nextSha,
          base,
          title: rendered.title,
          body: rendered.body,
          expectedRepresentationDigest: rendered.digest,
        }),
      );
      assert.ok(
        uncertainOpen.kind === "ambiguous" ||
          uncertainOpen.kind === "unavailable" ||
          uncertainOpen.kind === "rate_limited",
        `post-dispatch openPr timeout must return an uncertain error, got ${uncertainOpen.kind}`,
      );
      const reconciledPr = probeObservation(
        await host.probePr({
          repo,
          operationId: "op-uncertain-1",
          head: branch,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: rendered.digest,
        }),
      );
      assert.equal(reconciledPr.variant, "present_matching");
      const prNumber = reconciledPr.evidence.prNumber;
      assert.ok(prNumber !== undefined);

      const renderedV2 = okValue(
        host.render({
          destination: sampleDestination(repo, "update_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head: branch, base, title: "Uncertain PR v2", body: "Reconcile updated digest" },
        }),
      );
      assert.notEqual(renderedV2.digest, rendered.digest);

      await injectNextWriteTimeout("update_pr");
      const uncertainUpdate = errValue(
        await host.updatePr({
          repo,
          prNumber,
          head: branch,
          expectedHeadSha: nextSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedPreviousRepresentationDigest: rendered.digest,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.ok(
        uncertainUpdate.kind === "ambiguous" ||
          uncertainUpdate.kind === "unavailable" ||
          uncertainUpdate.kind === "rate_limited",
        `post-dispatch updatePr timeout must return an uncertain error, got ${uncertainUpdate.kind}`,
      );
      const reconciledUpdate = probeObservation(
        await host.probePr({
          repo,
          prNumber,
          head: branch,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(
        reconciledUpdate.variant,
        "present_matching",
        "probePr must reconcile a committed updatePr whose response timed out",
      );
      assert.equal(reconciledUpdate.evidence.representationDigest, renderedV2.digest);

      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" }]);

      const approval = {
        repo,
        prNumber,
        expectedHeadSha: nextSha,
        expectedBaseRef: base,
        expectedBaseSha: baseSha,
        expectedPrRepresentationDigest: renderedV2.digest,
        mergeMethod: "squash",
      } as const;
      await injectNextProbeFailure("timeout");
      const failedMergeProbe = await host.probeMerge(approval);
      assert.equal(failedMergeProbe.ok, false, "timeout on probeMerge must return failure, never absent");
      assert.equal(failedMergeProbe.failure.code, "timeout");

      const request = { ...approval, requiredChecksOnHead: ["ci-ok"] };
      await injectNextWriteTimeout("merge_pr");
      const uncertainMerge = errValue(await host.mergePr(request));
      assert.ok(
        uncertainMerge.kind === "ambiguous" ||
          uncertainMerge.kind === "unavailable" ||
          uncertainMerge.kind === "rate_limited",
        `post-dispatch mergePr timeout must return an uncertain error, got ${uncertainMerge.kind}`,
      );
      const commit = matchingMerge(await host.probeMerge(approval), baseSha);
      assertMergeReplay(await host.mergePr(request), baseSha, commit);
      assert.equal(await getMergeMutationCount(), 1, "retry after a lost response must not merge twice");
    });

    // Why: final checks require uncached live facts reflecting fresh ref/check/PR state, and unproven edit authorship must stay unknown so untrusted text is never promoted to owner-authored.
    test("liveFacts returns uncached repository facts and provenance reads keep unproven authorship unknown", async () => {
      const { host, repo, mirrorPath, nextSha, secondSha, setChecksOnSha, mutateRemotePr, seedPrDiscussion } =
        await fresh();
      const base = repo.defaultBranch ?? "main";
      const branch = "feat/live-facts";

      const beforePush = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch, baseBranch: base }));
      if (beforePush.ref_state.status === "known") {
        assert.equal(beforePush.ref_state.state, "absent");
      } else {
        assert.equal(beforePush.ref_state.status, "unknown");
      }

      okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" }]);

      const rendered = okValue(
        host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head: branch, base, title: "Live facts PR", body: "Check state" },
        }),
      );
      const pr = okValue(
        await host.openPr({
          repo,
          operationId: "op-live-facts-1",
          head: branch,
          expectedHeadSha: nextSha,
          base,
          title: rendered.title,
          body: rendered.body,
          expectedRepresentationDigest: rendered.digest,
        }),
      );

      const mergeFactsTarget = {
        repo,
        effectClass: "merge",
        branch,
        baseBranch: base,
        headSha: nextSha,
        prNumber: pr.prNumber,
      } as const;
      const afterOpen = okValue(await host.liveFacts(mergeFactsTarget));
      assert.deepEqual(afterOpen.ref_state, { status: "known", state: "present", sha: nextSha });
      assert.equal(afterOpen.checks_on_head.status, "known");
      if (afterOpen.checks_on_head.status === "known") {
        assert.equal(afterOpen.checks_on_head.checks.overall, "green");
      }
      assert.equal(afterOpen.pr_state.status, "known");
      if (afterOpen.pr_state.status === "known") {
        assert.equal(afterOpen.pr_state.pr.prNumber, pr.prNumber);
        assert.equal(afterOpen.pr_state.pr.representationDigest, rendered.digest);
      }

      okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: secondSha, expectedOldSha: nextSha }));
      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "failure" }]);
      await mutateRemotePr(pr.prNumber, { body: "Mutated after initial liveFacts snapshot" });

      const afterMutation = okValue(await host.liveFacts(mergeFactsTarget));
      assert.deepEqual(
        afterMutation.ref_state,
        { status: "known", state: "present", sha: secondSha },
        "replaying liveFacts with identical arguments must reflect fresh ref state without caching",
      );
      assert.equal(afterMutation.checks_on_head.status, "known");
      if (afterMutation.checks_on_head.status === "known") {
        assert.equal(
          afterMutation.checks_on_head.checks.overall,
          "failed",
          "replaying liveFacts with identical arguments must reflect fresh check state without caching",
        );
      }
      assert.equal(afterMutation.pr_state.status, "known");
      if (afterMutation.pr_state.status === "known") {
        assert.notEqual(
          afterMutation.pr_state.pr.representationDigest,
          rendered.digest,
          "replaying liveFacts with identical arguments must reflect fresh PR state without caching",
        );
      }

      if (seedPrDiscussion !== undefined) await seedPrDiscussion(pr.prNumber);
      const details = okValue(await host.getPr(repo, pr.prNumber));
      const reviews = okValue(await host.listPrReviews(repo, pr.prNumber));
      const comments = okValue(await host.listPrComments(repo, pr.prNumber));
      if (seedPrDiscussion !== undefined) {
        assert.ok(reviews.length > 0, "seedPrDiscussion must populate at least one review");
        assert.ok(comments.length > 0, "seedPrDiscussion must populate at least one comment");
      }
      if (!host.capabilities().supportsPerRevisionEditAuthorship) {
        assert.equal(details.authorship.status, "unknown");
        for (const review of reviews) assert.equal(review.authorship.status, "unknown");
        for (const comment of comments) assert.equal(comment.authorship.status, "unknown");
      }
    });

    // Why: the ship gate requires live ancestry proof that the proposed head still includes the current base commit, flipping to false when base advances and staying unknown for unpushed heads.
    test("liveFacts reports known headIncludesBase across base movement and unknown when ancestry cannot be proved", async () => {
      const { host, repo, mirrorPath, baseSha, nextSha, secondSha, thirdSha } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const branch = "feat/ancestry";

      const unpushed = okValue(
        await host.liveFacts({
          repo,
          effectClass: "git_push",
          branch: "feat/unpushed",
          baseBranch: base,
          headSha: secondSha,
        }),
      );
      assert.equal(unpushed.headIncludesBase.status, "unknown");

      okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
      const includesInitial = okValue(
        await host.liveFacts({ repo, effectClass: "merge", branch, baseBranch: base, headSha: nextSha }),
      );
      assert.deepEqual(includesInitial.headIncludesBase, {
        status: "known",
        headSha: nextSha,
        baseBranch: base,
        baseSha,
        includesBase: true,
      });

      okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: thirdSha, expectedOldSha: baseSha }));
      const afterBaseMoved = okValue(
        await host.liveFacts({ repo, effectClass: "merge", branch, baseBranch: base, headSha: nextSha }),
      );
      assert.deepEqual(afterBaseMoved.headIncludesBase, {
        status: "known",
        headSha: nextSha,
        baseBranch: base,
        baseSha: thirdSha,
        includesBase: false,
      });
      assert.deepEqual(includesInitial.base_ref, { status: "known", state: "present", sha: baseSha });
      assert.deepEqual(afterBaseMoved.base_ref, { status: "known", state: "present", sha: thirdSha });
    });

    // Why: inbound webhooks cross an unauthenticated boundary; any host connector must validate its native signed/authenticated fixtures in constant time, reject invalid or tampered payloads as webhook_invalid, and normalize events without mutating state.
    test("verifyWebhook validates host-native signed fixtures and normalizes supported and ignored events", async () => {
      const { host, repo, webhooks } = await fresh();
      assert.ok(
        webhooks.invalidDeliveries.length > 0,
        "ConformanceWebhookFixtures.invalidDeliveries must not be empty",
      );

      const validPush = okValue(await host.verifyWebhook(webhooks.validPush.input));
      assert.equal(validPush.kind, "push");
      if (validPush.kind === "push") {
        assert.equal(validPush.deliveryId, webhooks.validPush.expectedDeliveryId);
        assert.equal(validPush.ref, webhooks.validPush.expectedRef);
        assert.equal(validPush.afterSha, webhooks.validPush.expectedAfterSha);
        assert.equal(validPush.repo.owner, repo.owner);
        assert.equal(validPush.repo.name, repo.name);
      }

      const ignored = okValue(await host.verifyWebhook(webhooks.validIgnored.input));
      assert.deepEqual(ignored, {
        kind: "ignored",
        event: webhooks.validIgnored.expectedEvent,
        deliveryId: webhooks.validIgnored.expectedDeliveryId,
      });

      for (const invalid of webhooks.invalidDeliveries) {
        assert.equal(errValue(await host.verifyWebhook(invalid)).kind, "webhook_invalid");
      }

      assert.equal(
        errValue(
          await host.verifyWebhook({
            headers: webhooks.validPush.input.headers,
            rawBody: tamperRawBody(webhooks.validPush.input.rawBody),
          }),
        ).kind,
        "webhook_invalid",
      );
    });

    // Why: credentials, tokens and webhook secrets must never leak as UTF-8, hex or base64 into logs, stdio, receipts, probe observations or error reasons across any operation.
    test("no operation, probe or failure writes a configured secret to output or return values", async () => {
      const {
        host,
        repo,
        mirrorPath,
        baseSha,
        nextSha,
        secondSha,
        thirdSha,
        canarySecrets,
        webhooks,
        setChecksOnSha,
        setPocProtection,
        seedPrDiscussion,
        injectNextProbeFailure,
        injectNextWriteTimeout,
      } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const leaks = canarySecrets.flatMap(secretForms);
      assert.ok(leaks.length > 0, "ConformanceCodeHost.canarySecrets must supply at least one 8+ byte canary secret");

      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(host.capabilities());
        seen.push(host.manifest());
        seen.push(await host.health(repo));

        seen.push(
          host.render({
            destination: sampleDestination(repo, "open_pr"),
            proposerLabels: { untrusted: true, sensitive: false },
            payload: {
              kind: "pr",
              head: "feat/canary",
              base,
              title: "Spoofed",
              body: "<!-- factory:step=1 -->",
            },
          }),
        );

        const renderedV1Result = host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: true, sensitive: true },
          payload: { kind: "pr", head: "feat/canary", base, title: "Canary check", body: "Safe body" },
        });
        seen.push(renderedV1Result);
        const renderedV1 = okValue(renderedV1Result);

        seen.push(
          await host.liveFacts({
            repo,
            effectClass: "git_push",
            branch: "feat/canary",
            baseBranch: base,
            prNumber: 99999,
          }),
        );
        seen.push(
          await host.pushBranch({ repo, mirrorPath, branch: "../invalid", headSha: nextSha, expectedOldSha: null }),
        );
        seen.push(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/canary",
            headSha: nextSha,
            expectedOldSha: null,
            branchPolicy: "poc_only",
          }),
        );
        seen.push(await host.probeRef({ repo, branch: "feat/canary", expectedSha: nextSha }));
        seen.push(
          await host.pushBranch({ repo, mirrorPath, branch: "feat/canary", headSha: nextSha, expectedOldSha: null }),
        );
        seen.push(
          await host.pushBranch({ repo, mirrorPath, branch: "feat/canary", headSha: thirdSha, expectedOldSha: null }),
        );
        seen.push(await host.probeRef({ repo, branch: "feat/canary", expectedSha: nextSha }));
        seen.push(await host.probeRef({ repo, branch: "feat/canary", expectedSha: secondSha }));
        seen.push(await host.probeRef({ repo, branch: "../invalid", expectedSha: nextSha }));

        seen.push(
          await host.openPr({
            repo,
            operationId: "",
            head: "feat/canary",
            expectedHeadSha: nextSha,
            base,
            title: renderedV1.title,
            body: renderedV1.body,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );
        seen.push(
          await host.openPr({
            repo,
            operationId: "op-canary-poc",
            head: "poc/canary",
            expectedHeadSha: nextSha,
            base,
            title: renderedV1.title,
            body: renderedV1.body,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );
        const openedResult = await host.openPr({
          repo,
          operationId: "op-canary-1",
          head: "feat/canary",
          expectedHeadSha: nextSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: renderedV1.digest,
        });
        seen.push(openedResult);
        const opened = okValue(openedResult);
        seen.push(
          await host.openPr({
            repo,
            operationId: "op-canary-1",
            head: "feat/canary",
            expectedHeadSha: nextSha,
            base,
            title: renderedV1.title,
            body: renderedV1.body,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );

        seen.push(
          await host.probePr({
            repo,
            prNumber: opened.prNumber,
            operationId: "op-canary-1",
            head: "feat/canary",
            base,
            expectedHeadSha: nextSha,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );
        seen.push(
          await host.probePr({
            repo,
            prNumber: opened.prNumber,
            operationId: "op-canary-mismatch",
            head: "feat/canary",
            base,
            expectedHeadSha: secondSha,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );
        seen.push(
          await host.probePr({
            repo,
            prNumber: 99999,
            head: "feat/canary",
            base,
            expectedHeadSha: nextSha,
            expectedRepresentationDigest: renderedV1.digest,
          }),
        );

        seen.push(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/canary",
            headSha: secondSha,
            expectedOldSha: nextSha,
          }),
        );
        const staleLease = await host.pushBranch({
          repo,
          mirrorPath,
          branch: "feat/canary",
          headSha: thirdSha,
          expectedOldSha: nextSha,
        });
        assert.equal(staleLease.ok, false);
        seen.push(staleLease);
        const renderedV2Result = host.render({
          destination: sampleDestination(repo, "update_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head: "feat/canary", base, title: "Canary updated", body: "Updated safe body" },
        });
        seen.push(renderedV2Result);
        const renderedV2 = okValue(renderedV2Result);

        seen.push(
          await host.updatePr({
            repo,
            prNumber: 99999,
            head: "feat/canary",
            expectedHeadSha: secondSha,
            base,
            title: renderedV2.title,
            body: renderedV2.body,
            expectedPreviousRepresentationDigest: renderedV1.digest,
            expectedRepresentationDigest: renderedV2.digest,
          }),
        );
        seen.push(
          await host.updatePr({
            repo,
            prNumber: opened.prNumber,
            head: "feat/canary",
            expectedHeadSha: secondSha,
            base,
            title: renderedV2.title,
            body: renderedV2.body,
            expectedPreviousRepresentationDigest: `sha256:${"0".repeat(64)}`,
            expectedRepresentationDigest: renderedV2.digest,
          }),
        );
        seen.push(
          await host.updatePr({
            repo,
            prNumber: opened.prNumber,
            head: "feat/canary",
            expectedHeadSha: secondSha,
            base,
            title: renderedV2.title,
            body: renderedV2.body,
            expectedPreviousRepresentationDigest: renderedV1.digest,
            expectedRepresentationDigest: renderedV2.digest,
          }),
        );

        if (seedPrDiscussion !== undefined) await seedPrDiscussion(opened.prNumber);
        seen.push(await host.getPr(repo, opened.prNumber));
        seen.push(await host.getPr(repo, 99999));
        seen.push(await host.listPrReviews(repo, opened.prNumber));
        seen.push(await host.listPrReviews(repo, 99999));
        seen.push(await host.listPrComments(repo, opened.prNumber));
        seen.push(await host.listPrComments(repo, 99999));

        await setChecksOnSha(secondSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
        seen.push(await host.getChecks(repo, secondSha));
        seen.push(await host.getChecks(repo, "not-a-valid-sha"));
        seen.push(
          await host.liveFacts({
            repo,
            effectClass: "merge",
            branch: "feat/canary",
            baseBranch: base,
            headSha: secondSha,
            prNumber: opened.prNumber,
          }),
        );
        seen.push(
          await host.mergePr({
            repo,
            prNumber: 99999,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        );
        seen.push(
          await host.mergePr({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
            commitMessage: "Bad\n\nCo-authored-by: Bot <bot@example.com>",
          }),
        );
        seen.push(
          await host.probeMerge({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
          }),
        );
        seen.push(
          await host.mergePr({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        );
        seen.push(
          await host.mergePr({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        );
        seen.push(
          await host.probeMerge({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
          }),
        );
        seen.push(
          await host.probeMerge({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: thirdSha,
            expectedPrRepresentationDigest: renderedV2.digest,
          }),
        );

        for (const faultKind of ["timeout", "upstream_unavailable"] as const) {
          await injectNextProbeFailure(faultKind);
          const refProbeFailure = await host.probeRef({ repo, branch: "feat/canary", expectedSha: secondSha });
          assert.equal(refProbeFailure.ok, false);
          seen.push(refProbeFailure);

          await injectNextProbeFailure(faultKind);
          const prProbeFailure = await host.probePr({
            repo,
            prNumber: opened.prNumber,
            operationId: "op-canary-1",
            head: "feat/canary",
            base,
            expectedHeadSha: secondSha,
            expectedRepresentationDigest: renderedV2.digest,
          });
          assert.equal(prProbeFailure.ok, false);
          seen.push(prProbeFailure);

          await injectNextProbeFailure(faultKind);
          const mergeProbeFailure = await host.probeMerge({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: renderedV2.digest,
          });
          assert.equal(mergeProbeFailure.ok, false);
          seen.push(mergeProbeFailure);
        }

        const timeoutBranch = "feat/canary-timeout";
        await injectNextWriteTimeout("push_branch");
        const pushTimeout = await host.pushBranch({
          repo,
          mirrorPath,
          branch: timeoutBranch,
          headSha: nextSha,
          expectedOldSha: null,
        });
        assert.equal(pushTimeout.ok, false);
        seen.push(pushTimeout);

        const timeoutRenderedV1 = okValue(
          host.render({
            destination: sampleDestination(repo, "open_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head: timeoutBranch, base, title: "Timeout canary v1", body: "Initial" },
          }),
        );
        await injectNextWriteTimeout("open_pr");
        const openTimeout = await host.openPr({
          repo,
          operationId: "op-canary-timeout-1",
          head: timeoutBranch,
          expectedHeadSha: nextSha,
          base,
          title: timeoutRenderedV1.title,
          body: timeoutRenderedV1.body,
          expectedRepresentationDigest: timeoutRenderedV1.digest,
        });
        assert.equal(openTimeout.ok, false);
        seen.push(openTimeout);

        const reconciledTimeoutPr = probeObservation(
          await host.probePr({
            repo,
            operationId: "op-canary-timeout-1",
            head: timeoutBranch,
            base,
            expectedHeadSha: nextSha,
            expectedRepresentationDigest: timeoutRenderedV1.digest,
          }),
        );
        seen.push(reconciledTimeoutPr);
        const timeoutPrNumber = reconciledTimeoutPr.evidence.prNumber;
        assert.ok(timeoutPrNumber !== undefined);

        const timeoutRenderedV2 = okValue(
          host.render({
            destination: sampleDestination(repo, "update_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head: timeoutBranch, base, title: "Timeout canary v2", body: "Updated" },
          }),
        );
        await injectNextWriteTimeout("update_pr");
        const updateTimeout = await host.updatePr({
          repo,
          prNumber: timeoutPrNumber,
          head: timeoutBranch,
          expectedHeadSha: nextSha,
          base,
          title: timeoutRenderedV2.title,
          body: timeoutRenderedV2.body,
          expectedPreviousRepresentationDigest: timeoutRenderedV1.digest,
          expectedRepresentationDigest: timeoutRenderedV2.digest,
        });
        assert.equal(updateTimeout.ok, false);
        seen.push(updateTimeout);

        const timeoutPrDetails = okValue(await host.getPr(repo, timeoutPrNumber));
        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
        await injectNextWriteTimeout("merge_pr");
        const mergeTimeout = await host.mergePr({
          repo,
          prNumber: timeoutPrNumber,
          expectedHeadSha: nextSha,
          expectedBaseRef: base,
          expectedBaseSha: timeoutPrDetails.baseSha,
          expectedPrRepresentationDigest: timeoutRenderedV2.digest,
          mergeMethod: "squash",
          requiredChecksOnHead: ["ci-ok"],
        });
        assert.equal(mergeTimeout.ok, false);
        seen.push(mergeTimeout);

        seen.push(await host.verifyPocBranchProtection(repo, { defaultBranch: base }));
        await setPocProtection({
          requiredCheckOnDefaultBranch: null,
          appCanBypass: true,
          guardWorkflowOnDefaultBranch: false,
        });
        seen.push(await host.verifyPocBranchProtection(repo, { defaultBranch: base }));

        seen.push(await host.verifyWebhook(webhooks.validPush.input));
        seen.push(await host.verifyWebhook(webhooks.validIgnored.input));
        for (const invalid of webhooks.invalidDeliveries) {
          seen.push(await host.verifyWebhook(invalid));
        }
        seen.push(
          await host.verifyWebhook({
            headers: webhooks.validPush.input.headers,
            rawBody: tamperRawBody(webhooks.validPush.input.rawBody),
          }),
        );
      });

      assertNoLeak(output, leaks, "captured output");
      for (const rendering of seen.flatMap(renderings)) {
        assertNoLeak(rendering, leaks, "returned value or error");
      }
    });
  });
}
