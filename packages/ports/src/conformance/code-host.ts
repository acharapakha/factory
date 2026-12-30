// Code-host cases shared by the locked Node checker and Bun.

import { inspect } from "node:util";
import {
  type CheckEntry,
  CODE_HOST_EFFECT_CLASSES,
  type CodeHost,
  type CodeHostDestination,
  type CodeHostEffectClass,
  type CodeHostError,
  type CodeHostGaps,
  type CodeHostProbeName,
  type CodeHostProbeObservation,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_OBJECT_ID,
  type GitObjectId,
  HEAD_SHA_MOVED,
  type MergeQueue,
  PR_NOT_OPEN,
  type ProposerLabels,
  SHA256_DIGEST,
} from "../code-host/index.ts";
import { compare, mismatch } from "./failure.ts";

export type ConformanceProbeFaultKind = "timeout" | "upstream_unavailable";
export type ConformanceWriteTimeoutTarget = "push_branch" | "open_pr" | "update_pr" | "merge_pr";

/** A fresh, isolated code-host connector harness for one conformance case. */
interface CodeHostFixture {
  readonly host: CodeHost;
  readonly gaps?: CodeHostGaps;
  readonly repo: CodeHostRepo;
  readonly mirrorPath: string;
  readonly baseSha: GitObjectId;
  readonly nextSha: GitObjectId;
  readonly secondSha: GitObjectId;
  readonly thirdSha: GitObjectId;
  /**
   * Secret values configured inside the connector (such as private key material or installation tokens). Conformance checks that none ever appears in output, receipts, probes or errors.
   */
  readonly canarySecrets: readonly (string | Uint8Array)[];
  readonly observePr: (prNumber: number) => Promise<{
    readonly state: "open" | "closed";
    readonly merged: boolean;
    readonly comments: readonly { readonly body: string }[];
  }>;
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
  /** Injects a one-shot failure on the next probe call; the connector must return a `CodeHostProbeFailure`, never `absent`. */
  readonly injectNextProbeFailure: (kind: ConformanceProbeFaultKind) => Promise<void>;
  /**
   * Simulates a lost write response on the next call to `target`: the remote mutation commits,
   * then the transport times out so the connector must return an uncertain error reconcilable by probe.
   */
  readonly injectNextWriteTimeout: (target: ConformanceWriteTimeoutTarget) => Promise<void>;
  /** Returns how many remote merge mutations executed in this harness, detecting repeated merges that reuse one SHA. */
  readonly getMergeMutationCount: () => Promise<number>;
  /** Count actual remote pushes, including retries with the same SHA. */
  readonly getPushMutationCount: () => Promise<number>;
  readonly dispose: () => Promise<void>;
}

export interface ConformanceCodeHost extends CodeHostFixture {
  /** Serves the fixture repository from a local Git repository, when a fixture supports real Git. */
  readonly serveRepository: (folder: string) => Promise<void>;
}

/** Stand-in for the locked checker. All operations, including the mirror, run in memory. */
export interface CodeHostStandIn extends CodeHostFixture {
  readonly host: CodeHost & MergeQueue;
  /** A change made on the remote to the branch that the mirror fetches. */
  readonly setRemoteRef: (branch: string, revision: GitObjectId | null) => Promise<void>;
}

const CHECK_CANARY = "code-host-check-canary-78a954e6";
export type OpenCodeHost = (canary: string) => Promise<CodeHostStandIn>;

const GAP_NAMES = ["branchProtection", "hostChecks", "mergeQueue", "repoVisibility"];

function noChecks(headSha: GitObjectId) {
  return { headSha, overall: "none", entries: [], awaited: "ci_never_started" };
}

function checkFacts(facts: Awaited<ReturnType<CodeHost["liveFacts"]>>, gaps: CodeHostGaps) {
  const value = okValue(facts);
  const unknown = { status: "unknown", reason: "missing_permission" };
  if (gaps.branchProtection) compare(value.branch_protection, "deep equal", unknown, "branch protection");
  else compare(value.branch_protection.status, "same", "known", "branch protection");
  if (gaps.repoVisibility) compare(value.repo_visibility, "deep equal", unknown, "repository visibility");
  else compare(value.repo_visibility.status, "same", "known", "repository visibility");
}

const EXPECTED_PROBES: Readonly<Record<CodeHostEffectClass, CodeHostProbeName>> = {
  git_push: "ref_equals_sha",
  open_pr: "pr_exists_matching",
  update_pr: "pr_matches_digest",
  merge: "pr_merged_at_sha",
};

const FIELD_IDENTIFIER = /^[a-z][a-z0-9_]{0,63}$/;

function unexpected(step = "code host reply"): never {
  mismatch(step, "the port contract", "a different answer");
}

function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) mismatch("code host result", "success", result.error.kind);
  return result.value;
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) mismatch("code host result", "failure", "success");
  return result.error;
}

function probeObservation(outcome: CodeHostProbeOutcome): CodeHostProbeObservation {
  if (!outcome.ok) mismatch("probe result", "an observation", outcome.failure.code);
  return outcome.result;
}

