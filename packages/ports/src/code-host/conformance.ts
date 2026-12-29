// The code-host conformance suite. A connector's test file calls `codeHostConformance`
// with a factory for a fresh harness; every case exercises the connector through the port.
// Dev-only: it registers Bun test cases, so it runs only inside a test process.

import { afterEach, describe, expect, it } from "bun:test";
import { inspect } from "node:util";
import {
  type CheckEntry,
  CODE_HOST_EFFECT_CLASSES,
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
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) expect.unreachable("expected failure, got success");
  return result.error;
}

function probeObservation(outcome: CodeHostProbeOutcome): CodeHostProbeObservation {
  if (!outcome.ok) expect.unreachable(`expected probe observation, got failure ${JSON.stringify(outcome.failure)}`);
  return outcome.result;
}

function matchingMerge(outcome: CodeHostProbeOutcome, baseSha: GitObjectId): GitObjectId {
  const observation = probeObservation(outcome);
  if (observation.variant !== "present_matching") expect.unreachable();
  const { evidence } = observation;
  if (evidence.probe !== "pr_merged_at_sha") expect.unreachable();
  if (evidence.merged !== true) expect.unreachable();
  expect(evidence.mergeCommitSha).toMatch(GIT_OBJECT_ID);
  if (evidence.firstParentSha !== baseSha) expect.unreachable();
  return evidence.mergeCommitSha;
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
  expect(hit, `${what} leaked a secret value: ${text.slice(0, 200)}`).toBe(undefined);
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
    const opened: ConformanceCodeHost[] = [];
    async function fresh() {
      const fixture = await open();
      opened.push(fixture);
      return fixture;
    }
    afterEach(async () => {
      for (const fixture of opened.splice(0)) await fixture.dispose();
    });
    for (const { name, run } of buildCases()) it(name, () => run(fresh));
  });
}

export function codeHostCases(open: () => Promise<ConformanceCodeHost>) {
  return buildCases().map(({ name, run }) => ({
    name,
    async run() {
      const opened: ConformanceCodeHost[] = [];
      try {
        await run(async () => {
          const fixture = await open();
          opened.push(fixture);
          return fixture;
        });
      } finally {
        for (const fixture of opened) await fixture.dispose();
      }
    },
  }));
}

