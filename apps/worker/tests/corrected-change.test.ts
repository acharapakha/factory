// One change that goes back to its writer while the target branch moves, with the worker's own resolver and real commits.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

/** The worker's resolver over the records of one item. The checks and the runs of the item are stood in for. */
const ITEM = `
  import assert from "node:assert/strict";
  import { execFileSync } from "node:child_process";
  import { cpSync } from "node:fs";
  import { join } from "node:path";
  import { digest } from "@acharapakha/factory-contracts/digest";
  import { repositoryPath } from "@acharapakha/factory-features/projects/api";
  import { planPublication, planMerge } from "@acharapakha/factory-features/ship/activities";
  import { readPublication } from "@acharapakha/factory-features/broker/activities";
  import { shipping } from "./src/bindings/shipping.ts";
  const { root, source, began, mains, works } = JSON.parse(process.env.GIVEN);
  const ids = { projectId: "project", itemId: "item", assignmentId: "writer" };
  const repo = { owner: "org", name: "repo" };
  const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
  const type = { definition: { typeId: "work", mergePolicy: "ship_gate", edges: [
    { from: "ship", onOutcome: "sent_back", to: { variant: "stage", stageId: "work" } }] } };
  const text = "Ticket:\\n" + JSON.stringify({ description: { text: "- [ ] \\x60pnpm one\\x60 and \\x60pnpm two\\x60" } });
  let main, head, pass, writerVisit = "w";
  const resolver = shipping({
    projectId: ids.projectId, dataRoot: root, accountEmails: async () => ["reader@example.org"],
    writes: (_, stage) => stage !== "review", workTypes: [type], criticalPaths: [], report: () => {},
    files: { put: async () => ({ ok: true }) }, scanner: { scan: async (bytes) => ({ ok: true, value: Buffer.from(bytes).includes("main only") ? ["foreign"] : [] }) },
    updateSource: async () => ({ ok: true, value: { baseRevision: main } }),
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo } },
  });
  for (const work of works) cpSync(source, join(root, ids.projectId, "host", "of-" + work + ".git"), { recursive: true });
  cpSync(source, repositoryPath(root, ids.projectId, "repo"), { recursive: true });
  const [joins, history, summaries] = [[], [], new Map(works.map((id) => [id, { baseRevision: began, headRevision: id, diffDigest: digest(id), labels }]))];
  const publications = [];
  let clock = 0;
  const read = {
    publications: async () => publications,
    approval: async id => history.find(({ approvalId }) => approvalId === id),
    item: async () => ({ status: "running", workType: "work", route: [{ stageId: "work", traversalId: writerVisit }, { stageId: "ship", traversalId: pass }] }),
    intake: async () => ({
      repository: "repo", baseRevision: began, record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "example", objective: { text, labels: { uSources: [] } } },
    }),
    stageFinal: async () => null, delegation: async () => null, earlierLabels: async () => [], ownerInput: async () => [],
    earlierPass: async () => "w",
    traversalRuns: async () => [{ runId: head, phase: "completed", assignmentId: "writer", headRevision: head }],
    runResult: async (id) => "of-" + id,
    changeSummary: async (_, id) => summaries.get(id),
    returns: async () => history,
    shipRecord: async (_, id) => ({ body: history.find((entry) => entry.recordId === id).body }),
    shipRecords: async () => joins,
    effect: async () => null,
    settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [".github/**"] } } }),
    settingsLayer: async () => null,
  };
  const scope = () => ({ ...ids, traversalId: pass });
  const resolves = () => resolver.resolve({ scope: scope() }, read);
`;