function matchingPr(
  observation: CodeHostProbeObservation,
  repo: CodeHostRepo,
  number: number,
  probe: CodeHostProbeName,
  head: GitObjectId,
  base: string,
  digest: string,
) {
  compare(observation.variant, "===", "present_matching", "pull request proof");
  compare(observation.targetId, "same", `${repo.owner}/${repo.name}#${number}`, "pull request target ID");
  compare(observation.evidence.prNumber, "same", number, "pull request number");
  compare(observation.evidence.probe, "same", probe, "pull request evidence kind");
  compare(observation.evidence.headSha, "same", head, "pull request evidence head");
  compare(observation.evidence.baseRef, "same", base, "pull request evidence base");
  compare(observation.evidence.representationDigest, "same", digest, "pull request evidence digest");
}

function matchingMerge(outcome: CodeHostProbeOutcome, baseSha: GitObjectId): GitObjectId {
  const observation = probeObservation(outcome);
  if (observation.variant !== "present_matching") unexpected();
  const { evidence } = observation;
  if (evidence.probe !== "pr_merged_at_sha") unexpected();
  if (evidence.merged !== true) unexpected();
  compare(GIT_OBJECT_ID, "test", evidence.mergeCommitSha, "evidence.mergeCommitSha");
  if (evidence.firstParentSha !== baseSha) unexpected();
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
  if (hit !== undefined) mismatch(what, "no secret value", "a configured secret");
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
  const write: typeof process.stdout.write = (
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ) => {
    record(chunk);
    const done = typeof encoding === "function" ? encoding : callback;
    if (done) queueMicrotask(done);
    return true;
  };
  process.stdout.write = write;
  process.stderr.write = write;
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

export function codeHostCases(open: () => Promise<ConformanceCodeHost>) {
  return codeHostFullCases().map(({ name, run }) => ({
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

export function codeHostFullCases() {
  return buildCases(false);
}

function buildCases(shared: boolean) {
  type Open = () => Promise<CodeHostFixture>;
  const cases: { name: string; run: (fresh: Open) => Promise<void> }[] = [];
  function add(name: string, run: (fresh: Open) => Promise<void>) {
    cases.push({ name, run });
  }
  function defineCases() {
    // Why: no delivery can claim that the repository or its executors are contained.
    add("manifest declares the four effect classes with reach floors, reach facts and settle times", async (fresh) => {
      const { host } = await fresh();
      const declarations = host.manifest();
      compare(
        declarations.map((d) => d.effectClass).sort(),
        "deep equal",
        [...CODE_HOST_EFFECT_CLASSES].sort(),
        "code host reply",
      );

      for (const decl of declarations) {
        if (decl.effectClass === "merge") {
          compare(decl.shipping, "same", true, "merge must declare shipping: true");
          compare(decl.tier, "same", "T3", "merge tier");
          compare(decl.caller_controlled, "deep equal", [], "decl.caller_controlled");
        } else {
          compare(decl.shipping, "same", false, `${decl.effectClass} shipping`);
          compare(decl.tier, "same", "T1", `${decl.effectClass} tier`);
          if (decl.effectClass === "git_push")
            compare(decl.caller_controlled, "deep equal", [], "decl.caller_controlled");
        }
        if (!Array.isArray(decl.caller_controlled)) unexpected();
        compare(new Set(decl.caller_controlled).size, "same", decl.caller_controlled.length, "code host reply");
        for (const field of decl.caller_controlled) compare(FIELD_IDENTIFIER, "test", field, "field");

        if (decl.reach_floor !== "outside") unexpected();
        compare(decl.live_facts, "deep equal", [], "decl.live_facts");
        if (decl.triggers_executor.probe !== "workflow_triggers_for_ref") unexpected();
        if (decl.triggers_executor.on_unknown !== "outside") unexpected();
        compare(decl.probe, "same", EXPECTED_PROBES[decl.effectClass], "decl.probe");
        compare(
          /^(never|[1-9][0-9]*(ms|s|m|h|d))$/,
          "test",
          decl.absenceAuthoritativeAfter,
          "decl.absenceAuthoritativeAfter",
        );
      }

      const first = declarations[0];
      if (!(first !== undefined)) unexpected();
      compare(host.manifest()[0]?.live_facts, "not same", first.live_facts, "manifest() must return fresh arrays");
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
        compare(SHA256_DIGEST, "test", first.digest, "first.digest");
        compare(first.digest, "same", second.digest, "CRLF and trailing line whitespace normalize deterministically");
        if (first.safe !== true) unexpected();
        compare(first.stripped, "deep equal", [], "first.stripped");

        const changedBase = okValue(
          host.render({
            destination,
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/x", base: "develop", title: "Add port", body: "Line one\nLine two\n" },
          }),
        );
        compare(changedBase.digest, "not same", first.digest, "changing base must change the representation digest");

        const changedHead = okValue(
          host.render({
            destination,
            proposerLabels: cleanLabels,
            payload: { kind: "pr", head: "feat/y", base: "main", title: "Add port", body: "Line one\nLine two\n" },
          }),
        );
        compare(changedHead.digest, "not same", first.digest, "changing head must change the representation digest");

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
          unexpected();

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
          unexpected();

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
          unexpected();

        compare(
          errValue(
            host.render({
              destination: { ...destination, targetRef: `${repo.owner}/${repo.name}` },
              proposerLabels: cleanLabels,
              payload: { kind: "pr", head: "feat/x", base: "main", title: "t", body: "b" },
            }),
          ).kind,
          "same",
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
        if (spoofed.kind !== "policy_violation") unexpected();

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
        compare(sanitized.body.includes("evil.example"), "same", false, "remote URL survived sanitization");
        compare(sanitized.body.includes("<img"), "same", false, "code host reply");
        if (!(sanitized.stripped.length > 0)) unexpected();
        compare(SHA256_DIGEST, "test", sanitized.digest, "sanitized.digest");
      },
    );

    // Why: git push is an external mutation that must preserve exact object IDs (including 64-hex SHA-256), reject stale leases before mutating, and report an absence before creation, as a proof only when the class declares a settle time.
    add(
      "pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and absence before creation",
      async (fresh) => {
        const { host, repo, mirrorPath, baseSha, nextSha, secondSha, thirdSha } = await fresh();
        compare(
          new Set([baseSha, nextSha, secondSha, thirdSha]).size,
          "same",
          4,
          "ConformanceCodeHost must supply four distinct SHAs",
        );

        for (const badBranch of ["", "-flag", "refs/heads/feat", "a..b", "topic.lock"]) {
          compare(
            errValue(
              await host.pushBranch({
                repo,
                mirrorPath,
                branch: badBranch,
                headSha: nextSha,
                expectedOldSha: null,
              }),
            ).kind,
            "same",
            "invalid_spec",
            `branch ${badBranch}`,
          );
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
          unexpected();

        const absent = probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }));
        if (absent.variant !== "absent") unexpected();
        if (absent.variant === "absent")
          compare(absent.authoritative, "same", settles(host, "git_push"), "absent.authoritative");

        const created = okValue(
          await host.pushBranch({
            repo,
            mirrorPath,
            branch: "feat/new-branch",
            headSha: nextSha,
            expectedOldSha: null,
          }),
        );
        compare(created, "deep equal", { branch: "feat/new-branch", headSha: nextSha, previousSha: null }, "created");

        const matching = probeObservation(
          await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha }),
        );
        if (matching.variant !== "present_matching") unexpected();

        const conflicting = probeObservation(
          await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha }),
        );
        if (conflicting.variant !== "present_conflicting") unexpected();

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
          unexpected(`unexpected stale kind: ${stale.kind}`);
        compare(
          probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: nextSha })).variant,
          "same",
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
        compare(
          advanced,
          "deep equal",
          { branch: "feat/new-branch", headSha: secondSha, previousSha: nextSha },
          "advanced",
        );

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
          unexpected(`unexpected stale non-null lease kind: ${staleNonNull.kind}`);
        compare(
          probeObservation(await host.probeRef({ repo, branch: "feat/new-branch", expectedSha: secondSha })).variant,
          "same",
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
        compare(left.ok, "not same", right.ok, "exactly one push may consume the lease");
        const winner = left.ok ? secondSha : thirdSha;
        compare(
          okValue(left.ok ? left : right),
          "deep equal",
          { branch, headSha: winner, previousSha: nextSha },
          "code host reply",
        );
        const loser = errValue(left.ok ? right : left);
        if (!(loser.kind === "precondition_failed" || loser.kind === "conflict")) unexpected();
        if (probeObservation(await host.probeRef({ repo, branch, expectedSha: winner })).variant !== "present_matching")
          unexpected();
      },
    );

    // Why: exploratory proof-of-concept work must stay confined to poc/* branches, never open PRs to protected branches, and never merge.
    add(
      "exploratory poc/* guards enforce the branch prefix for pushes and refuse opening or updating a PR to the default branch",
      async (fresh) => {
        const { host, repo, mirrorPath, nextSha } = await fresh();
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
          unexpected();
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
          unexpected();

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
          unexpected();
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
          unexpected();
      },
    );

    // Why: PR creation and re-ship updates bind to rendered digests, head revisions, previous remote digests and stable operation IDs, reject ambiguous historical matches, and flag out-of-band drift via probePr.
    add(
      shared
        ? "openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs"
        : "openPr, updatePr and probePr bind rendered digests, previous revisions and operation IDs, and reject ambiguous history",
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
        if (absentPr.variant !== "absent") unexpected();
        if (absentPr.variant === "absent")
          compare(absentPr.authoritative, "same", settles(host, "open_pr"), "absentPr.authoritative");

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
          unexpected();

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
        if (!(wrongDigest.kind === "precondition_failed" || wrongDigest.kind === "invalid_spec")) unexpected();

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
        if (opened.head !== head) unexpected();
        if (opened.headSha !== nextSha) unexpected();
        if (opened.base !== base) unexpected();
        compare(opened.representationDigest, "same", renderedV1.digest, "opened.representationDigest");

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
        if (reconciled.variant !== "present_matching") unexpected();
        if (reconciled.variant === "present_matching") {
          compare(reconciled.evidence.prNumber, "same", opened.prNumber, "reconciled.evidence.prNumber");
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
          unexpected(`updatePr with stale expectedHeadSha must fail, got ${wrongUpdateHead.kind}`);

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
          unexpected(`updatePr with wrong expectedRepresentationDigest must fail, got ${wrongUpdateDigest.kind}`);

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
          unexpected(
            `updatePr must refuse when remote PR diverged from expectedPreviousRepresentationDigest, got ${overwroteHuman.kind}`,
          );
        const { pr_state } = okValue(
          await host.liveFacts({ repo, branch: head, effectClass: "update_pr", prNumber: opened.prNumber }),
        );
        if (pr_state.status !== "known") unexpected();
        compare(
          pr_state.pr.body,
          "same",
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
        compare(updated.representationDigest, "same", renderedV2.digest, "updated.representationDigest");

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
        compare(
          staleHeadProbe.variant,
          "same",
          "present_conflicting",
          "probePr must report present_conflicting when expectedHeadSha differs even if digest matches",
        );
        if (staleHeadProbe.variant === "present_conflicting") {
          if (!staleHeadProbe.difference.mismatches.some((m) => m.field === "headSha")) unexpected();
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
        if (drifted.variant !== "present_conflicting") unexpected();
        if (drifted.variant === "present_conflicting") {
          if (!drifted.difference.mismatches.some((m) => m.field === "representationDigest")) unexpected();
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

        if (shared) {
          const bound = {
            repo,
            prNumber: opened.prNumber,
            head,
            base,
            expectedHeadSha: secondSha,
            expectedRepresentationDigest: renderedV2.digest,
          };
          const rightOperation = probeObservation(await host.probePr({ ...bound, operationId: "op-lifecycle-1" }));
          matchingPr(rightOperation, repo, opened.prNumber, "pr_exists_matching", secondSha, base, renderedV2.digest);
          const wrongOperation = probeObservation(await host.probePr({ ...bound, operationId: "op-different" }));
          compare(wrongOperation.variant, "===", "present_conflicting", "probePr with mismatched operation ID");
          compare(
            wrongOperation.difference.mismatches.some((entry) => entry.field === "operationId"),
            "same",
            true,
            "operation ID conflict evidence",
          );
          return;
        }

        // GitHub permits distinct historical pull requests with the same head, base and text.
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
        compare(secondOpened.prNumber, "not same", opened.prNumber, "secondOpened.prNumber");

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
        if (secondByOp.variant !== "present_matching") unexpected();
        if (secondByOp.variant === "present_matching") {
          compare(secondByOp.evidence.prNumber, "same", secondOpened.prNumber, "secondByOp.evidence.prNumber");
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
        if (secondByBoth.variant !== "present_matching") unexpected();
        if (secondByBoth.variant === "present_matching") {
          compare(secondByBoth.evidence.prNumber, "same", secondOpened.prNumber, "secondByBoth.evidence.prNumber");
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
        compare(
          mismatchedIdentifiers.variant,
          "same",
          "present_conflicting",
          "probePr must require supplied prNumber and operationId to agree",
        );
        if (mismatchedIdentifiers.variant === "present_conflicting") {
          if (!mismatchedIdentifiers.difference.mismatches.some((m) => m.field === "operationId")) unexpected();
        }

        const ambiguousHistorical = await host.probePr({
          repo,
          head,
          base,
          expectedHeadSha: secondSha,
          expectedRepresentationDigest: renderedV2.digest,
        });
        if (ambiguousHistorical.ok) {
          compare(
            ambiguousHistorical.result.variant,
            "not same",
            "present_matching",
            "probePr without prNumber or operationId must reject ambiguous historical matches",
          );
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
        if (stillSingleByOp.variant !== "present_matching") unexpected();
        if (stillSingleByOp.variant === "present_matching") {
          compare(
            stillSingleByOp.evidence.prNumber,
            "same",
            secondOpened.prNumber,
            "stillSingleByOp.evidence.prNumber",
          );
        }
      },
    );

    // Why: superseding a request closes only the observed head and posts one explanation.
    add("closePr checks the head and state before closing and adding one comment", async (fresh) => {
      const { host, repo, mirrorPath, nextSha, secondSha, mutateRemotePr, observePr } = await fresh();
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
        const before = (await observePr(prNumber)).comments;
        if (merged) {
          await mutateRemotePr(prNumber, { merged: true });
        } else {
          okValue(
            await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }),
          );
          const moved = errValue(await host.closePr(request));
          if (!(moved.kind === "precondition_failed" && moved.reason === HEAD_SHA_MOVED)) unexpected();
          if ((await observePr(prNumber)).state !== "open") unexpected();
          compare((await observePr(prNumber)).comments, "deep equal", before, "code host reply");

          request.expectedHeadSha = secondSha;
          okValue(await host.closePr(request));
          if ((await observePr(prNumber)).state !== "closed") unexpected();
          if (
            probeObservation(await host.probeRef({ repo, branch: head, expectedSha: secondSha })).variant !==
            "present_matching"
          )
            unexpected();
        }
        const closed = errValue(await host.closePr(request));
        if (!(closed.kind === "precondition_failed" && closed.reason === PR_NOT_OPEN)) unexpected();
        if ((await observePr(prNumber)).merged !== merged) unexpected();
        const comments = (await observePr(prNumber)).comments;
        compare(comments.length, "same", before.length + (merged ? 0 : 1), "comments.length");
        compare(comments.filter(({ body }) => body === comment).length, "same", merged ? 0 : 1, "code host reply");
      }
    });

    // Why: dispatch binds the exact approved head and only a matching commit and base prove delivery.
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
        if (!["conflict", "precondition_failed"].includes(errValue(await host.mergePr(request)).kind)) unexpected();

        okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }));
        const staleHead = { ...approval, expectedHeadSha: nextSha };
        const staleHeadMerge = errValue(await host.mergePr({ ...request, expectedHeadSha: nextSha }));
        if (!(staleHeadMerge.kind === "precondition_failed" || staleHeadMerge.kind === "conflict"))
          unexpected(`mergePr with stale head after push must fail, got ${staleHeadMerge.kind}`);
        compare(
          probeObservation(await host.probeMerge(staleHead)).variant,
          "not same",
          "present_matching",
          "code host reply",
        );

        if (
          errValue(
            await host.mergePr({ ...request, commitMessage: "Ship feature\n\nCo-authored-by: Bot <bot@example.com>" }),
          ).kind !== "policy_violation"
        )
          unexpected();
        if (errValue(await host.mergePr({ ...request, pocRefDetected: true })).kind !== "policy_violation")
          unexpected();

        await mutateRemotePr(pr.prNumber, { body: "Mutated right before merge" });
        compare(
          probeObservation(await host.probeMerge(approval)).variant,
          "not same",
          "present_matching",
          "code host reply",
        );

        await mutateRemotePr(pr.prNumber, { body: rendered.body });
        okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: nextSha, expectedOldSha: baseSha }));
        compare(await getMergeMutationCount(), "same", 0, "refused merges must leave the remote untouched");

        const renewed = { ...approval, expectedBaseSha: nextSha };
        const merged = okValue(await host.mergePr(request));
        if (merged.merged !== true) unexpected();
        compare(await getMergeMutationCount(), "same", 1, "code host reply");
        compare(
          matchingMerge(await host.probeMerge(renewed), nextSha),
          "same",
          merged.mergeCommitSha,
          "code host reply",
        );

        for (const [field, patch] of [
          ["headSha", { expectedHeadSha: nextSha }],
          ["baseSha", { expectedBaseSha: thirdSha }],
        ] as const) {
          const conflict = probeObservation(await host.probeMerge({ ...renewed, ...patch }));
          if (conflict.variant !== "present_conflicting") unexpected();
          if (!conflict.difference.mismatches.some((m) => m.field === field)) unexpected();
        }

        for (const missing of ["mergeCommitSha", "firstParentSha"] as const) {
          await mutateRemotePr(pr.prNumber, { [missing]: null });
          const outcome = await host.probeMerge(renewed);
          if (!(!outcome.ok || outcome.result.variant !== "present_matching"))
            unexpected(`missing ${missing} cannot prove a merge`);
          await mutateRemotePr(pr.prNumber, {
            [missing]: missing === "firstParentSha" ? nextSha : merged.mergeCommitSha,
          });
        }
        await mutateRemotePr(pr.prNumber, { firstParentSha: thirdSha });
        const conflict = probeObservation(await host.probeMerge(renewed));
        compare(
          conflict.variant,
          "same",
          "present_conflicting",
          "a different first parent conflicts with the approved base",
        );
        if (conflict.variant !== "present_conflicting" || conflict.evidence.firstParentSha !== thirdSha) unexpected();
        compare(
          conflict.difference.mismatches.find((m) => m.field === "firstParentSha"),
          "deep equal",
          {
            field: "firstParentSha",
            expected: nextSha,
            actual: thirdSha,
          },
          "code host reply",
        );

        await mutateRemotePr(pr.prNumber, {
          firstParentSha: nextSha,
          title: "Title edited during merge TOCTOU window",
        });
        if (probeObservation(await host.probeMerge(renewed)).variant !== "present_conflicting") unexpected();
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
          getPushMutationCount,
          injectNextProbeFailure,
          injectNextWriteTimeout,
        } = await fresh();
        const base = repo.defaultBranch ?? "main";
        const branch = "feat/uncertain-outcomes";

        await injectNextProbeFailure("timeout");
        const failedRefProbe = await host.probeRef({ repo, branch, expectedSha: nextSha });
        compare(failedRefProbe.ok, "same", false, "timeout on probeRef must return failure, never absent");
        if (!failedRefProbe.ok) {
          if (failedRefProbe.failure.code !== "timeout") unexpected();
          if (typeof failedRefProbe.failure.retryable !== "boolean") unexpected();
          if (!(failedRefProbe.failure.reason.length > 0)) unexpected();
        }

        const pushesBefore = await getPushMutationCount();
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
          unexpected(`post-dispatch push timeout must return an uncertain error, got ${uncertainPush.kind}`);
        const reconciledPush = probeObservation(await host.probeRef({ repo, branch, expectedSha: nextSha }));
        compare(
          reconciledPush.variant,
          "===",
          "present_matching",
          "probeRef must reconcile a committed push whose response timed out",
        );
        compare(reconciledPush.targetId, "same", `refs/heads/${branch}`, "push target ID");
        compare(reconciledPush.evidence.probe, "same", "ref_equals_sha", "push evidence kind");
        compare(reconciledPush.evidence.branch, "same", branch, "push evidence branch");
        compare(reconciledPush.evidence.headSha, "same", nextSha, "push evidence head");
        compare(await getPushMutationCount(), "same", pushesBefore + 1, "remote pushes after a lost reply");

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
        compare(failedPrProbe.ok, "same", false, "upstream failure on probePr must return failure, never absent");
        if (!failedPrProbe.ok) {
          if (failedPrProbe.failure.code !== "upstream_unavailable") unexpected();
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
          unexpected(`post-dispatch openPr timeout must return an uncertain error, got ${uncertainOpen.kind}`);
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
        if (reconciledPr.variant !== "present_matching") unexpected();
        const prNumber = reconciledPr.evidence.prNumber;
        if (!(prNumber !== undefined)) unexpected();
        matchingPr(reconciledPr, repo, prNumber, "pr_exists_matching", nextSha, base, rendered.digest);

        const renderedV2 = okValue(
          host.render({
            destination: sampleDestination(repo, "update_pr"),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: { kind: "pr", head: branch, base, title: "Uncertain PR v2", body: "Reconcile updated digest" },
          }),
        );
        compare(renderedV2.digest, "not same", rendered.digest, "renderedV2.digest");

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
          unexpected(`post-dispatch updatePr timeout must return an uncertain error, got ${uncertainUpdate.kind}`);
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
        compare(
          reconciledUpdate.variant,
          "same",
          "present_matching",
          "probePr must reconcile a committed updatePr whose response timed out",
        );
        compare(
          reconciledUpdate.evidence.representationDigest,
          "same",
          renderedV2.digest,
          "reconciledUpdate.evidence.representationDigest",
        );
        matchingPr(reconciledUpdate, repo, prNumber, "pr_matches_digest", nextSha, base, renderedV2.digest);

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
        compare(failedMergeProbe.ok, "same", false, "timeout on probeMerge must return failure, never absent");
        if (failedMergeProbe.ok || failedMergeProbe.failure.code !== "timeout") unexpected();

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
          unexpected(`post-dispatch mergePr timeout must return an uncertain error, got ${uncertainMerge.kind}`);
        const reconciledMerge = await host.probeMerge(approval);
        matchingMerge(reconciledMerge, baseSha);
        if (shared)
          matchingPr(
            probeObservation(reconciledMerge),
            repo,
            prNumber,
            "pr_merged_at_sha",
            nextSha,
            base,
            renderedV2.digest,
          );
        compare(await getMergeMutationCount(), "same", 1, "a lost response needs only one merge and its proof");
      },
    );

    // Why: final checks require uncached live facts reflecting fresh ref/check/PR state, and unproven edit authorship must stay unknown so untrusted text is never promoted to owner-authored.
    add(
      "liveFacts returns fresh ref, check and pull request state when a caller repeats the same repository observation",
      async (fresh) => {
        const { host, repo, mirrorPath, nextSha, secondSha, setChecksOnSha, mutateRemotePr, gaps } = await fresh();
        const checksAbsent = shared && gaps?.hostChecks;
        const base = repo.defaultBranch ?? "main";
        const branch = "feat/live-facts";

        const beforePush = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch, baseBranch: base }));
        if (beforePush.ref_state.status === "known") {
          if (beforePush.ref_state.state !== "absent") unexpected();
        } else {
          if (beforePush.ref_state.status !== "unknown") unexpected();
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
        compare(
          afterOpen.ref_state,
          "deep equal",
          { status: "known", state: "present", sha: nextSha },
          "afterOpen.ref_state",
        );
        if (afterOpen.checks_on_head.status !== "known") unexpected();
        if (afterOpen.checks_on_head.status === "known") {
          compare(
            afterOpen.checks_on_head.checks.overall,
            "same",
            checksAbsent ? "none" : "green",
            "checks after success",
          );
        }
        if (afterOpen.pr_state.status !== "known") unexpected();
        if (afterOpen.pr_state.status === "known") {
          compare(afterOpen.pr_state.pr.prNumber, "same", pr.prNumber, "afterOpen.pr_state.pr.prNumber");
          compare(
            afterOpen.pr_state.pr.representationDigest,
            "same",
            rendered.digest,
            "afterOpen.pr_state.pr.representationDigest",
          );
        }

        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: secondSha, expectedOldSha: nextSha }));
        await setChecksOnSha(nextSha, [
          { name: "ci-ok", kind: "check_run", status: "completed", conclusion: "failure" },
        ]);
        await mutateRemotePr(pr.prNumber, { body: "Mutated after initial liveFacts snapshot" });

        const afterMutation = okValue(await host.liveFacts(mergeFactsTarget));
        compare(
          afterMutation.ref_state,
          "deep equal",
          { status: "known", state: "present", sha: secondSha },
          "replaying liveFacts with identical arguments must reflect fresh ref state without caching",
        );
        if (afterMutation.checks_on_head.status !== "known") unexpected();
        if (afterMutation.checks_on_head.status === "known") {
          compare(
            afterMutation.checks_on_head.checks.overall,
            "same",
            checksAbsent ? "none" : "failed",
            "replaying liveFacts with identical arguments must reflect fresh check state without caching",
          );
        }
        if (afterMutation.pr_state.status !== "known") unexpected();
        if (afterMutation.pr_state.status === "known") {
          compare(
            afterMutation.pr_state.pr.representationDigest,
            "not same",
            rendered.digest,
            "replaying liveFacts with identical arguments must reflect fresh PR state without caching",
          );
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
        if (unpushed.headIncludesBase.status !== "unknown") unexpected();

        okValue(await host.pushBranch({ repo, mirrorPath, branch, headSha: nextSha, expectedOldSha: null }));
        const includesInitial = okValue(
          await host.liveFacts({ repo, effectClass: "merge", branch, baseBranch: base, headSha: nextSha }),
        );
        compare(
          includesInitial.headIncludesBase,
          "deep equal",
          {
            status: "known",
            headSha: nextSha,
            baseBranch: base,
            baseSha,
            includesBase: true,
          },
          "includesInitial.headIncludesBase",
        );

        okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: thirdSha, expectedOldSha: baseSha }));
        const afterBaseMoved = okValue(
          await host.liveFacts({ repo, effectClass: "merge", branch, baseBranch: base, headSha: nextSha }),
        );
        compare(
          afterBaseMoved.headIncludesBase,
          "deep equal",
          {
            status: "known",
            headSha: nextSha,
            baseBranch: base,
            baseSha: thirdSha,
            includesBase: false,
          },
          "afterBaseMoved.headIncludesBase",
        );
        compare(
          includesInitial.base_ref,
          "deep equal",
          { status: "known", state: "present", sha: baseSha },
          "includesInitial.base_ref",
        );
        compare(
          afterBaseMoved.base_ref,
          "deep equal",
          { status: "known", state: "present", sha: thirdSha },
          "afterBaseMoved.base_ref",
        );
      },
    );

    // Why: credentials and tokens must never leak as UTF-8, hex or base64 into logs, stdio, receipts, probe observations or error reasons across any operation.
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
        setChecksOnSha,
        injectNextProbeFailure,
        injectNextWriteTimeout,
      } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const leaks = (shared ? [CHECK_CANARY, ...canarySecrets] : canarySecrets).flatMap(secretForms);
      if (!(leaks.length > 0))
        unexpected("ConformanceCodeHost.canarySecrets must supply at least one 8+ byte canary secret");

      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(host.manifest());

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
        if (staleLease.ok !== false) unexpected();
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
          if (refProbeFailure.ok !== false) unexpected();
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
          if (prProbeFailure.ok !== false) unexpected();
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
          if (mergeProbeFailure.ok !== false) unexpected();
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
        if (pushTimeout.ok !== false) unexpected();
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
        if (openTimeout.ok !== false) unexpected();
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
        if (!(timeoutPrNumber !== undefined)) unexpected();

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
        if (updateTimeout.ok !== false) unexpected();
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
        if (mergeTimeout.ok !== false) unexpected();
        seen.push(mergeTimeout);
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

