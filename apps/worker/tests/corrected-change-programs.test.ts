import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChangeSummary, ProjectId } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { readPublication } from "@acharapakha/factory-features/broker/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { planMerge, planPublication } from "@acharapakha/factory-features/ship/activities";
import type { Reads } from "@acharapakha/factory-platform-db";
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
    reviewed: (itemId: string, traversalId: string, read: FixtureReads) =>
      worker.reviewed(itemId, traversalId, read as Reads),
  };
}

const assert = {
  equal: (actual: unknown, expected: unknown) => expect(actual).toBe(expected),
  deepEqual: (actual: unknown, expected: unknown) => expect(actual).toStrictEqual(expected),
  partialDeepStrictEqual: (actual: unknown, expected: object) => expect(actual).toMatchObject(expected),
  ok: (actual: unknown) => expect(actual).toBeTruthy(),
  match: (actual: string, pattern: RegExp) => expect(actual).toMatch(pattern),
  doesNotMatch: (actual: string, pattern: RegExp) => expect(actual).not.toMatch(pattern),
  rejects: (actual: Promise<unknown>, pattern?: RegExp) =>
    pattern ? expect(actual).rejects.toThrow(pattern) : expect(actual).rejects.toThrow(),
};

function scenario() {
  const root = mkdtempSync(join(tmpdir(), "factory-rounds-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const git = gitHistory();
  standInFor({ git: git.answer });
  const make = (subject: string, ours: string, theirs: string, parent?: string) =>
    git.commit(subject, { ours, ".github/main.yml": theirs }, ...(parent ? [parent] : []));
  const began = make("Began", "0", "nothing");
  const chain = (subjects: readonly string[], side: (i: number) => readonly [string, string]) => {
    const ids: string[] = [];
    for (const [i, subject] of subjects.entries()) ids.push(make(subject, ...side(i + 1), ids.at(-1) ?? began));
    return ids as [string, string, string, string, string];
  };
  const works = chain(["First", "Second", "Third\n\nThe final explanation.\n\n- Keep both parts."], (i) => [
    `${i}`,
    "nothing",
  ]);
  const mains = chain(["Main 1", "Main 2", "Main 3", "Main 4"], (i) => ["0", `main only ${i}`]);
  mains.push(make("Main clash", "other", "main only 3", mains.at(-1)));

  const ids = { projectId: "project" as ProjectId, itemId: "item", assignmentId: "writer" };
  const repo = { owner: "org", name: "repo" };
  const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
  const type = {
    definition: {
      typeId: "work",
      mergePolicy: "ship_gate",
      edges: [{ from: "ship", onOutcome: "sent_back", to: { variant: "stage", stageId: "work" } }],
    },
  };
  const text = `Ticket:\n${JSON.stringify({ description: { text: "- [ ] \x60pnpm one\x60 and \x60pnpm two\x60" } })}`;
  let main = began,
    head = began,
    pass = "",
    writerVisit = "w";
  const resolver = shippingFixture({
    ...fixtureOptions,
    projectId: ids.projectId,
    dataRoot: root,
    accountEmails: async () => ["reader@example.org"],
    writes: (_, stage) => stage !== "review",
    workTypes: [type as unknown as ShippingOptions["workTypes"][number]],
    criticalPaths: [],
    report: () => {},
    files: {
      put: async (projectId, bytes) => ({
        ok: true,
        value: { projectId, digest: digestBytes(bytes), size: bytes.length },
      }),
    },
    scanner: {
      scan: async (bytes) => ({
        ok: true,
        value: Buffer.from(bytes).includes("main only")
          ? [{ kind: "rule", rule: "foreign", startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 }]
          : [],
      }),
    },
    updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: main } }),
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo } },
  });
  for (const work of works) git.directory(join(root, ids.projectId, "host", `of-${work}.git`));
  git.directory(repositoryPath(root, ids.projectId, "repo"));
  type JoinWork = Exclude<Awaited<ReturnType<typeof resolver.join>>, { variant: "refused" } | null>;
  type Evidence = Parameters<JoinWork>[0];
  type Joined = Extract<Awaited<ReturnType<JoinWork>>, { variant: "joined" }>;
  type Resolved = Awaited<ReturnType<typeof resolver.resolve>>;
  const joins: {
    writerTraversalId: string;
    request: { traversalId: string; number: number };
    result: { variant: "joined"; headRevision: string; baseRevision: string };
    joined: Joined & { headRevision: string; baseRevision: string; pushed: Evidence };
  }[] = [];
  const history: {
    kind: string;
    number: number;
    openedAt?: number;
    approvalId?: string;
    recordId?: string;
    body?: object;
  }[] = [];
  const summaries = new Map<string, Partial<ChangeSummary>>(
    works.map((id) => [id, { baseRevision: began, headRevision: id, diffDigest: digest(id), labels }]),
  );
  const intake = async () => ({
    repository: "repo",
    baseRevision: began,
    record: { sourceObject: { sourceObjectId: "id" } },
    ticket: { identifier: "example", objective: { text, labels: { uSources: [] } } },
  });
  const publications: { body: object; openedAt: number }[] = [];
  let clock = 0;
  const read: FixtureReads = {
    itemWorkType: async () => ({ entry: type, own: false }),
    publications: async () => publications,
    approval: async (id) => history.find(({ approvalId }) => approvalId === id),
    item: async () => ({
      status: "running",
      workType: "work",
      route: [
        { stageId: "work", traversalId: writerVisit },
        { stageId: "ship", traversalId: pass },
      ],
    }),
    intake,
    stageFinal: async () => null,
    delegation: async () => null,
    earlierLabels: async () => [],
    reviewRuns: async () => [],
    ownerInput: async () => [],
    earlierPass: async () => "w",
    traversalRuns: async () => [{ runId: head, phase: "completed", assignmentId: "writer", headRevision: head }],
    runResult: async (id) => `of-${id}`,
    changeSummary: async (_, id) => summaries.get(id),
    returns: async () => history,
    itemAttemptUsage: async () => [],
    shipRecord: async (_, id) => ({ body: history.find((entry) => entry.recordId === id)?.body }),
    shipRecords: async () => joins,
    effect: async () => null,
    settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [".github/**"] } } }),
    settingsLayer: async () => null,
  };
  const scope = () => ({ ...ids, traversalId: pass });
  const resolves = () => resolver.resolve({ scope: scope() }, read);
  /** Joins as storage would, and gives what ships afterwards. */
  async function joinResult(pushed?: Evidence, unsent = false) {
    const request = {
      itemId: "item",
      traversalId: pass,
      number: joins.length + 1,
      ...(pushed && !unsent && { pushed: {} }),
    };
    const work = await resolver.join(request, read);
    if (typeof work !== "function") expect.unreachable();
    const made = await work(pushed);
    if (made.variant !== "joined") return made;
    const { headRevision, baseRevision } = made.summary;
    summaries.set(headRevision, made.summary);
    joins.push({
      writerTraversalId: writerVisit,
      request,
      result: { variant: "joined", headRevision, baseRevision },
      joined: { ...made, headRevision, baseRevision, pushed },
    });
    // Neither what the owner reads nor what is scanned names a file that only main changed.
    assert.deepEqual(
      made.summary.files.map(({ path }) => path),
      ["ours"],
    );
    const input = await resolves();
    assert.equal(input.headRevision, headRevision);
    assert.equal((await resolver.source(scope(), read))?.expectedOldRevision, input.expectedOldRevision);
    return input;
  }
  async function joined(pushed?: Evidence, unsent = false) {
    const result = await joinResult(pushed, unsent);
    if (!("headRevision" in result)) throw new Error(JSON.stringify(result));
    return result;
  }
  const proofOf = (input: { headRevision: string }) => ({
    headRevision: input.headRevision,
    prNumber: 7,
    representationDigest: digest(input.headRevision),
  });
  /** A red check sent this commit back, and the writer corrected its own one. */
  async function returned(input: Pick<Resolved, "headRevision" | "baseRevision">) {
    const facts = await resolver.facts({ scope: scope() }, input as Parameters<typeof resolver.facts>[1], read);
    assert.equal(facts.mayReturn, true);
    const recordId = `red-${history.length}`;
    const entry = {
      kind: "automatic_return",
      number: history.length + 1,
      openedAt: ++clock,
      approvalId: recordId,
      recordId,
    };
    const { baseRevision } = input;
    history.push({
      ...entry,
      body: { ...ids, ...entry, ...proofOf(input), baseRevision, repo, branch: "factory/item", baseBranch: "main" },
    });
  }
  async function corrects(next: string) {
    const start = await resolver.earlier({ ...ids, traversalId: "w" }, read);
    assert.deepEqual(start, { headRevision: head, journalId: `of-${head}` });
    writerVisit += "-next";
    head = next;
    pass = `ship-${next}`;
  }
  const updates = (input: Resolved, last: Pick<Resolved, "headRevision" | "baseRevision">) => {
    assert.partialDeepStrictEqual(input, {
      expectedOldRevision: last.headRevision,
      openPr: 7,
      ...(last.baseRevision !== main && { previousBaseSha: last.baseRevision }),
      expectedPreviousRepresentationDigest: digest(last.headRevision),
      baseRevision: main,
    });
    assert.equal(input.title, "First");
    assert.doesNotMatch(input.body, /Join the updated/);
  };
  /** The join stands on what the host has, and the unsent commit is gone. */
  const check = (input: Resolved, parent: { headRevision: string }, omitted: { headRevision: string }) => {
    assert.deepEqual(git.entry(input.headRevision).parents, [parent.headRevision, main]);
    assert.deepEqual(git.paths(git.filesAt(main), git.filesAt(input.headRevision)), ["ours"]);
    assert.equal(git.filesAt(input.headRevision).ours, "1");
    assert.ok(!required(input.published).commits.some((c) => c.id === omitted.headRevision));
  };
  // The actual broker reader checks both steps, including the binding, dispatch and matching probes.
  async function publish(input: Resolved, overrides: Partial<Resolved> = {}) {
    const source = { ...input, ...overrides };
    const { branch, repo, baseBranch, headRevision } = source;
    const { proposal } = planPublication(
      { ...scope(), stageId: "ship", requestId: pass } as unknown as Parameters<typeof planPublication>[0],
      required(await resolver.source(scope(), read)),
    );
    const { operationKey } = proposal;
    const operationId = digest([ids.projectId, operationKey]);
    const approvalId = "publish";
    const { prNumber, representationDigest } = proofOf(input);
    const steps = proposal.steps.map(({ stepId, destination }) => ({
      action: destination.effectClass,
      destination,
      facts: {
        stepId,
        operationKey,
        action: destination.effectClass,
        audience: digest("public"),
        targetRef: { system: "host", object: stepId },
        artifactRevision: headRevision,
        conditions: [],
        observedAt: destination.checkedAt,
        finalRepresentationDigest: representationDigest,
      },
      ...(stepId === "pr" && { rendered: { digest: representationDigest } }),
    }));
    const body = {
      operationId,
      proposal,
      approvalId,
      source,
      steps,
      verifiedPrNumber: prNumber,
      bindingDigest: digest([
        source,
        steps.map(({ action, destination, facts }) => [
          action,
          destination.reach,
          facts.targetRef,
          facts.audience,
          representationDigest,
          null,
          null,
        ]),
      ] as Parameters<typeof digest>[0]),
      plan: {
        ...proposal,
        tag: "complete",
        steps: proposal.steps.map(({ stepId: stepKey, dependsOn }) => ({
          stepKey,
          dependsOn,
          receipt: { stepKey, tag: "verified", how: "probe" },
        })),
      },
      attempts: proposal.steps.map(({ stepId, destination }) => ({
        authorization: { tag: "consumed" },
        request: {
          operationId,
          operationKey,
          stepId,
          scope: proposal.scope,
          dispatchAttemptId: stepId,
          approval: { approvalId, stepScopeDigest: digest(stepId) },
        },
        check: {
          approvalId,
          operationId,
          operationKey,
          stepId,
          evidenceRef: stepId,
          result: "allowed",
          destination,
          policyRevision: "one",
          generationValid: true,
          targetPreconditionsMatch: true,
          digestMatches: true,
          audienceMatches: true,
          conditionsSatisfied: true,
          revocationClear: true,
          approvalValid: true,
        },
      })),
      observations: proposal.steps.map(({ stepId, probeContract: probe, targetRef }) => ({
        stepId,
        ref: stepId,
        result: { variant: "present_matching", targetRef, evidenceRef: stepId },
        observation: {
          variant: "present_matching",
          targetId: stepId === "push" ? `refs/heads/${branch}` : `${repo.owner}/${repo.name}#${prNumber}`,
          evidence: { probe, branch, headSha: headRevision, baseRef: baseBranch, prNumber, representationDigest },
        },
      })),
    };
    assert.ok(readPublication(body));
    publications.unshift({ body, openedAt: ++clock });
  }
  return {
    mains,
    works,
    began,
    read,
    resolves,
    joined,
    proofOf,
    updates,
    check,
    publish,
    returned,
    corrects,
    joinResult,
    intake,
    get main() {
      return main;
    },
    set main(value) {
      main = value;
    },
    get head() {
      return head;
    },
    set head(value) {
      head = value;
    },
    get pass() {
      return pass;
    },
    set pass(value) {
      pass = value;
    },
    joins,
    history,
    publications,
    resolver,
    scope,
    summaries,
    repo,
    root,
    ids,
  };
}