const PUBLICATION = `
  // The actual broker reader checks both steps, including the binding, dispatch and matching probes.
  async function publish(input, overrides = {}) {
    const source = { ...input, ...overrides };
    const { branch, repo, baseBranch, headRevision } = source;
    const { proposal } = planPublication({ ...scope(), requestId: pass }, await resolver.source(scope(), read));
    const { operationKey } = proposal;
    const operationId = digest([ids.projectId, operationKey]);
    const approvalId = "publish";
    const { prNumber, representationDigest } = proofOf(input);
    const steps = proposal.steps.map(({ stepId, destination }) => ({
      action: destination.effectClass, destination,
      facts: { stepId, operationKey, action: destination.effectClass, audience: digest("public"),
        targetRef: { system: "host", object: stepId }, artifactRevision: headRevision,
        conditions: [], observedAt: destination.checkedAt, finalRepresentationDigest: representationDigest },
      ...(stepId === "pr" && { rendered: { digest: representationDigest } }),
    }));
    const body = {
      operationId, proposal, approvalId, source, steps, verifiedPrNumber: prNumber,
      bindingDigest: digest([source, steps.map(({ action, destination, facts }) => [
        action, destination.reach, facts.targetRef, facts.audience, representationDigest, null, null,
      ])]),
      plan: { ...proposal, tag: "complete", steps: proposal.steps.map(({ stepId: stepKey, dependsOn }) =>
        ({ stepKey, dependsOn, receipt: { stepKey, tag: "verified", how: "probe" } })) },
      attempts: proposal.steps.map(({ stepId, destination }) => ({
        authorization: { tag: "consumed" },
        request: { operationId, operationKey, stepId, scope: proposal.scope, dispatchAttemptId: stepId,
          approval: { approvalId, stepScopeDigest: digest(stepId) } },
        check: { approvalId, operationId, operationKey, stepId, evidenceRef: stepId, result: "allowed",
          destination, policyRevision: "one", generationValid: true, targetPreconditionsMatch: true,
          digestMatches: true, audienceMatches: true, conditionsSatisfied: true, revocationClear: true, approvalValid: true },
      })),
      observations: proposal.steps.map(({ stepId, probeContract: probe, targetRef }) => ({
        stepId, ref: stepId, result: { variant: "present_matching", targetRef, evidenceRef: stepId },
        observation: { variant: "present_matching",
          targetId: stepId === "push" ? "refs/heads/" + branch : repo.owner + "/" + repo.name + "#" + prNumber,
          evidence: { probe, branch, headSha: headRevision, baseRef: baseBranch, prNumber, representationDigest } },
      })),
    };
    assert.ok(readPublication(body));
    publications.unshift({ body, openedAt: ++clock });
  }
`;

/** Joins, returns and corrects the change as the workflow asks for it. */
const STEPS = `
  /** Joins as storage would, and gives what ships afterwards. */
  async function joined(pushed, unsent = false) {
    const request = { itemId: "item", traversalId: pass, number: joins.length + 1, ...(pushed && !unsent && { pushed: {} }) };
    const made = await (await resolver.join(request, read))(pushed);
    if (made.variant !== "joined") return made;
    const { headRevision, baseRevision } = made.summary;
    summaries.set(headRevision, made.summary);
    joins.push({ writerTraversalId: writerVisit, request, result: { variant: "joined" }, joined: { ...made, headRevision, baseRevision, pushed } });
    // Neither what the owner reads nor what is scanned names a file that only main changed.
    assert.deepEqual(made.summary.files.map(({ path }) => path), ["ours"]);
    const input = await resolves();
    assert.equal(input.headRevision, headRevision);
    assert.equal((await resolver.source(scope(), read)).expectedOldRevision, input.expectedOldRevision);
    return input;
  }
  const proofOf = (input) => ({
    headRevision: input.headRevision, prNumber: 7, representationDigest: digest(input.headRevision),
  });
  /** A red check sent this commit back, and the writer corrected its own one. */
  async function returned(input) {
    const facts = await resolver.facts({ scope: scope() }, input, read);
    assert.equal(facts.mayReturn, true);
    const recordId = "red-" + history.length;
    const entry = { kind: "automatic_return", number: history.length + 1, openedAt: ++clock, approvalId: recordId, recordId };
    const { baseRevision } = input;
    history.push({ ...entry, body: { ...ids, ...entry, ...proofOf(input), baseRevision, repo, branch: "factory/item", baseBranch: "main" } });
  }
  async function corrects(next) {
    const start = await resolver.earlier({ ...ids, traversalId: "w" }, read);
    assert.deepEqual(start, { headRevision: head, journalId: "of-" + head });
    writerVisit += "-next";
    head = next;
    pass = "ship-" + next;
  }
  const updates = (input, last) => {
    assert.partialDeepStrictEqual(input, {
      expectedOldRevision: last.headRevision, openPr: 7,
      ...(last.baseRevision !== main && { previousBaseSha: last.baseRevision }),
      expectedPreviousRepresentationDigest: digest(last.headRevision), baseRevision: main,
    });
    assert.equal(input.title, "First");
    assert.doesNotMatch(input.body, /Join the updated/);
  };
  /** The join stands on what the host has, and the unsent commit is gone. */
  const check = (input, parent, omitted) => {
    const git = (...args) => execFileSync("git", args, { cwd: input.mirror.path, encoding: "utf8" }).trim();
    assert.equal(git("show", "-s", "--format=%P", input.headRevision), parent.headRevision + " " + main);
    assert.equal(git("diff", "--name-only", main, input.headRevision), "ours");
    assert.equal(git("show", input.headRevision + ":ours"), "1");
    assert.ok(!input.published.commits.some(c => c.id === omitted.headRevision));
  };
`;