/** Product cases run with a fresh in-memory stand-in for every case. */
export function codeHostSharedCases(open: OpenCodeHost, reportGaps: (names: readonly string[]) => void) {
  let declared: CodeHostGaps | undefined;
  const define = (name: string, run: (fresh: () => Promise<CodeHostStandIn>) => Promise<void>) => ({
    name,
    async run() {
      const fixture = await open(CHECK_CANARY);
      const leaks = [CHECK_CANARY, ...fixture.canarySecrets].flatMap(secretForms);
      try {
        try {
          const gaps = fixture.gaps ?? {};
          if (typeof gaps !== "object" || Array.isArray(gaps))
            mismatch("stand-in gaps", "an object of tool gaps", gaps);
          for (const [key, value] of Object.entries(gaps)) {
            if (!GAP_NAMES.includes(key) || value !== true)
              mismatch("stand-in gap", "one of the four supported declarations with value true", key);
          }
          if (declared === undefined) {
            declared = structuredClone(gaps);
            reportGaps(Object.keys(gaps).sort());
          } else compare(gaps, "deep equal", declared, "stand-in gap declaration across cases");
          await run(async () => fixture);
        } finally {
          await fixture.dispose();
        }
      } catch (error) {
        for (const rendering of renderings(error)) assertNoLeak(rendering, leaks, "case failure");
        throw error;
      }
    },
  });
  return [
    ...buildCases(true).map(({ name, run }) => define(name, run)),

    // Why: setup and the worker need the freshly fetched commit, and a failed fetch cannot reuse an old revision.
    define("mirrorRepository reports the fetched revision and fails on a missing branch", async (fresh) => {
      const { host, repo, mirrorPath: path, baseSha, nextSha, setRemoteRef } = await fresh();
      const branch = repo.defaultBranch ?? "main";
      const request = { repo, path, branch };
      compare(okValue(await host.mirrorRepository(request)).revision, "same", baseSha, "first fetch revision");
      await setRemoteRef(branch, nextSha);
      compare(okValue(await host.mirrorRepository(request)).revision, "same", nextSha, "fresh fetch revision");
      await setRemoteRef(branch, null);
      compare((await host.mirrorRepository(request)).ok, "same", false, "fetch of a missing branch");
    }),

    // Why: the broker and main verification bind checks to a commit, and log disclosure needs honest visibility.
    define("host checks, branch protection and visibility give evidence or the declared gap answer", async (fresh) => {
      const { host, repo, baseSha, nextSha, gaps = {}, setChecksOnSha } = await fresh();
      const branch = repo.defaultBranch ?? "main";
      if (!gaps.hostChecks) {
        await setChecksOnSha(nextSha, [
          { name: "build", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
      }
      const target = { repo, branch, headSha: nextSha, effectClass: "merge", requiredChecks: ["build"] } as const;
      const checked = okValue(await host.getChecks(repo, nextSha, target.requiredChecks, branch));
      const facts = await host.liveFacts(target);
      checkFacts(facts, gaps);
      const liveChecks = okValue(facts).checks_on_head;
      if (gaps.hostChecks) {
        compare(checked, "deep equal", noChecks(nextSha), "getChecks with no host checks");
        compare(
          liveChecks,
          "deep equal",
          { status: "known", checks: noChecks(nextSha) },
          "live facts with no host checks",
        );
        compare(
          okValue(await host.getChecks(repo, baseSha)),
          "deep equal",
          noChecks(baseSha),
          "getChecks on another commit",
        );
      } else {
        compare(checked.headSha, "same", nextSha, "checks head");
        compare(checked.overall, "same", "green", "check passing on the requested commit");
        compare(
          okValue(await host.getChecks(repo, baseSha, ["build"], branch)).overall,
          "not same",
          "green",
          "checks cannot use another commit's success",
        );
        compare(
          okValue(await host.getChecks(repo, nextSha, ["other"], branch)).overall,
          "not same",
          "green",
          "missing required check",
        );
      }
    }),

    // Why: even a direct merge needs a fresh pull request and base from readQueue before it can dispatch.
    define("readQueue reports the current merge target and honors the queue declaration", async (fresh) => {
      const { host, repo, mirrorPath, baseSha, nextSha, secondSha, thirdSha, gaps, mutateRemotePr, setChecksOnSha } =
        await fresh();
      const base = repo.defaultBranch ?? "main";
      const head = "feat/queue";
      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: nextSha, expectedOldSha: null }));
      const rendered = okValue(
        host.render({
          destination: sampleDestination(repo),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Queue target", body: "" },
        }),
      );
      const pr = okValue(
        await host.openPr({
          repo,
          head,
          base,
          title: rendered.title,
          body: rendered.body,
          operationId: "op-queue",
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: rendered.digest,
        }),
      );
      const request = { repo, prNumber: pr.prNumber };
      const target = okValue(await host.readQueue(request));
      compare(target.enabled, "same", !gaps?.mergeQueue, "queue enabled");
      compare(target.pr.prNumber, "same", pr.prNumber, "queue pull request");
      compare(target.pr.headSha, "same", nextSha, "queue pull request head");
      compare(target.pr.representationDigest, "same", rendered.digest, "queue pull request digest");
      compare(target.baseTip, "same", baseSha, "queue base tip");
      compare(target.current.status, "same", "not_queued", "queue status before entry");
      compare(target.current.headSha, "same", nextSha, "queue status head");
      compare(target.current.baseRef, "same", base, "queue status base");
      compare(
        typeof target.pullRequestId === "string" && target.pullRequestId.length > 0,
        "same",
        true,
        "queue pull request ID",
      );
      const enqueue = { repo, pullRequestId: target.pullRequestId, expectedHeadSha: nextSha, headRef: head };
      if (gaps?.mergeQueue) {
        compare(errValue(await host.enqueuePr(enqueue)).kind, "same", "unsupported", "enqueue without a queue");
        compare(
          errValue(await host.dequeuePr({ ...request, entryId: "no-entry" })).kind,
          "same",
          "unsupported",
          "dequeue without a queue",
        );
      } else {
        await setChecksOnSha(nextSha, [
          { name: "build", kind: "check_run", status: "completed", conclusion: "success" },
        ]);
        const entry = okValue(await host.enqueuePr(enqueue));
        compare(entry.headSha, "same", nextSha, "queued head");
        const queued = okValue(await host.readQueue(request)).current;
        compare(queued.status, "===", "waiting", "queue status after entry");
        compare(queued.entry.id, "same", entry.id, "queue entry");
        okValue(await host.dequeuePr({ ...request, entryId: entry.id }));
        compare(
          okValue(await host.readQueue(request)).current.status,
          "not same",
          "waiting",
          "queue status after removal",
        );
      }
      okValue(await host.pushBranch({ repo, mirrorPath, branch: base, headSha: secondSha, expectedOldSha: baseSha }));
      compare(okValue(await host.readQueue(request)).baseTip, "same", secondSha, "fresh queue base tip");
      if (gaps?.mergeQueue) {
        okValue(await host.closePr({ ...request, expectedHeadSha: nextSha, comment: "Closed for review" }));
        const closed = okValue(await host.readQueue(request));
        compare(closed.enabled, "same", false, "queue enabled after close");
        compare(closed.current.status, "same", "closed", "queue status after close");
        await mutateRemotePr(pr.prNumber, { merged: true, mergeCommitSha: thirdSha, firstParentSha: secondSha });
        const merged = okValue(await host.readQueue(request));
        compare(merged.enabled, "same", false, "queue enabled after merge");
        compare(merged.current.status, "===", "merged", "queue status after merge");
        compare(merged.current.mergeCommitSha, "same", thirdSha, "queue merge commit");
      }
    }),
  ];
}
