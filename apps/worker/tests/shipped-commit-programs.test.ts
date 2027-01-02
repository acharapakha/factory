import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChangeSummary, ProjectId } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { publicationFindings } from "@acharapakha/factory-features/broker/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import type { Reads } from "@acharapakha/factory-platform-db";
import { REPAIR_SOURCE } from "@acharapakha/factory-platform-db";
import { criticalFindings } from "@acharapakha/factory-testkit";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { type ShippingOptions, shipping } from "../src/bindings/shipping.ts";
import { options as fixtureOptions } from "./shipping-fixture.ts";
import { gitHistory } from "./stand-ins/code-host-programs.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

// These fixtures supply the fields that the worker reads from each stored record.
type FixtureReads = { -readonly [K in keyof Reads]?: (...args: Parameters<Reads[K]>) => Promise<unknown> };

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Missing test fixture value");
  return value;
}

function shippingFixture(options: ShippingOptions) {
  const worker = shipping(options);
  return {
    ...worker,
    resolve: (
      input: { scope: { itemId: string; traversalId: string } },
      read: FixtureReads,
      recorded?: Parameters<typeof worker.resolve>[2],
    ) => worker.resolve(input as Parameters<typeof worker.resolve>[0], read as Reads, recorded),
    source: (scope: { itemId: string; traversalId: string }, read: FixtureReads) =>
      worker.source(scope as Parameters<typeof worker.source>[0], read as Reads),
    facts: (
      input: { scope: { itemId: string; traversalId: string } },
      source: Parameters<typeof worker.facts>[1] | null,
      read: FixtureReads,
      failed?: Parameters<typeof worker.facts>[3],
      reviewer?: unknown,
    ) =>
      worker.facts(
        input as Parameters<typeof worker.facts>[0],
        required(source),
        read as Reads,
        failed,
        reviewer as Parameters<typeof worker.facts>[4],
      ),
    earlier: (scope: Parameters<typeof worker.earlier>[0], read: FixtureReads) => worker.earlier(scope, read as Reads),
    join: (request: { itemId: string; traversalId: string; number: number; pushed?: unknown }, read: FixtureReads) =>
      worker.join(request as Parameters<typeof worker.join>[0], read as Reads),
    access: (
      request: { scope: { itemId: string; traversalId: string }; approval: { approvalId: string } },
      read: FixtureReads,
    ) =>
      worker.access(
        request as Parameters<typeof worker.access>[0],
        {} as Parameters<typeof worker.access>[1],
        read as Reads,
      ),
  };
}

const assert = {
  equal: (actual: unknown, expected: unknown) => expect(actual).toBe(expected),
  deepEqual: (actual: unknown, expected: unknown) => expect(actual).toStrictEqual(expected),
  ok: (actual: unknown) => expect(actual).toBeTruthy(),
  match: (actual: string, pattern: RegExp) => expect(actual).toMatch(pattern),
  doesNotMatch: (actual: string, pattern: RegExp) => expect(actual).not.toMatch(pattern),
  rejects: (actual: Promise<unknown>, pattern?: RegExp) =>
    pattern ? expect(actual).rejects.toThrow(pattern) : expect(actual).rejects.toThrow(),
};