function buildCases() {
  type Open = () => Promise<ConformanceCodeHost>;
  const cases: { name: string; run: (fresh: Open) => Promise<void> }[] = [];
  function add(name: string, run: (fresh: Open) => Promise<void>) {
    cases.push({ name, run });
  }
  function defineCases() {
    // Why: callers and registries inspect capabilities and health before a run; every code-host connector must authenticate via a non-human app/service identity and support SHA-256 repositories and branch-protection checks.
    add(
      "capabilities declare non-human auth, SHA-256 and branch-protection support, and health is ok",
      async (fresh) => {
        const { host, repo } = await fresh();
        const capabilities = host.capabilities();
        if (capabilities.port !== "code-host") expect.unreachable();
        expect(capabilities.connector).toMatch(/^[a-z][a-z0-9-]*$/);
        if (
          !(
            capabilities.authKind === "app_installation" ||
            capabilities.authKind === "github_app" ||
            capabilities.authKind === "service_account"
          )
        )
          expect.unreachable(`unexpected authKind: ${capabilities.authKind}`);
        if (capabilities.supportsSha256Repos !== true) expect.unreachable();
        if (capabilities.supportsBranchProtectionCheck !== true) expect.unreachable();
        if (typeof capabilities.supportsPerRevisionEditAuthorship !== "boolean") expect.unreachable();

        const health = await host.health(repo);
        if (health.status !== "ok") expect.unreachable();
      },
    );

    // Why: no delivery can claim that the repository or its executors are contained.
    add("manifest declares the four effect classes with reach floors, reach facts and settle times", async (fresh) => {
      const { host } = await fresh();
      const declarations = host.manifest();
      expect(declarations.map((d) => d.effectClass).sort()).toStrictEqual([...CODE_HOST_EFFECT_CLASSES].sort());

      for (const decl of declarations) {
        if (decl.effectClass === "merge") {
          expect(decl.shipping, "merge must declare shipping: true").toBe(true);
          expect(decl.tier, "merge tier").toBe("T3");
          expect(decl.caller_controlled).toStrictEqual([]);
        } else {
          expect(decl.shipping, `${decl.effectClass} shipping`).toBe(false);
          expect(decl.tier, `${decl.effectClass} tier`).toBe("T1");
          if (decl.effectClass === "git_push") expect(decl.caller_controlled).toStrictEqual([]);
        }
        if (!Array.isArray(decl.caller_controlled)) expect.unreachable();
        expect(new Set(decl.caller_controlled).size).toBe(decl.caller_controlled.length);
        for (const field of decl.caller_controlled) expect(field).toMatch(FIELD_IDENTIFIER);

        if (decl.reach_floor !== "outside") expect.unreachable();
        expect(decl.live_facts).toStrictEqual([]);
        if (decl.triggers_executor.probe !== "workflow_triggers_for_ref") expect.unreachable();
        if (decl.triggers_executor.on_unknown !== "outside") expect.unreachable();
        expect(decl.probe).toBe(EXPECTED_PROBES[decl.effectClass]);
        expect(decl.absenceAuthoritativeAfter).toMatch(/^(never|[1-9][0-9]*(ms|s|m|h|d))$/);
      }

      const first = declarations[0];
      if (!(first !== undefined)) expect.unreachable();
      expect(host.manifest()[0]?.live_facts, "manifest() must return fresh arrays").not.toBe(first.live_facts);
    });

    // Why: approvals bind to the rendered representation digest, and untrusted-and-sensitive PR text must fail closed on missing trust context, reject spoofed markers, and strip remote images, active HTML and external links.
    add(
      "render is deterministic, enforces strict Destination and proposerLabels, rejects spoofed markers, and sanitizes untrusted-and-sensitive markup",
      async (fresh) => {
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
        expect(first.digest).toMatch(SHA256_DIGEST);
        expect(first.digest, "CRLF and trailing line whitespace normalize deterministically").toBe(second.digest);
        if (first.safe !== true) expect.unreachable();
        expect(first.stripped).toStrictEqual([]);

        const changedBase = okValue(
          host.render({
            destination,
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/x", base: "develop", title: "Add port", body: "Line one\nLine two\n" },
          }),
        );
        expect(changedBase.digest, "changing base must change the representation digest").not.toBe(first.digest);

        const changedHead = okValue(
          host.render({
            destination,
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/y", base: "main", title: "Add port", body: "Line one\nLine two\n" },
          }),
        );
        expect(changedHead.digest, "changing head must change the representation digest").not.toBe(first.digest);

        const missingSensitive: ProposerLabels = { untrusted: true, sensitive: true };
        Reflect.deleteProperty(missingSensitive, "sensitive");
        if (
          errValue(
            host.render({
              destination,
              proposerLabels: missingSensitive,
              payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
            }),
          ).kind !== "invalid_spec"
        )
          expect.unreachable();

        const missingUntrusted: ProposerLabels = { untrusted: true, sensitive: true };
        Reflect.deleteProperty(missingUntrusted, "untrusted");
        if (
          errValue(
            host.render({
              destination,
              proposerLabels: missingUntrusted,
              payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
            }),
          ).kind !== "invalid_spec"
        )
          expect.unreachable();

        const extraDestField = Object.assign({ ...destination }, { proposerTaintedSensitive: true });
        if (
          errValue(
            host.render({
              destination: extraDestField,
              proposerLabels: cleanLabels,
              payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
            }),
          ).kind !== "invalid_spec"
        )
          expect.unreachable();

        expect(
          errValue(
            host.render({
              destination: { ...destination, targetRef: `${repo.owner}/${repo.name}` },
              proposerLabels: cleanLabels,
              payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
            }),
          ).kind,
          "Destination.targetRef must follow the contract Id grammar and reject slashes",
        ).toBe("invalid_spec");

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
        if (spoofed.kind !== "policy_violation") expect.unreachable();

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
        expect(sanitized.body.includes("evil.example"), `remote URL survived sanitization: ${sanitized.body}`).toBe(
          false,
        );
        expect(sanitized.body.includes("<img")).toBe(false);
        if (!(sanitized.stripped.length > 0)) expect.unreachable();
        expect(sanitized.digest).toMatch(SHA256_DIGEST);
      },
    );

    // Why: git push is an external mutation that must preserve exact object IDs (including 64-hex SHA-256), reject stale leases before mutating, and report an absence before creation, as a proof only when the class declares a settle time.
    add(
      "pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and absence before creation",
      async (fresh) => {
        const { host, repo, mirrorPath, baseSha, nextSha, secondSha, thirdSha } = await fresh();
        expect(
          new Set([baseSha, nextSha, secondSha, thirdSha]).size,
          "ConformanceCodeHost must supply four distinct SHAs",
        ).toBe(4);

        for (const badBranch of ["", "-flag", "refs/heads/feat", "a..b", "topic.lock"]) {
          expect(
            errValue(
              await host.pushBranch({
                repo,
                mirrorPath,
                branch: badBranch,
                headSha: nextSha,
                expectedOldSha: null,
              }),
            ).kind,
            `branch ${badBranch}`,
          ).toBe("invalid_spec");
        }
        if (
          errValue(
            await host.pushBranch({
              repo,
              mirrorPath,
              branch: "feat/bad-sha",
              headSha: "not-a-valid-sha",
              expectedOldSha: null,
            }),
          ).kind !== "invalid_spec"
        )
          expect.unreachable();

        const absent = probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }));
        if (absent.variant !== "absent") expect.unreachable();
        if (absent.variant === "absent") expect(absent.authoritative).toBe(settles(host, "git_push"));

        const created = okValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/new-branch",
            headSha: nextSha,
            expectedOldSha: null,
          }),
        );
        expect(created).toStrictEqual({ branch: "feat/new-branch", headSha: nextSha, previousSha: null });

        const matching = probeObservation(
          await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }),
        );
        if (matching.variant !== "present_matching") expect.unreachable();

        const conflicting = probeObservation(
          await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha }),
        );
        if (conflicting.variant !== "present_conflicting") expect.unreachable();

        const stale = errValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/new-branch",
            headSha: secondSha,
            expectedOldSha: null,
          }),
        );
        if (!(stale.kind === "precondition_failed" || stale.kind === "conflict"))
          expect.unreachable(`unexpected stale kind: ${stale.kind}`);
        expect(
          probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha })).variant,
          "stale lease push must leave remote ref unchanged",
        ).toBe("present_matching");

        const advanced = okValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/new-branch",
            headSha: secondSha,
            expectedOldSha: nextSha,
          }),
        );
        expect(advanced).toStrictEqual({ branch: "feat/new-branch", headSha: secondSha, previousSha: nextSha });

        const staleNonNull = errValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/new-branch",
            headSha: thirdSha,
            expectedOldSha: nextSha,
          }),
        );
        if (!(staleNonNull.kind === "precondition_failed" || staleNonNull.kind === "conflict"))
          expect.unreachable(`unexpected stale non-null lease kind: ${staleNonNull.kind}`);
        expect(
          probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha })).variant,
          "stale non-null lease push must leave remote ref unchanged",
        ).toBe("present_matching");

        const branch = "feat/shared-lease";
        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
        const lease = { repo, mirrorPath, branch, expectedOldSha: nextSha };
        const [left, right] = await Promise.all([
          host.pushBranch({ ...lease, headSha: secondSha }),
          host.pushBranch({ ...lease, headSha: thirdSha }),
        ]);
        expect(left.ok, "exactly one push may consume the lease").not.toBe(right.ok);
        const winner = left.ok ? secondSha : thirdSha;
        expect(okValue(left.ok ? left : right)).toStrictEqual({ branch, headSha: winner, previousSha: nextSha });
        const loser = errValue(left.ok ? right : left);
        if (!(loser.kind === "precondition_failed" || loser.kind === "conflict")) expect.unreachable();
        if (probeObservation(await host.probeRef({ repo, branch, expectedSha: winner })).variant !== "present_matching")
          expect.unreachable();
      },
    );

    // Why: exploratory proof-of-concept work must stay confined to poc/* branches, never open PRs to protected branches, never merge, and fail closed when host protection is missing or bypassable.
    add(
      "exploratory poc/* guards refuse non-poc pushes, protected-branch PRs and merges, and verify host protection",
      async (fresh) => {
        const { host, repo, mirrorPath, nextSha, setPocProtection } = await fresh();
        const defaultBranch = repo.defaultBranch ?? "main";

        if (
          errValue(
            await host.pushBranch({
              repo,
              mirrorPath,
              branch: "feat/not-poc",
              headSha: nextSha,
              expectedOldSha: null,
              workType: "poc",
            }),
          ).kind !== "policy_violation"
        )
          expect.unreachable();
        if (
          errValue(
            await host.pushBranch({
              repo,
              mirrorPath,
              branch: "feat/not-poc",
              headSha: nextSha,
              expectedOldSha: null,
              branchPolicy: "poc_only",
            }),
          ).kind !== "policy_violation"
        )
          expect.unreachable();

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
        if (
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
          ).kind !== "policy_violation"
        )
          expect.unreachable();
        if (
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
          ).kind !== "policy_violation"
        )
          expect.unreachable();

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
        if (enforced.status !== "enforced") expect.unreachable();
        if (enforced.status === "enforced") {
          if (enforced.mechanism !== "required_status_check") expect.unreachable();
          if (enforced.checkName !== "poc-merge-guard") expect.unreachable();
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
          expect(status.status).not.toBe("enforced");
          if (status.status !== "enforced") if (!(status.missingReasons.length > 0)) expect.unreachable();
        }
      },
    );

    // Why: PR creation and re-ship updates bind to rendered digests, head revisions, previous remote digests and stable operation IDs, reject ambiguous historical matches, and flag out-of-band drift via probePr.
    add(
      "openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs, and reject ambiguous history",
      async (fresh) => {
        const { host, repo, mirrorPath, nextSha, secondSha, setChecksOnSha, mutateRemotePr } = await fresh();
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
        if (absentPr.variant !== "absent") expect.unreachable();
        if (absentPr.variant === "absent") expect(absentPr.authoritative).toBe(settles(host, "open_pr"));

        const renderedV1 = okValue(
          host.render({
            destination: sampleDestination(repo, "open_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head, base, title: "Initial PR", body: "First revision" },
          }),
        );

        if (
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
          ).kind !== "invalid_spec"
        )
          expect.unreachable();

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
        if (!(wrongDigest.kind === "precondition_failed" || wrongDigest.kind === "invalid_spec")) expect.unreachable();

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
        if (opened.head !== head) expect.unreachable();
        if (opened.headSha !== nextSha) expect.unreachable();
        if (opened.base !== base) expect.unreachable();
        expect(opened.representationDigest).toBe(renderedV1.digest);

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
        if (reconciled.variant !== "present_matching") expect.unreachable();
        if (reconciled.variant === "present_matching") {
          expect(reconciled.evidence.prNumber).toBe(opened.prNumber);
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
        if (!(wrongUpdateHead.kind === "precondition_failed" || wrongUpdateHead.kind === "conflict"))
          expect.unreachable(`updatePr with stale expectedHeadSha must fail, got ${wrongUpdateHead.kind}`);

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
        if (!(wrongUpdateDigest.kind === "precondition_failed" || wrongUpdateDigest.kind === "invalid_spec"))
          expect.unreachable(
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
        if (!(overwroteHuman.kind === "precondition_failed" || overwroteHuman.kind === "conflict"))
          expect.unreachable(
            `updatePr must refuse when remote PR diverged from expectedPreviousRepresentationDigest, got ${overwroteHuman.kind}`,
          );
        expect(
          okValue(await host.getPr(repo, opened.prNumber)).body,
          "refused updatePr must preserve the remote human edit",
        ).toBe("Edited independently by human");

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
        expect(updated.representationDigest).toBe(renderedV2.digest);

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
        expect(
          staleHeadProbe.variant,
          "probePr must report present_conflicting when expectedHeadSha differs even if digest matches",
        ).toBe("present_conflicting");
        if (staleHeadProbe.variant === "present_conflicting") {
          if (!staleHeadProbe.difference.mismatches.some((m) => m.field === "headSha")) expect.unreachable();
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
        if (drifted.variant !== "present_conflicting") expect.unreachable();
        if (drifted.variant === "present_conflicting") {
          if (!drifted.difference.mismatches.some((m) => m.field === "representationDigest")) expect.unreachable();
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
            headRef: head,
            mergeMethod: "squash",
          }),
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
        expect(secondOpened.prNumber).not.toBe(opened.prNumber);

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
        if (secondByOp.variant !== "present_matching") expect.unreachable();
        if (secondByOp.variant === "present_matching") {
          expect(secondByOp.evidence.prNumber).toBe(secondOpened.prNumber);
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
        if (secondByBoth.variant !== "present_matching") expect.unreachable();
        if (secondByBoth.variant === "present_matching") {
          expect(secondByBoth.evidence.prNumber).toBe(secondOpened.prNumber);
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
        expect(mismatchedIdentifiers.variant, "probePr must require supplied prNumber and operationId to agree").toBe(
          "present_conflicting",
        );
        if (mismatchedIdentifiers.variant === "present_conflicting") {
          if (!mismatchedIdentifiers.difference.mismatches.some((m) => m.field === "operationId")) expect.unreachable();
        }

        const ambiguousHistorical = await host.probePr({
          repo,
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        });
        if (ambiguousHistorical.ok) {
          expect(
            ambiguousHistorical.result.variant,
            "probePr without prNumber or operationId must reject ambiguous historical matches",
          ).not.toBe("present_matching");
        }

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
        if (stillSingleByOp.variant !== "present_matching") expect.unreachable();
        if (stillSingleByOp.variant === "present_matching") {
          expect(stillSingleByOp.evidence.prNumber).toBe(secondOpened.prNumber);
        }
      },
    );

    add("closePr checks the head and state before closing and adding one comment", async (fresh) => {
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
          if (!(moved.kind === "precondition_failed" && moved.reason === HEAD_SHA_MOVED)) expect.unreachable();
          if (okValue(await host.getPr(repo, prNumber)).state !== "open") expect.unreachable();
          expect(okValue(await host.listPrComments(repo, prNumber))).toStrictEqual(before);

          request.expectedHeadSha = secondSha;
          okValue(await host.closePr(request));
          if (okValue(await host.getPr(repo, prNumber)).state !== "closed") expect.unreachable();
          if (
            probeObservation(await host.probeRef({ repo, branch: head, expectedSha: secondSha })).variant !==
            "present_matching"
          )
            expect.unreachable();
        }
        const closed = errValue(await host.closePr(request));
        if (!(closed.kind === "precondition_failed" && closed.reason === PR_NOT_OPEN)) expect.unreachable();
        if (okValue(await host.getPr(repo, prNumber)).merged !== merged) expect.unreachable();
        const comments = okValue(await host.listPrComments(repo, prNumber));
        expect(comments.length).toBe(before.length + (merged ? 0 : 1));
        expect(comments.filter(({ body }) => body === comment).length).toBe(merged ? 0 : 1);
      }
    });

    add(
      "mergePr pins the head and rejects co-authors and exploratory work, and probeMerge proves the result",
      async (fresh) => {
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

        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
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
        const request = {
          repo,
          prNumber: pr.prNumber,
          expectedHeadSha: secondSha,
          headRef: head,
          mergeMethod: approval.mergeMethod,
        };
        if (!["conflict", "precondition_failed"].includes(errValue(await host.mergePr(request)).kind))
          expect.unreachable();

        okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }));
        const staleHead = { ...approval, expectedHeadSha: nextSha };
        const staleHeadMerge = errValue(await host.mergePr({ ...request, expectedHeadSha: nextSha }));
        if (!(staleHeadMerge.kind === "precondition_failed" || staleHeadMerge.kind === "conflict"))
          expect.unreachable(`mergePr with stale head after push must fail, got ${staleHeadMerge.kind}`);
        expect(probeObservation(await host.probeMerge(staleHead)).variant).not.toBe("present_matching");

        if (
          errValue(
            await host.mergePr({ ...request, commitMessage: "Ship feature\n\nCo-authored-by: Bot <bot@example.com>" }),
          ).kind !== "policy_violation"
        )
          expect.unreachable();
        if (errValue(await host.mergePr({ ...request, pocRefDetected: true })).kind !== "policy_violation")
          expect.unreachable();

        await mutateRemotePr(pr.prNumber, { body: "Mutated right before merge" });
        expect(probeObservation(await host.probeMerge(approval)).variant).not.toBe("present_matching");

        await mutateRemotePr(pr.prNumber, { body: rendered.body });
        okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: nextSha, expectedOldSha: baseSha }));
        expect(await getMergeMutationCount(), "refused merges must leave the remote untouched").toBe(0);

        const renewed = { ...approval, expectedBaseSha: nextSha };
        const merged = okValue(await host.mergePr(request));
        if (merged.merged !== true) expect.unreachable();
        expect(await getMergeMutationCount()).toBe(1);
        expect(matchingMerge(await host.probeMerge(renewed), nextSha)).toBe(merged.mergeCommitSha);

        for (const [field, patch] of [
          ["headSha", { expectedHeadSha: nextSha }],
          ["baseSha", { expectedBaseSha: thirdSha }],
        ] as const) {
          const conflict = probeObservation(await host.probeMerge({ ...renewed, ...patch }));
          if (conflict.variant !== "present_conflicting") expect.unreachable();
          if (!conflict.difference.mismatches.some((m) => m.field === field)) expect.unreachable();
        }

        for (const missing of ["mergeCommitSha", "firstParentSha"] as const) {
          await mutateRemotePr(pr.prNumber, { [missing]: null });
          const outcome = await host.probeMerge(renewed);
          if (!(!outcome.ok || outcome.result.variant !== "present_matching"))
            expect.unreachable(`missing ${missing} cannot prove a merge`);
          await mutateRemotePr(pr.prNumber, {
            [missing]: missing === "firstParentSha" ? nextSha : merged.mergeCommitSha,
          });
        }
        await mutateRemotePr(pr.prNumber, { firstParentSha: thirdSha });
        const conflict = probeObservation(await host.probeMerge(renewed));
        expect(conflict.variant, "a different first parent conflicts with the approved base").toBe(
          "present_conflicting",
        );
        if (conflict.variant !== "present_conflicting" || conflict.evidence.firstParentSha !== thirdSha)
          expect.unreachable();
        expect(conflict.difference.mismatches.find((m) => m.field === "firstParentSha")).toStrictEqual({
          field: "firstParentSha",
          expected: nextSha,
          actual: thirdSha,
        });

        await mutateRemotePr(pr.prNumber, {
          firstParentSha: nextSha,
          title: "Title edited during merge TOCTOU window",
        });
        if (probeObservation(await host.probeMerge(renewed)).variant !== "present_conflicting") expect.unreachable();
      },
    );

    // Why: lost write responses must return uncertain errors that reconcile via probes, and probe transport failures must return explicit CodeHostProbeFailure values rather than silently reporting absent.
    add(
      "probe failures surface explicitly and post-dispatch write timeouts return uncertain errors that reconcile via probes",
      async (fresh) => {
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
        expect(failedRefProbe.ok, "timeout on probeRef must return failure, never absent").toBe(false);
        if (!failedRefProbe.ok) {
          if (failedRefProbe.failure.code !== "timeout") expect.unreachable();
          if (typeof failedRefProbe.failure.retryable !== "boolean") expect.unreachable();
          if (!(failedRefProbe.failure.reason.length > 0)) expect.unreachable();
        }

        await injectNextWriteTimeout("push_branch");
        const uncertainPush = errValue(
          await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }),
        );
        if (
          !(
            uncertainPush.kind === "ambiguous" ||
            uncertainPush.kind === "unavailable" ||
            uncertainPush.kind === "rate_limited"
          )
        )
          expect.unreachable(`post-dispatch push timeout must return an uncertain error, got ${uncertainPush.kind}`);
        expect(
          probeObservation(await host.probeRef({ repo, branch, expectedSha: nextSha })).variant,
          "probeRef must reconcile a committed push whose response timed out",
        ).toBe("present_matching");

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
        expect(failedPrProbe.ok, "upstream failure on probePr must return failure, never absent").toBe(false);
        if (!failedPrProbe.ok) {
          if (failedPrProbe.failure.code !== "upstream_unavailable") expect.unreachable();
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
        if (
          !(
            uncertainOpen.kind === "ambiguous" ||
            uncertainOpen.kind === "unavailable" ||
            uncertainOpen.kind === "rate_limited"
          )
        )
          expect.unreachable(`post-dispatch openPr timeout must return an uncertain error, got ${uncertainOpen.kind}`);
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
        if (reconciledPr.variant !== "present_matching") expect.unreachable();
        const prNumber = reconciledPr.evidence.prNumber;
        if (!(prNumber !== undefined)) expect.unreachable();

        const renderedV2 = okValue(
          host.render({
            destination: sampleDestination(repo, "update_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head: branch, base, title: "Uncertain PR v2", body: "Reconcile updated digest" },
          }),
        );
        expect(renderedV2.digest).not.toBe(rendered.digest);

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
        if (
          !(
            uncertainUpdate.kind === "ambiguous" ||
            uncertainUpdate.kind === "unavailable" ||
            uncertainUpdate.kind === "rate_limited"
          )
        )
          expect.unreachable(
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
        expect(reconciledUpdate.variant, "probePr must reconcile a committed updatePr whose response timed out").toBe(
          "present_matching",
        );
        expect(reconciledUpdate.evidence.representationDigest).toBe(renderedV2.digest);

        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);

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
        expect(failedMergeProbe.ok, "timeout on probeMerge must return failure, never absent").toBe(false);
        if (failedMergeProbe.ok || failedMergeProbe.failure.code !== "timeout") expect.unreachable();

        const request = {
          repo,
          prNumber: approval.prNumber,
          expectedHeadSha: nextSha,
          headRef: branch,
          mergeMethod: approval.mergeMethod,
        };
        await injectNextWriteTimeout("merge_pr");
        const uncertainMerge = errValue(await host.mergePr(request));
        if (
          !(
            uncertainMerge.kind === "ambiguous" ||
            uncertainMerge.kind === "unavailable" ||
            uncertainMerge.kind === "rate_limited"
          )
        )
          expect.unreachable(
            `post-dispatch mergePr timeout must return an uncertain error, got ${uncertainMerge.kind}`,
          );
        matchingMerge(await host.probeMerge(approval), baseSha);
        expect(await getMergeMutationCount(), "a lost response needs only one merge and its proof").toBe(1);
      },
    );

    // Why: final checks require uncached live facts reflecting fresh ref/check/PR state, and unproven edit authorship must stay unknown so untrusted text is never promoted to owner-authored.
    add(
      "liveFacts returns uncached repository facts and provenance reads keep unproven authorship unknown",
      async (fresh) => {
        const { host, repo, mirrorPath, nextSha, secondSha, setChecksOnSha, mutateRemotePr, seedPrDiscussion } =
          await fresh();
        const base = repo.defaultBranch ?? "main";
        const branch = "feat/live-facts";

        const beforePush = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch, baseBranch: base }));
        if (beforePush.ref_state.status === "known") {
          if (beforePush.ref_state.state !== "absent") expect.unreachable();
        } else {
          if (beforePush.ref_state.status !== "unknown") expect.unreachable();
        }

        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);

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
        expect(afterOpen.ref_state).toStrictEqual({ status: "known", state: "present", sha: nextSha });
        if (afterOpen.checks_on_head.status !== "known") expect.unreachable();
        if (afterOpen.checks_on_head.status === "known") {
          if (afterOpen.checks_on_head.checks.overall !== "green") expect.unreachable();
        }
        if (afterOpen.pr_state.status !== "known") expect.unreachable();
        if (afterOpen.pr_state.status === "known") {
          expect(afterOpen.pr_state.pr.prNumber).toBe(pr.prNumber);
          expect(afterOpen.pr_state.pr.representationDigest).toBe(rendered.digest);
        }

        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: secondSha, expectedOldSha: nextSha }));
        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "failure" },
        ]);
        await mutateRemotePr(pr.prNumber, { body: "Mutated after initial liveFacts snapshot" });

        const afterMutation = okValue(await host.liveFacts(mergeFactsTarget));
        expect(
          afterMutation.ref_state,
          "replaying liveFacts with identical arguments must reflect fresh ref state without caching",
        ).toStrictEqual({ status: "known", state: "present", sha: secondSha });
        if (afterMutation.checks_on_head.status !== "known") expect.unreachable();
        if (afterMutation.checks_on_head.status === "known") {
          expect(
            afterMutation.checks_on_head.checks.overall,
            "replaying liveFacts with identical arguments must reflect fresh check state without caching",
          ).toBe("failed");
        }
        if (afterMutation.pr_state.status !== "known") expect.unreachable();
        if (afterMutation.pr_state.status === "known") {
          expect(
            afterMutation.pr_state.pr.representationDigest,
            "replaying liveFacts with identical arguments must reflect fresh PR state without caching",
          ).not.toBe(rendered.digest);
        }

        if (seedPrDiscussion !== undefined) await seedPrDiscussion(pr.prNumber);
        const details = okValue(await host.getPr(repo, pr.prNumber));
        const reviews = okValue(await host.listPrReviews(repo, pr.prNumber));
        const comments = okValue(await host.listPrComments(repo, pr.prNumber));
        if (seedPrDiscussion !== undefined) {
          if (!(reviews.length > 0)) expect.unreachable("seedPrDiscussion must populate at least one review");
          if (!(comments.length > 0)) expect.unreachable("seedPrDiscussion must populate at least one comment");
        }
        if (!host.capabilities().supportsPerRevisionEditAuthorship) {
          if (details.authorship.status !== "unknown") expect.unreachable();
          for (const review of reviews) if (review.authorship.status !== "unknown") expect.unreachable();
          for (const comment of comments) if (comment.authorship.status !== "unknown") expect.unreachable();
        }
      },
    );

    // Why: the ship gate requires live ancestry proof that the proposed head still includes the current base commit, flipping to false when base advances and staying unknown for unpushed heads.
    add(
      "liveFacts reports known headIncludesBase across base movement and unknown when ancestry cannot be proved",
      async (fresh) => {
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
        if (unpushed.headIncludesBase.status !== "unknown") expect.unreachable();

        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
        const includesInitial = okValue(
          await host.liveFacts({ repo, effectClass: "merge", branch, baseBranch: base, headSha: nextSha }),
        );
        expect(includesInitial.headIncludesBase).toStrictEqual({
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
        expect(afterBaseMoved.headIncludesBase).toStrictEqual({
          status: "known",
          headSha: nextSha,
          baseBranch: base,
          baseSha: thirdSha,
          includesBase: false,
        });
        expect(includesInitial.base_ref).toStrictEqual({ status: "known", state: "present", sha: baseSha });
        expect(afterBaseMoved.base_ref).toStrictEqual({ status: "known", state: "present", sha: thirdSha });
      },
    );

    // Why: inbound webhooks cross an unauthenticated boundary; any host connector must validate its native signed/authenticated fixtures in constant time, reject invalid or tampered payloads as webhook_invalid, and normalize events without mutating state.
    add(
      "verifyWebhook validates host-native signed fixtures and normalizes supported and ignored events",
      async (fresh) => {
        const { host, repo, webhooks } = await fresh();
        if (!(webhooks.invalidDeliveries.length > 0))
          expect.unreachable("ConformanceWebhookFixtures.invalidDeliveries must not be empty");

        const validPush = okValue(await host.verifyWebhook(webhooks.validPush.input));
        if (validPush.kind !== "push") expect.unreachable();
        if (validPush.kind === "push") {
          expect(validPush.deliveryId).toBe(webhooks.validPush.expectedDeliveryId);
          expect(validPush.ref).toBe(webhooks.validPush.expectedRef);
          expect(validPush.afterSha).toBe(webhooks.validPush.expectedAfterSha);
          expect(validPush.repo.owner).toBe(repo.owner);
          expect(validPush.repo.name).toBe(repo.name);
        }

        const ignored = okValue(await host.verifyWebhook(webhooks.validIgnored.input));
        expect(ignored).toStrictEqual({
          kind: "ignored",
          event: webhooks.validIgnored.expectedEvent,
          deliveryId: webhooks.validIgnored.expectedDeliveryId,
        });

        for (const invalid of webhooks.invalidDeliveries) {
          if (errValue(await host.verifyWebhook(invalid)).kind !== "webhook_invalid") expect.unreachable();
        }

        if (
          errValue(
            await host.verifyWebhook({
              headers: webhooks.validPush.input.headers,
              rawBody: tamperRawBody(webhooks.validPush.input.rawBody),
            }),
          ).kind !== "webhook_invalid"
        )
          expect.unreachable();
      },
    );

    // Why: credentials, tokens and webhook secrets must never leak as UTF-8, hex or base64 into logs, stdio, receipts, probe observations or error reasons across any operation.
    add("no operation, probe or failure writes a configured secret to output or return values", async (fresh) => {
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
      if (!(leaks.length > 0))
        expect.unreachable("ConformanceCodeHost.canarySecrets must supply at least one 8+ byte canary secret");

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
        if (staleLease.ok !== false) expect.unreachable();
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
            headRef: "feat/canary",
            mergeMethod: "squash",
          }),
        );
        seen.push(
          await host.mergePr({
            repo,
            prNumber: opened.prNumber,
            expectedHeadSha: secondSha,
            headRef: "feat/canary",
            mergeMethod: "squash",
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
            headRef: "feat/canary",
            mergeMethod: "squash",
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
          if (refProbeFailure.ok !== false) expect.unreachable();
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
          if (prProbeFailure.ok !== false) expect.unreachable();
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
          if (mergeProbeFailure.ok !== false) expect.unreachable();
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
        if (pushTimeout.ok !== false) expect.unreachable();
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
        if (openTimeout.ok !== false) expect.unreachable();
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
        if (!(timeoutPrNumber !== undefined)) expect.unreachable();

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
        if (updateTimeout.ok !== false) expect.unreachable();
        seen.push(updateTimeout);

        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
        await injectNextWriteTimeout("merge_pr");
        const mergeTimeout = await host.mergePr({
          repo,
          prNumber: timeoutPrNumber,
          expectedHeadSha: nextSha,
          headRef: timeoutBranch,
          mergeMethod: "squash",
        });
        if (mergeTimeout.ok !== false) expect.unreachable();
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
  }
  defineCases();
  return cases;
}
