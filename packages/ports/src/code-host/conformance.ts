// The code-host conformance suite. A connector's test file calls `codeHostConformance`
// with a factory for a fresh harness; every case exercises the connector through the port.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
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
  type GitObjectId,
  type ProposerLabels,
  SHA256_DIGEST,
} from "./index.ts";

/** A fresh, isolated code-host connector harness for one conformance case. */
export interface ConformanceCodeHost {
  readonly host: CodeHost;
  readonly repo: CodeHostRepo;
  readonly mirrorPath: string;
  readonly baseSha: GitObjectId;
  readonly nextSha: GitObjectId;
  readonly secondSha: GitObjectId;
  /**
   * Secret values configured inside the connector (such as private key material, installation token,
   * and webhook secret). Conformance checks that none ever appears in output, receipts, probes or errors.
   */
  readonly canarySecrets: readonly (string | Uint8Array)[];
  readonly signWebhook: (rawBody: Uint8Array | string) => string;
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
      readonly mergeCommitSha?: GitObjectId;
    },
  ) => Promise<void>;
  readonly setPocProtection: (state: {
    readonly requiredCheckOnDefaultBranch: string | null;
    readonly appCanBypass: boolean;
    readonly guardWorkflowOnDefaultBranch: boolean;
  }) => Promise<void>;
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
    connectorInstanceId: "github-main",
    targetRef: `${repo.owner}/${repo.name}`,
    audience: "aud-project-1",
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-12-22T12:00:00.000Z",
  };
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
        capabilities.authKind === "github_app" || capabilities.authKind === "service_account",
        `unexpected authKind: ${capabilities.authKind}`,
      );
      assert.equal(capabilities.supportsSha256Repos, true);
      assert.equal(capabilities.supportsBranchProtectionCheck, true);
      assert.equal(typeof capabilities.supportsPerRevisionEditAuthorship, "boolean");

      const health = await host.health(repo);
      assert.equal(health.status, "ok");
    });

    // Why: the broker and policy engine rely on the connector manifest for reach floors, shipping flags, reach live facts and non-authoritative absence; any weakened floor or unknown reach-fact name breaks authorization.
    test("manifest declares the four effect classes with reach floors, reach facts and non-authoritative absence", async () => {
      const { host } = await fresh();
      const declarations = host.manifest();
      assert.deepEqual(declarations.map((d) => d.effectClass).sort(), [...CODE_HOST_EFFECT_CLASSES].sort());

      for (const decl of declarations) {
        if (decl.effectClass === "merge") {
          assert.equal(decl.reach_floor, "project_active", "merge reach_floor must be project_active");
          assert.equal(decl.shipping, true, "merge must declare shipping: true");
          assert.ok(decl.tier === "T2" || decl.tier === "T3", `merge tier must be T2 or T3, got ${decl.tier}`);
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
        assert.equal(decl.absenceAuthoritativeAfter, "never");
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

    // Why: git push is an external mutation that must preserve exact object IDs (including 64-hex SHA-256), reject stale leases before mutating, and report non-authoritative absence before creation.
    test("pushBranch and probeRef enforce atomic compare-and-swap leases, safe ref/SHA grammars, and non-authoritative absence", async () => {
      const { host, repo, mirrorPath, nextSha, secondSha } = await fresh();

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
      if (absent.variant === "absent") assert.equal(absent.authoritative, false);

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

    // Why: PR creation and re-ship updates bind to the rendered representation digest, map duplicate openPr to ambiguous for reconciliation, and detect out-of-band title/body/head drift via probePr.
    test("openPr, updatePr and probePr bind rendered digests, route existing PRs to reconciliation, and flag out-of-band drift", async () => {
      const { host, repo, mirrorPath, nextSha, secondSha, mutateRemotePr } = await fresh();
      const base = repo.defaultBranch ?? "main";
      const head = "feat/pr-lifecycle";

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: nextSha, expectedOldSha: null }));

      const absentPr = probeObservation(
        await host.probePr({
          repo,
          head,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: `sha256:${"0".repeat(64)}`,
        }),
      );
      assert.equal(absentPr.variant, "absent");
      if (absentPr.variant === "absent") assert.equal(absentPr.authoritative, false);

      const renderedV1 = okValue(
        host.render({
          destination: sampleDestination(repo, "open_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Initial PR", body: "First revision" },
        }),
      );

      const wrongDigest = errValue(
        await host.openPr({
          repo,
          head,
          expectedHeadSha: nextSha,
          base,
          title: renderedV1.title,
          body: renderedV1.body,
          expectedRepresentationDigest: `sha256:${"f".repeat(64)}`,
        }),
      );
      assert.ok(wrongDigest.kind === "precondition_failed" || wrongDigest.kind === "invalid_spec");

      const opened = okValue(
        await host.openPr({
          repo,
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
          head,
          base,
          expectedHeadSha: nextSha,
          expectedRepresentationDigest: renderedV1.digest,
        }),
      );
      assert.equal(reconciled.variant, "present_matching");

      okValue(await host.pushBranch({ repo, mirrorPath, branch: head, headSha: secondSha, expectedOldSha: nextSha }));
      const renderedV2 = okValue(
        host.render({
          destination: sampleDestination(repo, "update_pr"),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: { kind: "pr", head, base, title: "Updated PR", body: "Second revision" },
        }),
      );
      const updated = okValue(
        await host.updatePr({
          repo,
          prNumber: opened.prNumber,
          head,
          expectedHeadSha: secondSha,
          base,
          title: renderedV2.title,
          body: renderedV2.body,
          expectedRepresentationDigest: renderedV2.digest,
        }),
      );
      assert.equal(updated.representationDigest, renderedV2.digest);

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
    });

    // Why: merging is a shipping effect; any co-author trailer, exploratory policy flag, non-green head check, or pre-merge PR body/base drift must block dispatch, and post-merge TOCTOU drift must surface as present_conflicting.
    test("mergePr enforces co-author refusal, green head checks and PR representation/base integrity, and probeMerge detects post-merge drift", async () => {
      const { host, repo, mirrorPath, baseSha, nextSha, secondSha, setChecksOnSha, mutateRemotePr } = await fresh();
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
          head,
          expectedHeadSha: nextSha,
          base,
          title: rendered.title,
          body: rendered.body,
          expectedRepresentationDigest: rendered.digest,
        }),
      );

      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" }]);

      assert.equal(
        errValue(
          await host.mergePr({
            repo,
            prNumber: pr.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: rendered.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
            commitMessage: "Ship feature\n\nCo-authored-by: Bot <bot@example.com>",
          }),
        ).kind,
        "policy_violation",
      );

      assert.equal(
        errValue(
          await host.mergePr({
            repo,
            prNumber: pr.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: rendered.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
            pocRefDetected: true,
          }),
        ).kind,
        "policy_violation",
      );

      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "failure" }]);
      assert.equal(
        errValue(
          await host.mergePr({
            repo,
            prNumber: pr.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: rendered.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        ).kind,
        "precondition_failed",
      );

      await setChecksOnSha(nextSha, [{ name: "ci-ok", kind: "check_run", status: "completed", conclusion: "success" }]);
      await mutateRemotePr(pr.prNumber, { body: "Mutated right before merge" });
      assert.equal(
        errValue(
          await host.mergePr({
            repo,
            prNumber: pr.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: rendered.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        ).kind,
        "precondition_failed",
      );

      const unmergedProbe = probeObservation(
        await host.probeMerge({
          repo,
          prNumber: pr.prNumber,
          expectedHeadSha: nextSha,
          expectedBaseRef: base,
          expectedBaseSha: baseSha,
          expectedPrRepresentationDigest: rendered.digest,
        }),
      );
      assert.notEqual(unmergedProbe.variant, "present_matching");

      await mutateRemotePr(pr.prNumber, { body: rendered.body });
      assert.equal(
        errValue(
          await host.mergePr({
            repo,
            prNumber: pr.prNumber,
            expectedHeadSha: nextSha,
            expectedBaseRef: base,
            expectedBaseSha: secondSha,
            expectedPrRepresentationDigest: rendered.digest,
            mergeMethod: "squash",
            requiredChecksOnHead: ["ci-ok"],
          }),
        ).kind,
        "precondition_failed",
      );

      const merged = okValue(
        await host.mergePr({
          repo,
          prNumber: pr.prNumber,
          expectedHeadSha: nextSha,
          expectedBaseRef: base,
          expectedBaseSha: baseSha,
          expectedPrRepresentationDigest: rendered.digest,
          mergeMethod: "squash",
          requiredChecksOnHead: ["ci-ok"],
        }),
      );
      assert.equal(merged.merged, true);
      assert.equal(merged.headSha, nextSha);

      const verifiedMerge = probeObservation(
        await host.probeMerge({
          repo,
          prNumber: pr.prNumber,
          expectedHeadSha: nextSha,
          expectedBaseRef: base,
          expectedBaseSha: baseSha,
          expectedPrRepresentationDigest: rendered.digest,
        }),
      );
      assert.equal(verifiedMerge.variant, "present_matching");

      await mutateRemotePr(pr.prNumber, { title: "Title edited during merge TOCTOU window" });
      const conflictingMerge = probeObservation(
        await host.probeMerge({
          repo,
          prNumber: pr.prNumber,
          expectedHeadSha: nextSha,
          expectedBaseRef: base,
          expectedBaseSha: baseSha,
          expectedPrRepresentationDigest: rendered.digest,
        }),
      );
      assert.equal(conflictingMerge.variant, "present_conflicting");
    });

    // Why: final checks require uncached live facts reflecting fresh ref/check/PR state, and unproven edit authorship must stay unknown so untrusted text is never promoted to owner-authored.
    test("liveFacts returns uncached repository facts and provenance reads keep unproven authorship unknown", async () => {
      const { host, repo, mirrorPath, nextSha, setChecksOnSha, seedPrDiscussion } = await fresh();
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
          head: branch,
          expectedHeadSha: nextSha,
          base,
          title: rendered.title,
          body: rendered.body,
          expectedRepresentationDigest: rendered.digest,
        }),
      );

      const afterOpen = okValue(
        await host.liveFacts({
          repo,
          effectClass: "merge",
          branch,
          baseBranch: base,
          headSha: nextSha,
          prNumber: pr.prNumber,
        }),
      );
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

    // Why: inbound webhooks cross an unauthenticated boundary; missing, wrong-algorithm, truncated or tampered signatures must fail closed as webhook_invalid while unsupported events return ignored.
    test("verifyWebhook validates HMAC-SHA256 signatures and normalizes supported and ignored events", async () => {
      const { host, repo, baseSha, nextSha, signWebhook } = await fresh();
      const pushBody = JSON.stringify({
        ref: `refs/heads/${repo.defaultBranch ?? "main"}`,
        before: baseSha,
        after: nextSha,
        forced: false,
        repository: { name: repo.name, owner: { login: repo.owner }, default_branch: repo.defaultBranch ?? "main" },
      });

      const validPush = okValue(
        await host.verifyWebhook({
          headers: {
            "x-github-event": "push",
            "x-github-delivery": "deliv-1",
            "x-hub-signature-256": signWebhook(pushBody),
          },
          rawBody: pushBody,
        }),
      );
      assert.equal(validPush.kind, "push");
      if (validPush.kind === "push") {
        assert.equal(validPush.deliveryId, "deliv-1");
        assert.equal(validPush.afterSha, nextSha);
      }

      const ignoredBody = JSON.stringify({ zen: "Keep it logically awesome." });
      const ignored = okValue(
        await host.verifyWebhook({
          headers: {
            "X-GitHub-Event": "ping",
            "X-GitHub-Delivery": "deliv-2",
            "X-Hub-Signature-256": signWebhook(ignoredBody),
          },
          rawBody: ignoredBody,
        }),
      );
      assert.deepEqual(ignored, { kind: "ignored", event: "ping", deliveryId: "deliv-2" });

      for (const badHeaders of [
        { "x-github-event": "push", "x-github-delivery": "d-3" },
        { "x-github-event": "push", "x-github-delivery": "d-4", "x-hub-signature-256": "sha1=deadbeef" },
        { "x-github-event": "push", "x-github-delivery": "d-5", "x-hub-signature-256": "sha256=deadbeef" },
        { "x-github-event": "push", "x-github-delivery": "d-6", "x-hub-signature-256": `sha256=${"0".repeat(64)}` },
      ]) {
        assert.equal(
          errValue(await host.verifyWebhook({ headers: badHeaders, rawBody: pushBody })).kind,
          "webhook_invalid",
        );
      }

      assert.equal(
        errValue(
          await host.verifyWebhook({
            headers: {
              "x-github-event": "push",
              "x-github-delivery": "d-7",
              "x-hub-signature-256": signWebhook(pushBody),
            },
            rawBody: `${pushBody} `,
          }),
        ).kind,
        "webhook_invalid",
      );
    });

    // Why: credentials, tokens and webhook secrets must never leak as UTF-8, hex or base64 into logs, stdio, receipts, probe observations or error reasons.
    test("no operation, probe or failure writes a configured secret to output or return values", async () => {
      const { host, repo, mirrorPath, baseSha, nextSha, canarySecrets, signWebhook } = await fresh();
      const leaks = canarySecrets.flatMap(secretForms);
      assert.ok(leaks.length > 0, "ConformanceCodeHost.canarySecrets must supply at least one 8+ byte canary secret");

      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(host.capabilities());
        seen.push(host.manifest());
        seen.push(await host.health(repo));
        seen.push(
          host.render({
            destination: sampleDestination(repo),
            proposerLabels: { untrusted: true, sensitive: true },
            payload: { kind: "pr", head: "feat/canary", base: "main", title: "Canary check", body: "Safe body" },
          }),
        );
        seen.push(await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/canary", baseBranch: "main" }));
        seen.push(
          await host.pushBranch({ repo, mirrorPath, branch: "../invalid", headSha: nextSha, expectedOldSha: null }),
        );
        seen.push(
          await host.pushBranch({ repo, mirrorPath, branch: "feat/canary", headSha: nextSha, expectedOldSha: null }),
        );
        seen.push(await host.probeRef({ repo, branch: "feat/canary", expectedSha: nextSha }));
        seen.push(
          await host.mergePr({
            repo,
            prNumber: 99999,
            expectedHeadSha: nextSha,
            expectedBaseRef: "main",
            expectedBaseSha: baseSha,
            expectedPrRepresentationDigest: `sha256:${"a".repeat(64)}`,
            mergeMethod: "squash",
            requiredChecksOnHead: [],
          }),
        );
        seen.push(await host.getChecks(repo, nextSha));
        seen.push(
          await host.verifyPocBranchProtection(repo, {
            defaultBranch: repo.defaultBranch ?? "main",
          }),
        );
        const body = JSON.stringify({ zen: "ok" });
        seen.push(
          await host.verifyWebhook({
            headers: {
              "x-github-event": "ping",
              "x-github-delivery": "d-ok",
              "x-hub-signature-256": signWebhook(body),
            },
            rawBody: body,
          }),
        );
        seen.push(
          await host.verifyWebhook({
            headers: {
              "x-github-event": "ping",
              "x-github-delivery": "d-bad",
              "x-hub-signature-256": `sha256=${"1".repeat(64)}`,
            },
            rawBody: body,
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