describe("corrected change programs", () => {
  it("the correction of a change joined twice after its push updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, began, joined, updates, check, corrects, joins, history } = state;
    [state.main, state.head, state.pass] = [mains[0], works[0], "first"];
    const writer = { headRevision: state.head, baseRevision: began };
    const proof = { ...state.proofOf(writer), baseSha: began };
    const skipped = await joined(proof);
    state.main = mains[1];
    const pushed = await joined(proof, true);
    updates(pushed, writer);
    check(pushed, writer, skipped);
    // A second verified push advances the lease. A further move before sending keeps it there.
    const next = { ...state.proofOf(pushed), baseSha: pushed.baseRevision };
    // An earlier pass can have made the very same commit from another one of the writer's.
    const same = required(joins.at(-1));
    joins.unshift({
      ...same,
      request: { ...same.request, traversalId: "earlier", number: 0 },
      joined: { ...same.joined, from: works[2] },
    });
    state.main = mains[2];
    const unsent = await joined(next);
    state.main = mains[3];
    const last = await joined(next, true);
    check(last, pushed, unsent);
    updates(last, pushed);
    assert.deepEqual(
      last.published?.commits.map((c) => c.id),
      [state.head, pushed.headRevision, last.headRevision],
    );
    history.push({ kind: "sent_back", number: 1, recordId: "owner" });
    await corrects(works[1]);
    updates(await joined(), pushed);
    // The target didn't move since. Another join would make the same change anew each time somebody asks.
    assert.deepEqual(await state.joinResult(), { variant: "unmoved" });
  });

  it("the correction of a publication followed by an owner return updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { works, began, read, resolves, updates, publish, returned, corrects, history, resolver, scope } = state;
    [state.main, state.head, state.pass] = [began, works[1], "first"];
    const intake = await state.intake();
    intake.record.sourceObject.sourceObjectId = "First";
    read.intake = async () => intake;
    const first = await resolves();
    await publish(first);
    const planned = await resolver.source(scope(), read);
    assert.deepEqual(
      planMerge(
        { ...scope(), stageId: "ship", requestId: state.pass } as unknown as Parameters<typeof planMerge>[0],
        required(planned),
      ).proposal.steps.map((s) => s.stepId),
      ["merge"],
    );
    const merge = await resolves();
    updates(merge, first);
    assert.equal(planned?.prDigest, digest(state.head));
    assert.deepEqual(merge.published, first.published);
    assert.ok(merge.published?.ticketNamed.some(({ place, name }) => place === "commit message" && name === works[0]));
    assert.deepEqual(await resolver.resolve({ scope: scope() }, read, merge), merge);
    assert.deepEqual(
      merge.published?.commits.map((c) => c.message),
      ["First", "Second"],
    );
    history.push({ kind: "sent_back", number: 1 });
    await corrects(works[0]);
    await assert.rejects(resolver.source(scope(), read), /non_fast_forward/);
    await assert.rejects(resolves(), /non_fast_forward/);
    state.head = works[2];
    const correction = await resolves();
    updates(correction, first);
    await publish(correction);
    updates(await resolves(), correction);
    await returned(correction);
    assert.equal(await resolver.source(scope(), read), null);
    await assert.rejects(resolves(), /non_fast_forward/);
  });

  it("the correction of a published join when the target moves again updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, read, resolves, joined, updates, publish, corrects, history, resolver } = state;
    [state.main, state.head, state.pass] = [mains[0], works[0], "first"];
    const first = await joined();
    await publish(first);
    state.main = mains[1];
    // A merge that the host turned away still holds up every other delivery, so its ticket ends.
    read.effect = async () => ({ state: "in_progress" });
    expect(await resolver.join({ itemId: "item", traversalId: state.pass, number: 2 }, read)).toMatchObject({
      reason: "base_moved_after_push",
    });
    read.effect = async () => ({ state: "planned" });
    assert.equal(
      typeof (await resolver.join({ itemId: "item", traversalId: state.pass, number: 2 }, read)),
      "function",
    );
    // The broker closes one that failed in the merge queue, so that one is joined.
    read.effect = async () => ({ state: "refused" });
    const second = await joined();
    updates(second, first);
    assert.deepEqual(
      second.published?.commits.map((c) => c.message),
      ["First", "Join the updated target branch"],
    );
    await publish(second);
    updates(await resolves(), second);
    history.push({ kind: "sent_back", number: 1 });
    await corrects(works[1]);
    updates(await joined(), second);
  });

  it("the correction of a published change joined twice before the next push updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, began, resolves, joined, updates, check, publish, joins } = state;
    [state.main, state.head, state.pass] = [began, works[0], "first"];
    let sent = await resolves();
    for (const at of [0, 2]) {
      await publish(sent);
      state.main = required(mains[at]);
      const unsent = await joined();
      state.main = required(mains[at + 1]);
      const last = await joined();
      check(last, sent, unsent);
      updates(last, sent);
      assert.deepEqual(await state.joinResult(), { variant: "unmoved" });
      sent = last;
      // An earlier pass can have made the very same commit from another one of the writer's.
      const same = required(joins.at(-1));
      joins.unshift({
        ...same,
        request: { ...same.request, traversalId: "earlier", number: 0 },
        joined: { ...same.joined, from: works[2] },
      });
    }
  });

  it("the correction of a publication newer than a failed check updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, began, resolves, joined, updates, publish, returned, corrects } = state;
    [state.main, state.head, state.pass] = [began, works[0], "first"];
    await returned(await resolves());
    await corrects(works[1]);
    const next = await resolves();
    await publish(next);
    updates(await resolves(), next);
    state.main = mains[0];
    updates(await joined(), next);
  });

  it("the correction of a publication with other coordinates updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { works, began, read, resolves, publish, publications, resolver, scope, repo } = state;
    [state.main, state.head, state.pass] = [began, works[0], "first"];
    const first = await resolves();
    for (const change of [{ repo: { ...repo, owner: "other" } }, { branch: "other" }, { baseBranch: "other" }]) {
      await publish(first, change);
      await assert.rejects(resolver.source(scope(), read), /publication/);
      publications.length = 0;
    }
  });

  it("the correction of a reviewed change updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, read, resolves, joined, resolver, root, ids } = state;
    [state.main, state.head, state.pass] = [mains[0], works[1], "first"];
    const stage = { stageId: "review", traversalId: "reviewed" };
    read.item = async () => ({
      route: [{ stageId: "work", traversalId: "w" }, stage, { stageId: "ship", traversalId: state.pass }],
    });
    const answer = { headRevision: state.head, diffDigest: digest("diff"), answer: "ask_owner" };
    read.review = async () => ({ ...stage, phase: "completed", headRevision: answer.headRevision, answer });
    const first = await joined();
    assert.match(first.body, /A second agent raised an objection/);
    answer.answer = "approve";
    assert.match((await resolves()).body, /No valid second review/);
    // The next review reads the checked copy of the join, and its yes is about that commit.
    Object.assign(stage, { traversalId: "again" });
    state.pass = "second";
    const { workspace, review } = required(await resolver.reviewed("item", "again", read));
    assert.equal(workspace?.baseRevision, first.headRevision);
    assert.equal(join(root, ids.projectId, "joined", required(review?.joinedMirror)), first.mirror?.path);
    Object.assign(answer, { headRevision: first.headRevision, diffDigest: review?.diffDigest });
    assert.match((await resolves()).body, /A second agent reviewed this change/);
    // A clean join keeps the review of the previous, unsent head.
    state.main = mains[1];
    await joined();
    assert.match((await resolves()).body, /A second agent reviewed this change/);
    answer.answer = "ask_owner";
    assert.match((await resolves()).body, /A second agent raised an objection/);
  });

  it("the correction of a change with a paragraph and a list updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, joined } = state;
    [state.main, state.head, state.pass] = [mains[0], works[2], "first"];
    const first = await joined();
    state.main = mains[1];
    const after = await joined({ ...state.proofOf(first), baseSha: first.baseRevision });
    assert.equal(after.body, first.body);
    assert.match(first.body, /## Summary\n\n> The final explanation\.\n>\n> - Keep both parts/);
  });

  it("the correction of a joined change updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, read, joined, updates, returned, corrects, resolver, scope, summaries } = state;
    [state.main, state.head, state.pass] = [mains[0], works[0], "first"];
    const first = await joined();
    assert.equal(first.expectedOldRevision, null);
    await returned(first);
    await corrects(works[1]);
    state.main = mains[1];
    summaries.set(state.head, {
      ...required(summaries.get(state.head)),
      checks: [{ command: "pnpm one", end: { variant: "exited", exitCode: 1 } }],
    });
    const second = await joined();
    updates(second, first);
    assert.match(second.body, /Sandbox results on the agent's commit.*FAILED with exit code 1: `pnpm one`/s);
    assert.doesNotMatch(second.body, /pnpm two/);
    assert.deepEqual(
      second.published?.commits.map(({ message }) => message),
      ["First", "Second"],
    );
    const facts = await resolver.facts(
      { scope: scope() },
      second as unknown as Parameters<typeof resolver.facts>[1],
      read,
      first,
    );
    assert.deepEqual(facts.critical?.afterRed, { headRevision: first.headRevision, paths: ["ours"] });
    assert.deepEqual(
      facts.critical?.files.map(({ path }) => path),
      ["ours"],
    );
    // The join keeps the sandbox results of the agent's own commit.
    assert.deepEqual(facts.critical?.commands, [{ command: "pnpm one", end: { variant: "exited", exitCode: 1 } }]);
    // Main moves once more after the new push.
    state.main = mains[2];
    const third = await joined({ ...state.proofOf(second), baseSha: second.baseRevision });
    updates(third, second);
    assert.deepEqual(
      third.published?.commits.map(({ message }) => message),
      ["First", "Second", "Join the updated target branch"],
    );
    await returned(third);
    await corrects(works[2]);
    updates(await joined(), third);
  });

  it("the correction of a pushed change joined after the host refreshed the pull request base updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, read, joined, resolver, scope } = state;
    [state.main, state.head, state.pass] = [mains[0], works[0], "first"];
    const input = await joined({ ...state.proofOf({ headRevision: state.head }), baseSha: state.main });
    assert.equal(input.previousBaseSha, state.main);
    assert.deepEqual(await resolver.resolve({ scope: scope() }, read, input), input);
  });

  it("the correction of a change joined after its push updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, began, joined, updates, returned, corrects, history } = state;
    [state.main, state.head, state.pass] = [mains[0], works[0], "first"];
    const pushed = { headRevision: state.head, baseRevision: began };
    const first = await joined({ ...state.proofOf(pushed), baseSha: began });
    updates(first, pushed);
    // The owner sends it back before it is pushed. Main is back where it was, and the pushed join still has to be followed.
    history.push({ kind: "sent_back", number: 1, recordId: "owner" });
    await corrects(works[1]);
    state.main = began;
    const second = await joined();
    updates(second, pushed);
    await returned(second);
    await corrects(works[2]);
    state.main = mains[1];
    updates(await joined(), second);
  });

  it("the correction of a change that nobody joined updates its pull request and holds only the agent's work", async () => {
    const state = scenario();
    const { mains, works, began, resolves, joined, updates, returned, corrects, joins } = state;
    [state.main, state.head, state.pass] = [began, works[0], "first"];
    const first = { headRevision: state.head, baseRevision: began };
    await returned(first);
    await corrects(works[1]);
    assert.deepEqual(await state.joinResult(), { variant: "unmoved" });
    assert.equal((await resolves()).expectedOldRevision, first.headRevision);
    state.main = mains[0];
    updates(await joined(), first);
    // The correction and main can't both have their way.
    joins.length = 0;
    state.main = mains[4];
    expect(await state.joinResult()).toMatchObject({ reason: "base_clash:ours" });
  });
});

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