// Why: main moves several times an hour, so most changes are joined before they are pushed. Each correction has to go on
// top of what was pushed, hold only the agent's own work, and correct the very lines that were pushed.
for (const [name, script] of [
  // Why: an unsent join must disappear even when the last push came from a joined mirror. A return must still
  // start at the writer's commit and put the correction on the newest proved push.
  [
    "a change joined twice after its push",
    `
  [main, head, pass] = [mains[0], works[0], "first"];
  const writer = { headRevision: head, baseRevision: began };
  const proof = { ...proofOf(writer), baseSha: began };
  const skipped = await joined(proof);
  main = mains[1];
  const pushed = await joined(proof, true);
  updates(pushed, writer);
  check(pushed, writer, skipped);
  // A second verified push advances the lease. A further move before sending keeps it there.
  const next = { ...proofOf(pushed), baseSha: pushed.baseRevision };
  // An earlier pass can have made the very same commit from another one of the writer's.
  const same = joins.at(-1);
  joins.unshift({ ...same, request: { ...same.request, traversalId: "earlier", number: 0 }, joined: { ...same.joined, from: works[2] } });
  main = mains[2];
  const unsent = await joined(next);
  main = mains[3];
  const last = await joined(next, true);
  check(last, pushed, unsent);
  updates(last, pushed);
  assert.deepEqual(last.published.commits.map(c => c.id), [head, pushed.headRevision, last.headRevision]);
  history.push({ kind: "sent_back", number: 1, recordId: "owner" });
  await corrects(works[1]);
  updates(await joined(), pushed);
  // The target didn't move since. Another join would make the same change anew each time somebody asks.
  assert.deepEqual(await joined(), { variant: "unmoved" });
`,
  ],
  [
    "a publication followed by an owner return",
    `
  [main, head, pass] = [began, works[1], "first"];
  const intake = await read.intake();
  intake.record.sourceObject.sourceObjectId = "First";
  read.intake = async () => intake;
  const first = await resolves();
  await publish(first);
  const planned = await resolver.source(scope(), read);
  assert.deepEqual(planMerge({ ...scope(), requestId: pass }, planned).proposal.steps.map(s => s.stepId), ["merge"]);
  const merge = await resolves();
  updates(merge, first);
  assert.equal(planned.prDigest, digest(head));
  assert.deepEqual(merge.published, first.published);
  assert.ok(merge.published.ticketNamed.some(({ place, name }) => place === "commit message" && name === works[0]));
  assert.deepEqual(await resolver.resolve({ scope: scope() }, read, merge), merge);
  assert.deepEqual(merge.published.commits.map(c => c.message), ["First", "Second"]);
  history.push({ kind: "sent_back", number: 1 });
  await corrects(works[0]);
  await assert.rejects(resolver.source(scope(), read), /non_fast_forward/);
  await assert.rejects(resolves(), /non_fast_forward/);
  head = works[2];
  const correction = await resolves();
  updates(correction, first);
  await publish(correction);
  updates(await resolves(), correction);
  await returned(correction);
  assert.equal(await resolver.source(scope(), read), null);
  await assert.rejects(resolves(), /non_fast_forward/);
`,
  ],
  [
    "a published join when the target moves again",
    `
  [main, head, pass] = [mains[0], works[0], "first"];
  const first = await joined();
  await publish(first);
  main = mains[1];
  // A merge that the host turned away still holds up every other delivery, so its ticket ends.
  read.effect = async () => ({ state: "in_progress" });
  assert.equal((await resolver.join({ itemId: "item", traversalId: pass, number: 2 }, read)).reason, "base_moved_after_push");
  read.effect = async () => ({ state: "planned" });
  assert.equal(typeof (await resolver.join({ itemId: "item", traversalId: pass, number: 2 }, read)), "function");
  // The broker closes one that failed in the merge queue, so that one is joined.
  read.effect = async () => ({ state: "refused" });
  const second = await joined();
  updates(second, first);
  assert.deepEqual(second.published.commits.map(c => c.message), ["First", "Join the updated target branch"]);
  await publish(second);
  updates(await resolves(), second);
  history.push({ kind: "sent_back", number: 1 });
  await corrects(works[1]);
  updates(await joined(), second);
`,
  ],
  [
    "a published change joined twice before the next push",
    `
  [main, head, pass] = [began, works[0], "first"];
  let sent = await resolves();
  for (const at of [0, 2]) {
    await publish(sent);
    main = mains[at];
    const unsent = await joined();
    main = mains[at + 1];
    const last = await joined();
    check(last, sent, unsent);
    updates(last, sent);
    assert.deepEqual(await joined(), { variant: "unmoved" });
    sent = last;
    // An earlier pass can have made the very same commit from another one of the writer's.
    const same = joins.at(-1);
    joins.unshift({ ...same, request: { ...same.request, traversalId: "earlier", number: 0 }, joined: { ...same.joined, from: works[2] } });
  }
`,
  ],
  [
    "a publication newer than a failed check",
    `
  [main, head, pass] = [began, works[0], "first"];
  await returned(await resolves());
  await corrects(works[1]);
  const next = await resolves();
  await publish(next);
  updates(await resolves(), next);
  main = mains[0];
  updates(await joined(), next);
`,
  ],
  [
    "a publication with other coordinates",
    `
  [main, head, pass] = [began, works[0], "first"];
  const first = await resolves();
  for (const change of [{ repo: { ...repo, owner: "other" } }, { branch: "other" }, { baseBranch: "other" }]) {
    await publish(first, change);
    await assert.rejects(resolver.source(scope(), read), /publication/);
    publications.length = 0;
  }
`,
  ],
  ...[false, true].map(
    (pushed) =>
      [
        `a joined change returned by review, push before join ${pushed}`,
        `
  [main, head, pass] = [mains[0], works[0], "first"];
  const proof = { ...proofOf({headRevision: head}), baseSha: began };
  const first = await joined(${pushed ? "proof" : ""});
  const { headRevision, diffDigest } = summaries.get(first.headRevision);
  const review = { headRevision, phase: "completed", answer: { headRevision, diffDigest, answer: "ask_owner" } };
  read.review = async () => review;
  const entry = { kind: "review_return", recordId: "finding", approvalId: "asked", number: 1 };
  history.push({ ...entry, body: { ...ids, ...entry, headRevision, diffDigest, traversalId: "second" } });
  read.itemAttemptUsage = async () => [];
  const start = await resolver.earlier({ ...ids, traversalId: "w" }, read);
  assert.deepEqual(start, { headRevision, journalId: "of-" + head });
  const corrected = join(root, "corrected.git");
  cpSync(first.mirror.path, corrected, { recursive: true });
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
    { cwd: corrected, encoding: "utf8" }).trim();
  git("read-tree", start.headRevision);
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: corrected, input: "fixed", encoding: "utf8" }).trim();
  git("update-index", "--cacheinfo", "100644," + blob + ",ours");
  head = git("commit-tree", git("write-tree"), "-p", start.headRevision, "-m", "Correction");
  cpSync(corrected, join(root, ids.projectId, "host", "of-" + head + ".git"), { recursive: true });
  summaries.set(head, { ...summaries.get(headRevision), headRevision: head, diffDigest: digest("corrected") });
  writerVisit = "new-writer";
  pass = "new-ship";
  read.runStart = async () => start;
  const next = await resolver.reviewed("item", pass, read);
  assert.equal(next.workspace.baseRevision, head);
  assert.equal(next.review.baseRevision, main);
  assert.equal(next.review.joinedMirror, undefined);
  assert.equal(next.review.diffDigest, digest("corrected"));
  const sent = await resolves();
  assert.equal(sent.headRevision, head);
  assert.equal(sent.baseRevision, main);
  assert.equal(git("diff", "--name-only", main, head), "ours");
  assert.doesNotMatch(sent.body, /main only/);
  await publish(sent);
  assert.equal((await resolves()).expectedOldRevision, head);
  `,
      ] as const,
  ),
  [
    "a reviewed change",
    `
  [main, head, pass] = [mains[0], works[1], "first"];
  const stage = { stageId: "review", traversalId: "reviewed" };
  read.item = async () => ({ route: [{ stageId: "work", traversalId: "w" }, stage, { stageId: "ship", traversalId: pass }] });
  const answer = { headRevision: head, diffDigest: digest("diff"), answer: "ask_owner" };
  read.review = async () => ({ ...stage, phase: "completed", headRevision: answer.headRevision, answer });
  const first = await joined();
  assert.match(first.body, /A second agent raised an objection/);
  answer.answer = "approve";
  assert.match((await resolves()).body, /No valid second review/);
  // The next review reads the checked copy of the join, and its yes is about that commit.
  Object.assign(stage, { traversalId: "again" });
  pass = "second";
  const { workspace, review } = await resolver.reviewed("item", "again", read);
  assert.equal(workspace.baseRevision, first.headRevision);
  assert.equal(join(root, ids.projectId, "joined", review.joinedMirror), first.mirror.path);
  Object.assign(answer, { headRevision: first.headRevision, diffDigest: review.diffDigest });
  assert.match((await resolves()).body, /A second agent reviewed this change/);
  // Another join takes a yes away, but never an objection to the join before it.
  main = mains[1];
  await joined();
  assert.match((await resolves()).body, /No valid second review/);
  answer.answer = "ask_owner";
  assert.match((await resolves()).body, /A second agent raised an objection/);
`,
  ],
  [
    "a change with a paragraph and a list",
    `
  [main, head, pass] = [mains[0], works[2], "first"];
  const first = await joined();
  main = mains[1];
  const after = await joined({ ...proofOf(first), baseSha: first.baseRevision });
  assert.equal(after.body, first.body);
  assert.match(first.body, /## Summary\\n\\n> The final explanation\\.\\n>\\n> - Keep both parts/);
`,
  ],
  [
    "a joined change",
    `
  [main, head, pass] = [mains[0], works[0], "first"];
  const first = await joined();
  assert.equal(first.expectedOldRevision, null);
  await returned(first);
  await corrects(works[1]);
  main = mains[1];
  summaries.get(head).checks = [{ command: "pnpm one", end: { variant: "exited", exitCode: 1 } }];
  const second = await joined();
  updates(second, first);
  assert.match(second.body, /before the join.*FAILED with exit code 1: \`pnpm one\`/s);
  assert.doesNotMatch(second.body, /pnpm two/);
  assert.deepEqual(second.published.commits.map(({ message }) => message), ["First", "Second"]);
  const facts = await resolver.facts({ scope: scope() }, second, read, first);
  assert.deepEqual(facts.critical.afterRed, { headRevision: first.headRevision, paths: ["ours"] });
  assert.deepEqual(facts.critical.files.map(({ path }) => path), ["ours"]);
  // The join ran no command, so the results of the agent's own commit count, and so does a missing one.
  assert.deepEqual(facts.critical.commands, [
    { command: "pnpm one", end: { variant: "exited", exitCode: 1 } },
    { command: "pnpm two" },
  ]);
  // Main moves once more after the new push.
  main = mains[2];
  const third = await joined({ ...proofOf(second), baseSha: second.baseRevision });
  updates(third, second);
  assert.deepEqual(third.published.commits.map(({ message }) => message), ["First", "Second", "Join the updated target branch"]);
  await returned(third);
  await corrects(works[2]);
  updates(await joined(), third);
`,
  ],
  [
    "a pushed change joined after the host refreshed the pull request base",
    `
  [main, head, pass] = [mains[0], works[0], "first"];
  const input = await joined({ ...proofOf({ headRevision: head }), baseSha: main });
  assert.equal(input.previousBaseSha, main);
  assert.deepEqual(await resolver.resolve({ scope: scope() }, read, input), input);
`,
  ],
  [
    "a change joined after its push",
    `
  [main, head, pass] = [mains[0], works[0], "first"];
  const pushed = { headRevision: head, baseRevision: began };
  const first = await joined({ ...proofOf(pushed), baseSha: began });
  updates(first, pushed);
  // The owner sends it back before it is pushed. Main is back where it was, and the pushed join still has to be followed.
  history.push({ kind: "sent_back", number: 1, recordId: "owner" });
  await corrects(works[1]);
  main = began;
  const second = await joined();
  updates(second, pushed);
  await returned(second);
  await corrects(works[2]);
  main = mains[1];
  updates(await joined(), second);
`,
  ],
  [
    "a change that nobody joined",
    `
  [main, head, pass] = [began, works[0], "first"];
  const first = { headRevision: head, baseRevision: began };
  await returned(first);
  await corrects(works[1]);
  assert.deepEqual(await joined(), { variant: "unmoved" });
  assert.equal((await resolves()).expectedOldRevision, first.headRevision);
  main = mains[0];
  updates(await joined(), first);
  // The correction and main can't both have their way.
  joins.length = 0;
  main = mains[4];
  assert.equal((await joined()).reason, "base_clash:ours");
`,
  ],
] as const)
  test(`the correction of ${name} updates its pull request and holds only the agent's work`, (t) => {
    const root = mkdtempSync(join(tmpdir(), "factory-rounds-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const source = join(root, "source");
    mkdirSync(source);
    const run = (input: string, ...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
        cwd: source,
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
        encoding: "utf8",
        input,
      }).trim();
    run("", "init", "--bare", "--template=", "-q");
    const make = (subject: string, ours: string, theirs: string, parent?: string) => {
      const blob = (text: string) => run(text, "hash-object", "-w", "--stdin");
      const github = run(`100644 blob ${blob(theirs)}\tmain.yml\n`, "mktree");
      const tree = run(`040000 tree ${github}\t.github\n100644 blob ${blob(ours)}\tours\n`, "mktree");
      return run("", "commit-tree", tree, "-m", subject, ...(parent ? ["-p", parent] : []));
    };
    const began = make("Began", "0", "nothing");
    const chain = (subjects: readonly string[], side: (i: number) => readonly [string, string]) => {
      const ids: string[] = [];
      for (const [i, subject] of subjects.entries()) ids.push(make(subject, ...side(i + 1), ids.at(-1) ?? began));
      return ids;
    };
    const works = chain(["First", "Second", "Third\n\nThe final explanation.\n\n- Keep both parts."], (i) => [
      `${i}`,
      "nothing",
    ]);
    const mains = chain(["Main 1", "Main 2", "Main 3", "Main 4"], (i) => ["0", `main only ${i}`]);
    mains.push(make("Main clash", "other", "main only 3", mains.at(-1)));
    execFileSync(process.execPath, ["--input-type=module", "-"], {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, GIVEN: JSON.stringify({ root, source, began, mains, works }) },
      input: [ITEM, STEPS, PUBLICATION, script].join("\n"),
    });
  });

// Why: the reviewer is chosen by these names, so whoever wrote a part of the change must be among them.
test("a change that another provider corrected names both writers without helpers", (t) => {
  const root = mkdtempSync(join(tmpdir(), "factory-writers-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(source);
  const script = `
  pass = "ship";
  history.push({ kind: "sent_back", number: 1, recordId: "owner" });
  summaries.set("second", { files: [], baseRevision: began, diffDigest: digest("diff"), labels });
  read.itemAttemptUsage = async () => [{ traversalId: "earlier", stageId: null }];
  const run = (runId, provider) => [{ runId, provider, phase: "completed", assignmentId: "writer", headRevision: runId }];
  read.traversalRuns = async (_, id) => (id === "earlier" ? run("first", "one") : run("second", "other"));
  const { writers } = await resolver.reviewed("item", pass, read);
  assert.equal(writers.delegated, false);
  assert.deepEqual(writers.providers.toSorted(), ["one", "other"]);
`;
  execFileSync(process.execPath, ["--input-type=module", "-"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, GIVEN: JSON.stringify({ root, source, began: "began", mains: [], works: [] }) },
    input: [ITEM, script].join("\n"),
  });
});