function mirrorOf() {
  const root = mkdtempSync(join(tmpdir(), "returned-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const journal = `journal-${"1".repeat(64)}`;
  const git = gitHistory();
  git.directory(join(root, "project", "host", `${journal}.git`));
  standInFor({ git: git.answer });
  const make = (message: string, parent?: string, files: Readonly<Record<string, string>> = {}) =>
    git.commit(message, files, ...(parent ? [parent] : []));
  return { root, journal, base: make("Base"), make, git };
}

describe("shipped commit programs", () => {
  // A return chooses the exact journal to resume. A later owner return changes that start but keeps the last push as
  // the lease. Only the history of the sealed mirror can distinguish an amended commit from a correction.
  it("a returned writer resumes the sealed change and ships the whole correction on the same pull request", async () => {
    const { root, journal, base, make, git } = mirrorOf();
    const pushed = make("Original by author@example.org", base, { "old.test.ts": "", "source.ts": "old" });
    const revised = make("Corrected", pushed, { "new.test.ts": "", "source.ts": "old" });
    const final = make("Reviewed", revised, { "new.test.ts": "", "source.ts": "new" });
    const amended = make("Rewritten", base);
    const proof = {
      projectId: "project",
      itemId: "item",
      assignmentId: "writer",
      approvalId: "yes",
      number: 1,
      repo: { owner: "org", name: "repo" },
      branch: "factory/item",
      baseBranch: "main",
      baseRevision: base,
      headRevision: pushed,
      prNumber: 7,
      representationDigest: digest("previous"),
      traversalId: "red",
    };
    for (const check of [
      "PRIVACY",
      "REPAIR",
      "RETRY",
      "ORDER",
      "DESCRIPTION",
      "REPOSITORY_CHECK",
      "CORRECTION",
      "COMPARISON",
      "LABELS",
      "JOIN_PUSHED",
      "PATHS_ADDED",
      "REVIEW_ACCESS",
      "PUBLICATION_ACCESS",
    ]) {
      await runWriter({ root, journal, base, pushed, revised, final, amended, proof, git }, check);
    }
  });
});

async function runWriter(
  input: {
    root: string;
    journal: string;
    base: string;
    pushed: string;
    revised: string;
    final: string;
    amended: string;
    proof: {
      itemId: string;
      assignmentId: string;
      projectId: string;
      repo: { owner: string; name: string };
      representationDigest: ReturnType<typeof digest>;
    };
    git: ReturnType<typeof gitHistory>;
  },
  check: string,
) {
  const { root, journal, base, pushed, revised, final, amended, proof } = input;
  const { repo, itemId, assignmentId, projectId } = proof;
  const options: ShippingOptions = {
    ...fixtureOptions,
    files: {
      put: async (projectId, bytes) => ({
        ok: true,
        value: { projectId, digest: digestBytes(bytes), size: bytes.length },
      }),
    },
    scanner: { scan: async () => ({ ok: true, value: [] }) },
    accountEmails: async () => ["reader@example.org"],
    updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: amended } }),
    projectId: projectId as ProjectId,
    dataRoot: root,
    writes: () => true,
    workTypes: [],
    criticalPaths: [],
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo } },
  };
  const resolver = shippingFixture(options);
  const scope = { itemId, traversalId: "ship" };
  const writer = { itemId, assignmentId, traversalId: "work" };
  const history: { kind: string; approvalId?: string; number?: number; recordId?: string }[] = [
    { kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" },
  ];
  const records = new Map([["red", proof]]);
  let start = pushed;
  let head = revised;
  const read: FixtureReads = {
    itemWorkType: async (_, name, shipped) => ({
      entry: shipped?.find(({ definition }) => definition.typeId === name),
      own: false,
    }),
    item: async () => ({ route: [writer, scope] }),
    intake: async () => ({
      repository: "repo",
      baseRevision: base,
      record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "example", objective: { labels: { uSources: [] } } },
    }),
    stageFinal: async () => null,
    delegation: async () => null,
    earlierPass: async () => "previous",
    traversalRuns: async (_, id) => [
      { runId: id, phase: "completed", assignmentId, headRevision: id === "previous" ? start : head },
    ],
    changeSummary: async (_, headRevision) => ({ repository: "repo", baseRevision: base, headRevision }),
    earlierLabels: async () => [],
    runResult: async (id) => (id === "previous" ? `journal-${"2".repeat(64)}` : journal),
    publications: async () => [],
    returns: async () => history,
    shipRecord: async (kind, id) => (kind === "automatic_return" ? { body: records.get(id) } : null),
    shipRecords: async () => [],
    ownerInput: async () => [],
  };
  const resume = (overrides: FixtureReads = {}) => resolver.earlier(writer, { ...read, ...overrides });
  const ships = () => resolver.source(scope, read);
  const resolves = () => resolver.resolve({ scope }, read);
  switch (check) {
    case "REPAIR": {
      const check = digest(["check", proof]);
      const own = ["issue", "comment"];
      const labels = { untrusted: true, sensitive: false, uSources: [...own, check], sSources: [] };
      const original = {
        record: { sourceObject: { connectorInstanceId: "tracker", sourceObjectId: "issue" } },
        ticket: { identifier: "Corrected", objective: { labels: { ...labels, uSources: own } } },
      };
      const repair = {
        repository: "repo",
        baseRevision: base,
        record: { sourceObject: { connectorInstanceId: REPAIR_SOURCE, sourceObjectId: "original" } },
        ticket: { identifier: "repair:unit", objective: { text: 'Fix.\n{"description":{"text":""}}', labels } },
      };
      read.intake = async (id) => (id === itemId ? repair : id === "original" ? original : null);
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, labels });
      read.settingsSnapshot = async () => ({ snapshot: { values: { "policy.protected_paths": [] } } });
      read.settingsLayer = async () => null;
      const source = await ships();
      const { critical, changeSet } = await resolver.facts({ scope }, source, read);
      const { published, repairsTarget } = await resolves();
      assert.equal(repairsTarget, true);
      const hits = criticalFindings({
        ...required(critical),
        labels: required(changeSet?.labels),
        takenBack: false,
        sentBack: false,
        answered: [],
        ...publicationFindings({ published: required(published) }),
        findings: [
          {
            findingId: "finding",
            rule: "O3",
            code: "tainted_change",
            effect: "asks_owner",
            subjects: [],
            subjectCount: 0,
            evidenceRefs: [],
          },
        ],
      });
      assert.ok(hits.find((hit) => hit.rule === "private_text")?.subjects.includes(`commit message: ${revised}`));
      assert.deepEqual(hits.find((hit) => hit.rule === "open_finding")?.subjects, [`tainted_change: ${check}`]);
      read.intake = async (id) => (id === itemId ? repair : null);
      assert.equal(await ships(), null);
      assert.equal((await resolver.facts({ scope }, source, read)).critical, null);
      await assert.rejects(resolves(), /no finished change/);
      break;
    }
    case "PRIVACY": {
      const end = { variant: "exited", exitCode: 0 };
      const checks = [
        { command: "pnpm run private", end },
        { command: "pnpm test READER%40example.org", end: { ...end, exitCode: 1 } },
        { command: "pnpm run lint", end },
      ];
      const files: { path: string; additions: number; deletions: number }[] = [];
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks, files });
      let blocked = "pnpm run private";
      options.scanner.scan = async (bytes) => ({
        ok: true,
        value:
          bytes.toString() === blocked
            ? [{ kind: "rule", rule: "private", startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 }]
            : [],
      });
      const { title, body } = await resolves();
      assert.doesNotMatch(body, /private|READER/);
      assert.match(body, /one command, not shown: passed/);
      assert.match(body, /one command, not shown: FAILED with exit code 1/);
      assert.ok(body.includes("passed: `pnpm run lint`"));
      checks.shift();
      const clean = await resolves();
      for (blocked of [title, clean.body]) await assert.rejects(resolves(), /withheld/);
      blocked = "";
      // The first subject has a different @ in the title and is absent from the last commit's summary.
      const rotated = shippingFixture({ ...options, accountEmails: async () => ["author@example.org"] });
      await assert.rejects(rotated.resolve({ scope }, read), /withheld/);
      files.push(...Array.from({ length: 10 }, (_, n) => ({ path: `file${n}`, additions: 1, deletions: 0 })));
      files.push({ path: "Reader@example.org", additions: 1, deletions: 0 });
      await assert.rejects(resolves(), /withheld/);
      break;
    }
    case "RETRY": {
      const command = "pnpm test";
      const checks = [{ command, end: { variant: "exited", exitCode: 0 } }];
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks });
      const { body } = await resolves();
      let interrupted = command;
      let error: Extract<Awaited<ReturnType<ShippingOptions["scanner"]["scan"]>>, { ok: false }>["error"] = {
        kind: "decode-depth-exceeded",
        limit: 2,
      };
      options.scanner.scan = async (bytes) =>
        bytes.toString() === interrupted ? { ok: false, error } : { ok: true, value: [] };
      assert.match((await resolves()).body, /one command, not shown: passed/);
      error = { kind: "timeout", limitMs: 1 };
      for (interrupted of [command, body]) await assert.rejects(resolves(), /pull request scan failed/);
      interrupted = "";
      assert.equal((await resolves()).body, body);
      break;
    }
    case "ORDER": {
      const end = { variant: "exited", exitCode: 0 };
      const checks = [
        ...Array.from({ length: 10 }, (_, n) => ({ command: `pnpm test ${n}${"x".repeat(950)}`, end })),
        { command: "pnpm lint", end: { ...end, exitCode: 1 } },
        { command: "pnpm build", end: { variant: "not_finished", reason: "time_limit" } },
      ];
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks });
      const { body } = await resolves();
      assert.match(body, /FAILED.*pnpm lint.*NOT FINISHED.*pnpm build.*passed:.*and [0-9]+ more/s);
      // Eight long failures fit. One failure, an unfinished command and a pass fall off the end.
      for (const check of checks.slice(0, 9)) check.end = { ...end, exitCode: 1 };
      checks.splice(10, 1);
      assert.ok((await resolves()).body.includes("- and 3 more (2 failed or unfinished)"));
      break;
    }
    case "REPOSITORY_CHECK": {
      const command = "pnpm run check:changed";
      let checks: ChangeSummary["checks"] = [
        { command, end: { variant: "exited", exitCode: 1 }, output: "FAIL imported.test.ts" },
      ];
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks });
      expect(await ships()).toBeNull();
      await expect(resolves()).rejects.toThrow("the repository check failed");
      checks = [{ command, end: { variant: "not_finished", reason: "time_limit" } }];
      expect(await ships()).not.toBeNull();
      expect((await resolves()).body).toContain("NOT FINISHED (time limit): `pnpm run check:changed`");
      const own = { place: "machine", fromSettings: true } as const;
      checks = [{ command: "swift test", ...own, end: { variant: "exited", exitCode: 1 } }];
      expect(await ships()).toBeNull();
      // Why: a project can name this very command. Then it must finish, too.
      checks = [{ command, ...own, end: { variant: "not_finished", reason: "time_limit" } }];
      expect(await ships()).toBeNull();
      checks = [{ command: "swift test", ...own, end: { variant: "exited", exitCode: 0 } }];
      const { body } = await resolves();
      expect(body).toMatch(/Results on the agent's commit, run on the Mac without a container.*passed: `swift test`/s);
      break;
    }
    case "DESCRIPTION": {
      const diffDigest = digest("diff");
      const stage = { traversalId: "again", stageId: "review" };
      read.item = async () => ({ route: [writer, stage, scope] });
      Object.assign(options, { writes: (_: unknown, stage: string) => stage !== "review" });
      const ship = shippingFixture(options);
      const end = { variant: "exited", exitCode: 0 };
      const checks = [
        { command: "node --test new.test.ts", end, oldCode: { ...end, exitCode: 1 } },
        { command: "pnpm run lint", end: { ...end, exitCode: 2 } },
      ];
      const files = [{ path: "source.ts", additions: 1, deletions: 0 }];
      read.changeSummary = async () => ({ baseRevision: base, headRevision: head, diffDigest, files, checks });
      const answer = { headRevision: head, diffDigest, answer: "approve" };
      read.review = async () => ({ ...stage, phase: "completed", headRevision: head, answer });
      const describe = async () => (await ship.resolve({ scope }, read)).body;
      const text = await describe();
      assert.ok(text.includes("- `source.ts` +1 -0"));
      assert.ok(text.includes("- passed: `node --test new.test.ts`. On the old code it failed, as it should."));
      assert.ok(text.includes("- FAILED with exit code 2: `pnpm run lint`"));
      assert.match(text, /A second agent reviewed this change and raised no objection/);
      assert.match(text, /## Merge Danger.*No fixed file rule flagged this change/s);
      answer.answer = "ask_owner";
      assert.match(await describe(), /A second agent raised an objection/);
      const { loadPacks } = await import("@acharapakha/factory-platform/packs");
      const { workTypes } = await loadPacks();
      read.item = async () => ({ workType: "ticket_with_review", route: [writer, stage, scope] });
      read.settingsSnapshot = async () => ({ snapshot: { values: { "policy.protected_paths": [] } } });
      read.settingsLayer = async () => null;
      read.reviewLabels = async () => ({ untrusted: false, uSources: [], sensitive: false, sSources: [] });
      read.reviewRuns = async () => [await read.review?.(stage.traversalId)];
      const reason = { code: "unsure", text: "Check this.", paths: [] };
      Object.assign(answer, { schemaVersion: 1, reasons: [reason], summary: "Check.", lookedAt: [] });
      const gate = shippingFixture({ ...options, workTypes });
      const again = async () =>
        (
          await gate.facts({ scope }, await ships(), read, undefined, {
            ...stage,
            run: await read.review?.(stage.traversalId),
          })
        ).canReviewAgain;
      assert.equal(await again(), undefined);
      Object.assign(options.repository, { multipleProviders: true });
      assert.equal(await again(), undefined);
      reason.code = "hard_to_undo";
      assert.equal(await again(), true);
      reason.code = "instructions_in_data";
      assert.equal(await again(), undefined);
      Object.assign(reason, { place: "file", paths: ["source.ts"] });
      assert.equal(await again(), undefined);
      Object.assign(reason, { place: "commit_message", paths: [] });
      assert.equal(await again(), undefined);
      delete (reason as { place?: string }).place;
      reason.code = "weaker_test";
      assert.equal(await again(), undefined);
      history.push({ kind: "review_return" });
      assert.equal(await again(), undefined);
      assert.match(await describe(), /A second agent raised an objection/);
      reason.code = "hard_to_undo";
      assert.equal(await again(), true);
      answer.diffDigest = digest("old");
      assert.equal(await again(), undefined);
      assert.doesNotMatch(await describe(), /objection/);
      break;
    }
    case "PATHS_ADDED": {
      let hits: { rule: string; reason: string; subjects: string[]; subjectCount: number }[] = [];
      let projectPaths: string[] | undefined = [];
      const earlier = read.shipRecords;
      read.shipRecords = async (kind, id) =>
        kind === "assessment"
          ? [{ mark: { hits }, facts: { ownerInput: [], projectPaths } }]
          : (earlier?.(kind, id) ?? []);
      read.returns = async () => [];
      read.openQuestions = async () => [];
      const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
      read.approval = async () => ({
        approver,
        waiter: { kind: "item", itemId: scope.itemId },
        state: { scope: { kind: "gate", approvalId: "old", steps: [{ action: "merge", artifactRevision: head }] } },
        bundle: { labels, items: [{ ref: { kind: "critical_mark" }, digest: digest({ hits }) }] },
      });
      read.item = async () => ({ status: "running", route: [writer, scope] });
      read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
      let approver: { kind: string; via?: string } | undefined;
      let summary: { files: { path: string }[]; truncated: boolean } | undefined = {
        files: [{ path: "infra/main.tf" }, { path: "src/a.ts" }],
        truncated: false,
      };
      read.changeSummary = async (_, headRevision) => summary && { baseRevision: base, headRevision, ...summary };
      const eligible = async (criticalPaths: string[], via: string | null = "helper") => {
        approver = { kind: "human", ...(via && { via }) };
        const { access } = shippingFixture({ ...options, criticalPaths, passthrough: true });
        return (await access({ scope, approval: { approvalId: "old" } }, read)).approverEligible;
      };
      assert.equal(await eligible([]), true);
      assert.equal(await eligible(["docs/**"]), true);
      assert.equal(await eligible(["infra/**"]), false);
      assert.equal(await eligible(["infra/**"], null), true);
      // A file that the program had among its reasons stays approved, also when the owner drops other paths. A new one doesn't.
      // The mark shows only the first files, so the assessment keeps them all.
      const many = Array.from({ length: 50 }, (_, index) => `a/${index}`);
      const before = summary;
      summary = { ...summary, files: [...many, "b/old", "c/new"].map((path) => ({ path })) };
      projectPaths = [...many, "b/old"];
      hits = [{ rule: "project_path", reason: "Critical.", subjects: many, subjectCount: 51 }];
      assert.equal(await eligible(["a/**", "b/**"]), true);
      assert.equal(await eligible(["b/**"]), true);
      assert.equal(await eligible(["a/**", "c/**"]), false);
      // Without that list the mark is older than the rules for programs.
      projectPaths = undefined;
      assert.equal(await eligible([]), false);
      summary = before;
      projectPaths = [];
      hits = [];
      summary = { ...summary, truncated: true };
      assert.equal(await eligible(["docs/**"]), false);
      summary = undefined;
      assert.equal(await eligible(["docs/**"]), false);
      assert.equal(await eligible(["docs/**"], null), true);
      break;
    }
    case "PUBLICATION_ACCESS": {
      const mark = { hits: [] };
      const bindingDigest = digest("binding");
      read.effect = async () => ({ bindingDigest, body: { source: { published: { privatePaths: [] } } } });
      const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
      const bundle = { labels, items: [{ ref: { kind: "critical_mark" }, digest: digest(mark) }] };
      read.shipRecords = async () => [{ mark }];
      read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
      read.openQuestions = async () => [];
      read.returns = async () => [];
      read.item = async () => ({ status: "running", route: [writer, scope] });
      const counts = async (kind: string, actions: string[], enabled = false, tag = "approved", waiting = itemId) => {
        const steps = actions.map((action) => ({ action, operationKey: "op", artifactRevision: head }));
        read.approval = async () => ({
          approver: { kind, via: "publication-rule" },
          waiter: { kind: "item", itemId: waiting },
          state: { tag, scope: { kind: "gate", approvalId: "gate", steps } },
          bundle,
          bindingDigest,
        });
        const { access } = shippingFixture({ ...options, reviewApproval: enabled, passthrough: enabled });
        return (await access({ scope, approval: { approvalId: "gate" } }, read)).approverEligible;
      };
      const plan = ["git_push", "open_pr"];
      assert.equal(await counts("service", plan), true);
      assert.equal(await counts("service", ["git_push", "update_pr"]), true);
      for (const enabled of [false, true]) {
        assert.equal(await counts("service", ["merge"], enabled), false);
        assert.equal(await counts("service", [...plan, "merge"], enabled), false);
        assert.equal(await counts("client", plan, enabled), false);
        assert.equal(await counts("service", plan, enabled, "pending"), false);
        assert.equal(await counts("service", plan, enabled, "approved", "other"), false);
      }
      required(bundle.items[0]).digest = digest("changed");
      assert.equal(await counts("service", plan, true), false);
      break;
    }
    case "REVIEW_ACCESS": {
      let projectPaths: string[] | undefined = [];
      const stage = { stageId: "review", traversalId: "visit" };
      const answer = { headRevision: head, diffDigest: digest("change"), answer: "approve" };
      const ref = { kind: "agent_review", id: "reader", provenanceRef: stage.traversalId };
      let approver: { kind: string; via?: string } | undefined;
      let hits: { rule: string; reason: string; subjects: string[]; subjectCount: number }[] = [];
      read.shipRecords = async (kind) =>
        kind === "assessment" ? [{ mark: { hits }, facts: { ownerInput: [], projectPaths } }] : [];
      read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
      read.openQuestions = async () => [];
      read.returns = async () => [];
      read.approval = async () => ({
        approver,
        waiter: { kind: "item", itemId },
        state: { scope: { kind: "gate", approvalId: "old", steps: [{ action: "merge", artifactRevision: head }] } },
        bundle: {
          labels: { sensitive: false },
          items: [
            { ref: { kind: "critical_mark" }, digest: digest({ hits }) },
            { ref, digest: digest(answer) },
            { variant: "diff", digest: answer.diffDigest, ref: { kind: "diff" } },
          ],
        },
      });
      read.review = async () => ({ ...stage, runId: ref.id, phase: "completed", answer });
      read.itemAttemptUsage = async () => [
        { runId: ref.id, review: true, provider: "second" },
        { runId: "writer", review: false, provider: "first" },
      ];
      read.item = async () => ({ status: "running", route: [writer, stage, scope] });
      Object.assign(options, { writes: (_: unknown, stage: string) => stage !== "review" });
      read.changeSummary = async () => ({
        baseRevision: base,
        headRevision: head,
        files: [{ path: "infra/main.tf" }],
        truncated: false,
      });
      const counts = async (
        kind: string,
        reviewApproval: boolean,
        passthrough: boolean,
        criticalPaths: string[] = [],
      ) => {
        approver = { kind, via: "agent-review" };
        const { access } = shippingFixture({ ...options, criticalPaths, reviewApproval, passthrough });
        return (await access({ scope, approval: { approvalId: "old" } }, read)).approverEligible;
      };
      for (const review of [true, false])
        for (const programs of [true, false]) {
          assert.equal(await counts("service", review, programs), review);
          assert.equal(await counts("client", review, programs), programs);
        }
      assert.equal(await counts("service", true, true, ["docs/**"]), true);
      assert.equal(await counts("service", true, true, ["infra/**"]), false);
      hits = [{ rule: "project_path", reason: "Critical.", subjects: ["infra/main.tf"], subjectCount: 1 }];
      projectPaths = ["infra/main.tf"];
      assert.equal(await counts("service", true, false, ["infra/**"]), true);
      read.ownerInput = async () => [{ kind: "remark" }];
      assert.equal(await counts("service", true, true), false);
      read.ownerInput = async () => [];
      let providers = ["first"];
      read.stageRuntime = async () => ({ runtimeManifestRef: "runtime", settingsSnapshotRef: "settings" });
      read.runtimeRelease = async () => ({ manifest: { profiles: providers.map((provider) => ({ provider })) } });
      read.settingsSnapshotByRef = async () => ({ values: { "project.bindings.{role}": {} } });
      read.itemAttemptUsage = async () => [
        { runId: ref.id, review: true, provider: "first" },
        { runId: "writer", review: false, provider: "first" },
      ];
      assert.equal(await counts("service", true, false), true);
      providers = ["first", "second"];
      assert.equal(await counts("service", true, false), false);
      read.itemAttemptUsage = async () => [];
      assert.equal(await counts("service", true, true), false);
      assert.equal(await counts("client", false, true), true);
      break;
    }
    case "JOIN_PUSHED": {
      input.git.directory(repositoryPath(root, projectId, "repo"));
      input.git.directory(join(root, projectId, "joined", "first"));
      history.length = 0;
      const first = { from: head, previousBase: base, baseRevision: base, headRevision: pushed, mirror: "first" };
      const joins: object[] = [
        { request: { traversalId: "ship", number: 1 }, result: { variant: "joined" }, joined: first },
      ];
      const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
      const files = ["old.test.ts", "source.ts"].map((path, additions) => ({
        path,
        additions,
        deletions: 0,
        status: "added" as const,
        binary: false,
      }));
      const summaries = new Map<string, Partial<ChangeSummary>>([
        [head, { baseRevision: base, headRevision: head, labels }],
        [pushed, { ...first, labels, files }],
      ]);
      read.shipRecords = async () => joins;
      read.changeSummary = async (_, id) => summaries.get(id);
      read.settingsSnapshot = async () => ({ snapshot: { values: { "policy.protected_paths": [".github/**"] } } });
      read.settingsLayer = async () => null;
      const before = await resolves();
      const request = { ...scope, number: 2, pushed: { operationId: "op", approvalId: "yes" } };
      const work = await resolver.join(request, read);
      const evidence = {
        headRevision: pushed,
        baseSha: base,
        prNumber: 7,
        representationDigest: proof.representationDigest,
      };
      if (typeof work !== "function") expect.unreachable();
      assert.equal((await work({ ...evidence, headRevision: head })).variant, "refused");
      const made = await work(evidence);
      if (made.variant !== "joined") throw new Error(JSON.stringify(made));
      assert.equal(made.from, head);
      const { headRevision, baseRevision } = made.summary;
      summaries.set(headRevision, made.summary);
      joins.push({
        request,
        result: { variant: "joined" },
        joined: { ...made, headRevision, baseRevision, pushed: evidence },
      });
      const after = await resolves();
      assert.equal(after.expectedOldRevision, pushed);
      assert.equal(after.openPr, 7);
      assert.equal(after.previousBaseSha, base);
      assert.equal(after.expectedPreviousRepresentationDigest, proof.representationDigest);
      assert.deepEqual([after.title, after.body], [before.title, before.body]);
      assert.deepEqual(
        after.published?.commits.map((c) => c.id),
        [pushed, headRevision],
      );
      break;
    }
    case "CORRECTION": {
      const check = async () => {
        const input = await resolves();
        for (const answer of [await ships(), input]) {
          assert.equal(answer?.expectedOldRevision, pushed);
          assert.equal(answer?.openPr, 7);
          assert.equal(answer?.baseRevision, base);
          assert.equal(answer?.headRevision, head);
        }
        assert.equal(input.expectedPreviousRepresentationDigest, proof.representationDigest);
        return input.published?.commits.map((c) => c.id);
      };
      assert.deepEqual(await resume(), { headRevision: pushed, journalId: `journal-${"2".repeat(64)}` });
      await assert.rejects(resume({ earlierPass: async () => null }));
      await assert.rejects(resume({ runResult: async () => null }));
      start = amended;
      await assert.rejects(resume());
      assert.deepEqual(await check(), [pushed, revised]);
      for (const bad of [
        { repo: { ...repo, owner: "other" } },
        { branch: "other" },
        { baseBranch: "other" },
        { baseRevision: amended },
        { assignmentId: "other" },
        { representationDigest: null },
        { prNumber: 0 },
      ]) {
        const saved = { ...proof };
        Object.assign(proof, bad);
        await assert.rejects(ships());
        await assert.rejects(resolves());
        Object.assign(proof, saved);
      }
      for (head of [amended, pushed]) {
        if (head === pushed) assert.equal(await ships(), null);
        else await assert.rejects(ships(), /non_fast_forward/);
        await assert.rejects(resolves(), /non_fast_forward/);
      }
      start = revised;
      head = final;
      const review = { kind: "review_return", number: 2, recordId: "review" };
      for (const last of [{ kind: "sent_back", number: 2, recordId: "owner" }, review]) {
        history[1] = last;
        assert.deepEqual(await resume(), { headRevision: revised, journalId: `journal-${"2".repeat(64)}` });
        assert.deepEqual(await check(), [pushed, revised, final]);
      }
      const second = {
        ...proof,
        number: 2,
        traversalId: "again",
        approvalId: "next",
        headRevision: revised,
        representationDigest: digest("updated"),
      };
      const recordId = "again";
      records.set(recordId, second);
      history[1] = { kind: "automatic_return", number: 2, approvalId: "next", recordId };
      assert.equal((await ships())?.expectedOldRevision, revised);
      assert.equal((await resolves()).expectedPreviousRepresentationDigest, second.representationDigest);
      history[0] = { ...review, number: 1 };
      assert.equal((await ships())?.expectedOldRevision, revised);
      assert.equal((await resolves()).openPr, 7);
      // Neither a review alone nor one after the owner proves a push.
      for (const prior of [[], [{ kind: "sent_back", number: 1, recordId: "owner" }]]) {
        history.splice(0, history.length, ...prior, { ...review, number: prior.length + 1 });
        assert.deepEqual(await resume(), { headRevision: revised, journalId: `journal-${"2".repeat(64)}` });
        for (const answer of [await ships(), await resolves()]) {
          assert.equal(answer?.expectedOldRevision, null);
          assert.equal(answer?.openPr, null);
          assert.equal(answer?.headRevision, final);
        }
      }
      break;
    }
    case "COMPARISON": {
      head = final;
      const facts = async (failure?: Parameters<typeof resolver.facts>[3]) =>
        resolver.facts(
          { scope },
          await ships(),
          {
            ...read,
            settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [] } } }),
            settingsLayer: async () => null,
          },
          failure,
        );
      assert.deepEqual((await facts({ headRevision: pushed, baseRevision: base })).critical?.afterRed, {
        headRevision: pushed,
        paths: ["new.test.ts", "old.test.ts", "source.ts"],
      });
      assert.deepEqual((await facts()).critical?.commands, []);
      await assert.rejects(facts({ headRevision: "f".repeat(40), baseRevision: base }), /can't be read/);
      break;
    }
    case "LABELS": {
      const first = { untrusted: true, sensitive: false, uSources: ["outside"], sSources: [] };
      const next = { untrusted: false, sensitive: true, uSources: [], sSources: ["private"] };
      const expected = { ...first, sensitive: true, sSources: next.sSources };
      const summaries = new Map([
        [pushed, { baseRevision: base, headRevision: pushed, labels: first }],
        [revised, { baseRevision: base, headRevision: revised, labels: next }],
      ]);
      read.changeSummary = async (_, revision) => summaries.get(revision);
      read.earlierLabels = async (item, revision) =>
        item === itemId && revision === revised ? [summaries.get(pushed)?.labels] : [];
      const proposed = await resolves();
      assert.deepEqual(proposed.labels, expected);
      const { title, body } = proposed;
      assert.deepEqual(await resolver.resolve({ scope }, read, { title, body }), proposed);
      const facts = await resolver.facts({ scope }, await ships(), {
        ...read,
        settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [] } } }),
        settingsLayer: async () => null,
      });
      assert.deepEqual(facts.changeSet?.labels, expected);
      assert.deepEqual(facts.evidence[0]?.ref.labels, expected);
      assert.deepEqual(summaries.get(revised)?.labels.uSources, []);

      // An owner return can ship a join. Only the writer's head has a recorded start.
      history[0] = { kind: "sent_back", number: 1, recordId: "owner" };
      const joined = { from: revised, previousBase: base, baseRevision: pushed, headRevision: final, mirror: "copy" };
      input.git.directory(join(root, projectId, "joined", "copy"));
      summaries.set(final, { baseRevision: pushed, headRevision: final, labels: next });
      read.shipRecords = async () => [
        { request: { traversalId: "ship", number: 1 }, result: { variant: "joined" }, joined },
      ];
      const afterJoin = await resolves();
      assert.equal(afterJoin.headRevision, final);
      assert.deepEqual(afterJoin.labels, expected);
      break;
    }
  }
}

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
