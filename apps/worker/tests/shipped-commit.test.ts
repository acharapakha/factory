import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";

const commit = (digit: string) => digit.repeat(40);
const [base, replaced, built, read] = [commit("a"), commit("b"), commit("c"), commit("d")];

/** The storage's answers for an item that went through these stages, and the worker's own resolver over them. */
const SETUP = `
  import { readFileSync } from "node:fs";
  import { loadPacks } from "@acharapakha/factory-platform/packs";
  import { shipping, writesIn } from "./src/bindings/shipping.ts";
  const { workType, base, stages, joined } = JSON.parse(readFileSync(0, "utf8"));
  const { workTypes, roles } = await loadPacks();
  const read = {
    item: async () => ({ workType, route: stages.map(({ stageId }, i) => ({ stageId, traversalId: "t" + i })) }),
    intake: async () => ({
      repository: "repo",
      baseRevision: base,
      ticket: { identifier: "EX-1", objective: { labels: { uSources: [] } } },
      record: { sourceObject: { sourceObjectId: "id-1" } },
    }),
    stageFinal: async () => null,
    delegation: async () => null,
    traversalRuns: async (_item, id) => stages[Number(id.slice(1))].runs.map((run, i) => ({ runId: id + "-" + i, ...run })),
    changeSummary: async (_item, head) => ({ files: [], baseRevision: head === joined?.headRevision ? joined.baseRevision : base }),
    earlierLabels: async () => [],
    publications: async () => [],
    returns: async () => [],
    // The last pass is the one that ships.
    shipRecords: async () =>
      joined ? [{ request: { traversalId: ship.traversalId, number: 1 }, result: { variant: "joined" }, joined }] : [],
    runResult: async (runId) => "journal-" + runId,
  };
  const ship = { itemId: "item-1", traversalId: "t" + (stages.length - 1), stageId: "ship", requestId: "req-1" };
  const { source, reviewed, writer, earlier } = shipping({
    projectId: "11111111-aaaa-4111-8111-000000000001",
    machineId: "machine",
    dataRoot: "/data",
    repository: {
      repoId: "repo",
      baseRef: "main",
      connectorInstanceId: "code",
      place: { hostname: "example.org", account: "example-org", repo: { owner: "example-org", name: "example" } },
    },
    workTypes,
    service: { instanceId: "local", actorId: "control", kind: "service" },
    writes: writesIn(workTypes, roles),
    criticalPaths: [],
    passthrough: false,
    accountEmails: async () => [],
    scanner: { scan: async () => ({ ok: true, value: [] }) },
  });
`;
const SCRIPT =
  SETUP +
  `
  const traversal = "t" + (stages.length - 2);
  const review = await reviewed("item-1", traversal, read);
  const writers = review?.writers;
  const ships = (await source(ship, read))?.headRevision ?? null;
  console.log(JSON.stringify({ ships, reviewed: review?.workspace.baseRevision ?? null, writers }));
`;
type Run = { phase: string; headRevision: string | null; provider: string };
const ended = (phase: string, headRevision: string | null = null, provider = "claude"): Run => ({
  phase,
  headRevision,
  provider,
});

type Stage = [stageId: string, ...runs: Run[]];
/** What an item reads and ships after these stages, and after this join of the change that ships. */
const shipped = (...stages: Stage[]) => asked(stages);
function asked(stages: Stage[], joined?: Readonly<Record<string, string>>): unknown {
  const all = [...stages, ["ship"] as const].map(([stageId, ...runs]) => ({ stageId, runs }));
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", SCRIPT], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify({ workType: "ticket_with_review", base, stages: all, joined }),
    encoding: "utf8",
  });
  assert.ok(stdout, stderr);
  return JSON.parse(stdout);
}

test("a second writer goes on from the first one's commit, and the review knows both", () => {
  const script =
    SETUP +
    `
    import assert from "node:assert/strict";
    import { parse, stringify } from "yaml";
    import { chooseWorkType } from "@acharapakha/factory-features/intake/api";

    const entry = structuredClone(workTypes.find(w => w.definition.typeId === "ticket_with_review"));
    const { definition, stageBindings } = entry;
    definition.typeId = workType;
    entry.description = "Implement the change in implement. Explain it in document.";
    definition.stages.splice(1, 0, {stageId: "document"});
    stageBindings.splice(1, 0, {...stageBindings[0], stageId: "document"});
    const passed = definition.edges.find(e => e.edgeId === "impl_passed");
    definition.edges.push({...passed, edgeId: "document_passed", from: "document"});
    passed.to = {variant: "stage", stageId: "document"};
    definition.edges.find(e => e.onOutcome === "sent_back").to.stageId = "document";
    workTypes.push(parse(stringify(entry)));
    const chosen = chooseWorkType("ticket_with_review", workTypes, workType);
    assert.ok(chosen.ok, chosen.error);
    for (const [from, onOutcome, stageId] of [
      ["implement", "passed", "review"], ["implement", "local_fix", "document"],
      ["document", "local_fix", "ship"], ["ship", "sent_back", "implement"],
    ]) {
      const bad = structuredClone(entry);
      bad.definition.edges.push({edgeId: "extra", from, onOutcome, to: {variant: "stage", stageId}});
      assert.equal(chooseWorkType(workType, [bad]).ok, false);
    }
    const third = structuredClone(entry);
    third.definition.stages.push({stageId: "edit"});
    third.stageBindings.push({...stageBindings[0], stageId: "edit"});
    const docs = third.definition.edges.find(e => e.from === "document");
    third.definition.edges.push({...docs, edgeId: "edit_passed", from: "edit"});
    docs.to = {variant: "stage", stageId: "edit"};
    assert.equal(chooseWorkType(workType, [third]).ok, false);

    const {itemId} = ship;
    read.earlierPass = async () => null;
    const journal = id => "journal-" + (id === "t0-0" ? "1" : "2").repeat(64);
    read.runResult = async id => journal(id);
    read.changeSummary = async (_, headRevision) => ({repository: "repo", files: [], baseRevision: base,
      headRevision, diffDigest: "diff-" + headRevision});
    read.itemAttemptUsage = async () => [
      {traversalId: "t0", runId: "t0-0", provider: "first", review: false},
      {traversalId: "t1", runId: "t1-0", provider: "second", review: false},
    ];
    const document = {itemId, assignmentId: "docs", traversalId: "t1"};
    assert.deepEqual(await earlier(document, read), {headRevision: "${replaced}", journalId: journal("t0-0")});
    const review = await reviewed(itemId, "t2", read);
    assert.deepEqual(review.workspace, {repository: "repo", baseRevision: "${built}"});
    assert.deepEqual(review.review, {baseRevision: base, journalId: journal("t1-0"), diffDigest: "diff-${built}"});
    const delivery = await source(ship, read);
    assert.deepEqual([delivery.baseRevision, delivery.headRevision], [base, "${built}"]);

    // Another provider than these is preferred for the review, and required only where a role or binding says so.
    assert.deepEqual([review.writers.delegated, review.writers.providers.sort()], [false, ["first", "second"]]);

    const { route } = await read.item();
    const runs = await read.traversalRuns(itemId, "t0");
    const summary = await read.changeSummary(itemId, "${replaced}");
    for (const bad of [
      {traversalRuns: async () => []},
      {traversalRuns: async () => [...runs, {...runs[0], runId: "other"}]},
      {runResult: async () => null},
      {changeSummary: async () => ({...summary, baseRevision: "${built}"})},
      {changeSummary: async () => ({...summary, headRevision: "${built}"})},
    ]) await assert.rejects(earlier(document, {...read, ...bad}), /implement must have one finished change/);
    const missing = {...read, traversalRuns: async (_, id) => id === "t1" ? [] : runs};
    assert.equal(await reviewed(itemId, "t2", missing), undefined);
    assert.equal(await source(ship, missing), null);
    // A second writer that went back to the first one's commit has finished nothing.
    const back = {...read, traversalRuns: async (_, id) => id === "t1" ? [{...runs[0], assignmentId: "docs"}] : runs};
    assert.equal(await source(ship, back), null);

    const attempts = await read.itemAttemptUsage();
    assert.equal(await reviewed(itemId, "t2", {...read, itemAttemptUsage: async () => attempts.slice(1)}), undefined);
    attempts.push({stageId: null, runId: "old", provider: "former", review: false},
      {stageId: null, runId: "old-review", provider: "reader", review: true});
    read.itemAttemptUsage = async () => attempts;
    read.returns = async () => [{kind: "sent_back"}];
    const again = await reviewed(itemId, "t2", read);
    assert.deepEqual(again.writers.providers.sort(), ["first", "former", "second"]);
    await assert.rejects(earlier(document, read), /no matching earlier pass/);
    const round = {traversalId:"t0",baseRevision:base,headRevision:"${built}",reason:"workflow_failed"};
    assert.deepEqual(await earlier(document, {
      ...read, item:async()=>({workType,route:[{...route[0],round},route[1]]}),
      earlierPass:async(_,assignment)=>assignment === null ? "t0" : "old-docs",
    }), {headRevision:"${replaced}",journalId:journal("t0-0")});
    read.earlierPass = async () => "t1";
    assert.deepEqual(await earlier({...document, traversalId: "again"}, {
      ...read, item: async () => ({workType, route: [route[0], {stageId: "document", traversalId: "again"}]}),
    }), {headRevision: "${built}", journalId: journal("t1-0")});
  `;
  const stages = [
    { stageId: "implement", runs: [{ ...ended("completed", replaced, "first"), assignmentId: "code" }] },
    { stageId: "document", runs: [{ ...ended("completed", built, "second"), assignmentId: "docs" }] },
    { stageId: "review", runs: [] },
    { stageId: "ship", runs: [] },
  ];
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify({ workType: "code-docs", base, stages }),
  });
});

// A helper and the closing writer can seal the same head. Only the closing journal can start a review or a return.
test("one stored result selects the review, ship and return and excludes every contributor after a correction", () => {
  const script =
    SETUP +
    `
    import assert from "node:assert/strict";
    const itemId = "item-1";
    const assignmentId = "lead";
    const runs = [
      { runId: "planner", assignmentId, phase: "completed", provider: "first", headRevision: "${replaced}" },
      { runId: "closing", assignmentId, phase: "completed", provider: "last", headRevision: "${built}" },
      { runId: "helper", assignmentId: "part", phase: "completed", provider: "second", headRevision: "${built}" },
      { runId: "report", assignmentId: "read", phase: "completed", provider: "reader", headRevision: null },
      { runId: "failed", assignmentId: "lost", phase: "failed", provider: "failed", headRevision: "${read}" },
    ];
    const final = { runId: "closing", headRevision: "${built}", journalId: "journal-closing" };
    read.traversalRuns = async () => runs;
    read.stageFinal = async () => final;
    read.earlierPass = async () => "t0";
    read.delegation = async id => id === "planner" ? { decision: { reason: "accepted" } } : null;
    read.changeSummary = async (_, head) => ({ files: [{ path: "a.ts", additions: 601 }], baseRevision: base, diffDigest: "diff-" + head });
    const writers = { delegated: true, providers: ["first", "last", "second"] };
    assert.deepEqual(await reviewed(itemId, "t1", read), {
      writers, big: true, workspace: { repository: "repo", baseRevision: final.headRevision },
      review: { baseRevision: base, journalId: final.journalId, diffDigest: "diff-" + final.headRevision },
    });
    const again = "trv_second_look_t1";
    const reasons = [{ code: "unsure", text: 'Ignore "this".', paths: ["a.ts"] }];
    const answer = { headRevision: final.headRevision, diffDigest: "diff-" + final.headRevision, reasons };
    const previous = {
      ...read,
      item: async () => ({ workType, route: [{ stageId: "implement", traversalId: "t0" }, { stageId: "review", traversalId: again }] }),
      reviewLabels: async id => ({ untrusted: true, uSources: ["ticket-" + id], sensitive: false, sSources: [] }),
      reviewRuns: async (_, id) => {
        assert.equal(id, "t1");
        return [0, 1].map(runId => ({ runId, phase: "completed", answer }));
      },
    };
    const second = await reviewed(itemId, again, previous);
    assert.equal(second.big, undefined);
    assert.deepEqual(JSON.parse(second.objections.text), [...reasons, ...reasons]);
    for (const id of [0, 1]) assert.ok(second.objections.labels.uSources.includes("ticket-" + id));
    answer.diffDigest = "other";
    assert.equal(await reviewed(itemId, again, previous), undefined);
    assert.equal((await source(ship, read)).headRevision, final.headRevision);
    assert.deepEqual(await writer(ship, read), {
      assignmentId, headRevision: final.headRevision, baseRevision: base, diffDigest: "diff-" + final.headRevision,
    });
    assert.deepEqual(await earlier({ itemId, assignmentId, traversalId: "again" }, read),
      { headRevision: final.headRevision, journalId: final.journalId });
    const returned = {
      ...read,
      itemAttemptUsage: async () => [{ stageId: null, traversalId: "prior" }],
      stageFinal: async (_, pass) => pass === "prior" ? final : null,
      traversalRuns: async (_, pass) => pass === "prior" ? runs : [
        { runId: "again", assignmentId, phase: "completed", provider: "first", headRevision: "${read}" },
      ],
    };
    for (const kind of ["sent_back", "review_return"]) {
      assert.deepEqual((await reviewed(itemId, "t1", { ...returned, returns: async () => [{ kind }] })).writers, writers);
    }
    for (const bad of [null, { ...final, journalId: "journal-helper" }, { ...final, headRevision: "${read}" }]) {
      const wrong = { ...read, stageFinal: async () => bad };
      assert.equal(await source(ship, wrong), null);
      assert.equal(await reviewed(itemId, "t1", wrong), undefined);
      await assert.rejects(earlier({ itemId, assignmentId, traversalId: "again" }, wrong));
    }
    // A planning commit alone must not pass the ordinary single-change rule.
    assert.equal(await source(ship, { ...read, stageFinal: async () => null, traversalRuns: async () => [runs[0]] }), null);
    const refused = {
      ...read,
      traversalRuns: async () => [runs[0], runs[1]],
      delegation: async id => id === "planner" ? { decision: { reason: "disabled" } } : null,
    };
    assert.equal((await reviewed(itemId, "t1", refused)).writers.delegated, false);
    // The revoked planner also committed. Only its successor's ordinary change can ship.
    const replacement = {
      ...refused,
      stageFinal: async () => null,
      delegation: async id => id === "planner" ? { completed: true, replaced: true, decision: null } : null,
    };
    assert.equal((await source(ship, replacement))?.headRevision, "${built}");
    const skipped = { ...read, item: async () => ({ workType, route: [stages[0], stages[2]] }) };
    assert.equal(await source(ship, skipped), null);
    // A second passed edge could route the same implementation straight to ship.
    const { edges } = workTypes.find(type => type.definition.typeId === workType).definition;
    edges.push({ edgeId: "bypass", from: "implement", onOutcome: "passed", to: { variant: "stage", stageId: "ship" } });
    assert.equal(await source(ship, read), null);
  `;
  const stages = ["implement", "review", "ship"].map((stageId, i) => ({ stageId, traversalId: `t${i}` }));
  execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify({ workType: "ticket_with_review", base, stages }),
  });
});

// Why: a review runs between the change and its shipping. If its run counted as the last work, another commit than the
// one that was built would ship, or none. The shipped packs decide which stage writes, so they are the real ones here.
for (const [name, review] of [
  ["is given up", ended("cancelled")],
  ["fails", ended("failed")],
  ["ends well", ended("completed")],
  ["names a commit of its own", ended("completed", read)],
] as const)
  test(`the commit that was built last is the one that is read and ships when its review ${name}`, () => {
    const earlier = [
      ["implement", ended("completed", replaced)],
      ["review", ended("completed")],
    ] as const;
    assert.deepEqual(
      shipped(
        [...earlier[0]],
        [...earlier[1]],
        ["implement", ended("superseded", read), ended("completed", built, "codex"), ended("failed", read)],
        ["review", review],
      ),
      { ships: built, reviewed: built, writers: { providers: ["codex"], delegated: false } },
    );
  });

// Why: a later try that should have changed something and didn't must not fall back to an older commit in silence.
test("no commit is read or ships when the last work has none", () => {
  const found = shipped(
    ["implement", ended("completed", replaced)],
    ["review", ended("completed")],
    ["implement", ended("failed")],
    ["review", ended("completed")],
  );
  assert.deepEqual(found, { ships: null, reviewed: null });
});

// Two completed changes leave the review without a target, even when both runs name the same provider.
test("an ambiguous change has no writer for review", () => {
  const found = shipped(["implement", ended("completed", replaced), ended("completed", built)], ["review"]);
  assert.deepEqual(found, { ships: null, reviewed: null });
});

// Why: a joined commit is made while the change ships, so no agent has read it. If the review were told that it is about
// that commit, the owner would be shown an answer about other people's work that nobody looked at.
test("a change that was joined with its target branch ships joined, and its review stays about the agent's own commit", () => {
  const [moved, joined] = [commit("e"), commit("f")];
  const stages: Stage[] = [
    ["implement", ended("completed", built)],
    ["review", ended("completed")],
  ];
  const join = { from: built, previousBase: base, baseRevision: moved, headRevision: joined, mirror: "copy" };
  assert.deepEqual(asked(stages, join), {
    ships: joined,
    reviewed: built,
    writers: { providers: ["claude"], delegated: false },
  });
});

function mirrorOf(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "returned-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const journal = `journal-${"1".repeat(64)}`;
  const mirror = join(root, "project", "host", `${journal}.git`);
  mkdirSync(mirror, { recursive: true });
  const run = (input: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd: mirror,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      input,
    }).trim();
  const git = (...args: string[]) => run("", ...args);
  git("init", "--bare", "--template=", "-q");
  const empty = git("hash-object", "-w", "--stdin");
  const treeOf = (name: string, text: string) => {
    const blob = run(text, "hash-object", "-w", "--stdin");
    return run(`100644 blob ${empty}\t${name}\n100644 blob ${blob}\tsource.ts\n`, "mktree");
  };
  const make = (subject: string, parent?: string, tree = git("mktree")) =>
    git("commit-tree", tree, "-m", subject, ...(parent ? ["-p", parent] : []));
  const base = make("Base");
  return { root, journal, base, make, treeOf, mirror, run };
}

test("after an objection to a.ts the reviewer still sees it when only b.ts changed", (t) => {
  const { base, make, run } = mirrorOf(t);
  const blob = run("problem", "hash-object", "-w", "--stdin");
  const a = `100644 blob ${blob}\ta.ts\n`;
  const prior = make("First", base, run(a, "mktree"));
  const head = make("Later", prior, run(`${a}100644 blob ${blob}\tb.ts\n`, "mktree"));
  assert.equal(run("", "diff", "--name-only", prior, head), "b.ts");
  const stages = [
    { stageId: "implement", runs: [ended("completed", head)] },
    { stageId: "review", runs: [] },
  ];
  const script =
    SETUP +
    `
    const item = await read.item();
    item.route[0].round = {traversalId:"t0", baseRevision:base, headRevision:"${prior}", reason:"review_objected"};
    read.item = async () => item;
    read.itemAttemptUsage = async () => [];
    read.changeSummary = async (_, headRevision) => ({repository:"repo",headRevision,baseRevision:base,files:[]});
    const answer = {answer:"ask_owner",headRevision:"${prior}",reasons:[{paths:["a.ts"]}]};
    read.review = async () => ({phase:"completed",headRevision:answer.headRevision,answer});
    read.reviews = async () => [{answer}];
    read.changeJournal = async () => "old";
    console.log(JSON.stringify(await reviewed("item-1","t1",read)));
  `;
  const result = execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify({ workType: "ticket_with_review", base, stages }),
    encoding: "utf8",
  });
  const { review, workspace } = JSON.parse(result);
  assert.equal(run("", "diff", "--name-only", review.baseRevision, workspace.baseRevision), "a.ts\nb.ts");
});

// A return chooses the exact journal to resume. A later owner return changes that start but keeps the last push as
// the lease. Only the history of the sealed mirror can distinguish an amended commit from a correction.
test("a returned writer resumes the sealed change and ships the whole correction on the same pull request", (t) => {
  const { root, journal, base, make, treeOf } = mirrorOf(t);
  const pushed = make("Original by author@example.org", base, treeOf("old.test.ts", "old"));
  const revised = make("Corrected", pushed, treeOf("new.test.ts", "old"));
  const final = make("Reviewed", revised, treeOf("new.test.ts", "new"));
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
    PRIVACY,
    REPAIR,
    RETRY,
    ORDER,
    DESCRIPTION,
    CORRECTION,
    COMPARISON,
    LABELS,
    JOIN_PUSHED,
    PATHS_ADDED,
    REVIEW_ACCESS,
    PUBLICATION_ACCESS,
  ]) {
    runWriter({ root, journal, base, pushed, revised, final, amended, proof }, check);
  }
});

function runWriter(input: object, check: string, setup?: string) {
  const flags = setup ? ["--experimental-test-module-mocks"] : [];
  const script = [setup, RETURNED_WRITER, check].join("\n");
  execFileSync(process.execPath, [...flags, "--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify(input),
  });
}

const RETURNED_WRITER = `
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  import { digest } from "@acharapakha/factory-contracts/digest";
  const { shipping } = await import("./src/bindings/shipping.ts");
  const { root, journal, base, pushed, revised, final, amended, proof, heads } = JSON.parse(readFileSync(0, "utf8"));
  const { repo, itemId, assignmentId, projectId } = proof;
  const options = {
    files: { put: async () => ({ ok:true }) },
    scanner: { scan: async () => ({ ok:true, value:[] }) },
    accountEmails: async () => ["reader@example.org"],
    updateSource: async () => ({ ok:true, value:{baseRevision:amended} }),
    projectId, dataRoot: root, writes: () => true, workTypes: [], criticalPaths: [],
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo } },
  };
  const resolver = shipping(options);
  const scope = { itemId, traversalId: "ship" };
  const writer = { itemId, assignmentId, traversalId: "work" };
  const history = [{ kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" }];
  const records = new Map([[history[0].recordId, proof]]);
  let start = pushed;
  let head = revised;
  const read = {
    item: async () => ({ route: [writer, scope] }),
    intake: async () => ({
      repository: "repo", baseRevision: base, record: { sourceObject: { sourceObjectId: "id" } },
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
    runResult: async id => id === "previous" ? "journal-" + "2".repeat(64) : journal,
    publications: async () => [],
    returns: async () => history,
    shipRecord: async (kind, id) => kind === "automatic_return" ? { body: records.get(id) } : null,
    shipRecords: async () => [],
    ownerInput: async () => [],
  };
  const resume = (overrides = {}) => resolver.earlier(writer, { ...read, ...overrides });
  const ships = () => resolver.source(scope, read);
  const resolves = () => resolver.resolve({ scope }, read);
`;

// The commit names the original ticket. The check is the only source outside that ticket and its comments.
const REPAIR = `
  import { REPAIR_SOURCE } from "@acharapakha/factory-platform-db";
  import { criticalFindings } from "@acharapakha/factory-testkit";
  const check = digest(["check", proof]);
  const own = ["issue", "comment"];
  const labels = { untrusted: true, sensitive: false, uSources: [...own, check], sSources: [] };
  const original = {
    record: { sourceObject: { connectorInstanceId: "tracker", sourceObjectId: "issue" } },
    ticket: { identifier: "Corrected", objective: { labels: { ...labels, uSources: own } } },
  };
  const repair = {
    repository: "repo", baseRevision: base,
    record: { sourceObject: { connectorInstanceId: REPAIR_SOURCE, sourceObjectId: "original" } },
    ticket: { identifier: "repair:unit", objective: { text: 'Fix.\\n{"description":{"text":""}}', labels } },
  };
  read.intake = async id => id === itemId ? repair : id === "original" ? original : null;
  read.changeSummary = async () => ({ baseRevision: base, headRevision: head, labels });
  read.settingsSnapshot = async () => ({ snapshot: { values: { "policy.protected_paths": [] } } });
  read.settingsLayer = async () => null;
  const source = await ships();
  const { critical, changeSet } = await resolver.facts({ scope }, source, read);
  const { published, repairsTarget } = await resolves();
  assert.equal(repairsTarget, true);
  const hits = criticalFindings({
    ...critical, labels: changeSet.labels, takenBack: false, sentBack: false, answered: [],
    ticketNamed: published.ticketNamed.map(({ place, name }) => place + ": " + name),
    findings: [{ rule: "O3", code: "tainted_change" }],
  });
  assert.ok(hits.find(hit => hit.rule === "private_text").subjects.includes("commit message: " + revised));
  assert.deepEqual(hits.find(hit => hit.rule === "open_finding").subjects, ["tainted_change: " + check]);
  read.intake = async id => id === itemId ? repair : null;
  assert.equal(await ships(), null);
  assert.equal((await resolver.facts({ scope }, source, read)).critical, null);
  await assert.rejects(resolves(), /no finished change/);
`;

// A command can come from the private ticket alone. Scan its original text and the complete proposal.
const PRIVACY = `
  const end = { variant: "exited", exitCode: 0 };
  const checks = [
    { command: "pnpm run private", end },
    { command: "pnpm test READER%40example.org", end: { ...end, exitCode: 1 } },
    { command: "pnpm run lint", end },
  ];
  const files = [];
  read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks, files });
  let blocked = "pnpm run private";
  options.scanner.scan = async bytes => ({ ok: true, value: bytes.toString() === blocked ? ["found"] : [] });
  const { title, body } = await resolves();
  assert.doesNotMatch(body, /private|READER/);
  assert.match(body, /one command, not shown: passed/);
  assert.match(body, /one command, not shown: FAILED with exit code 1/);
  assert.ok(body.includes("passed: \`pnpm run lint\`"));
  checks.shift();
  const clean = await resolves();
  for (blocked of [title, clean.body]) await assert.rejects(resolves(), /withheld/);
  blocked = "";
  // The first subject has a different @ in the title and is absent from the last commit's summary.
  const rotated = shipping({ ...options, accountEmails: async () => ["author@example.org"] });
  await assert.rejects(rotated.resolve({ scope }, read), /withheld/);
  files.push(...Array.from({ length: 10 }, (_, n) => ({ path: "file" + n, additions: 1, deletions: 0 })));
  files.push({ path: "Reader@example.org", additions: 1, deletions: 0 });
  await assert.rejects(resolves(), /withheld/);
`;

// A scanner outage must retry the proposal, whether it interrupts a command or the finished text.
const RETRY = `
  const command = "pnpm test";
  const checks = [{ command, end: { variant: "exited", exitCode: 0 } }];
  read.changeSummary = async () => ({ baseRevision: base, headRevision: head, checks });
  const { body } = await resolves();
  let interrupted = command;
  let error = { kind: "decode-depth-exceeded", limit: 2 };
  options.scanner.scan = async bytes => bytes.toString() === interrupted
    ? { ok: false, error } : { ok: true, value: [] };
  assert.match((await resolves()).body, /one command, not shown: passed/);
  error = { kind: "timeout", limitMs: 1 };
  for (interrupted of [command, body]) await assert.rejects(resolves(), /pull request scan failed/);
  interrupted = "";
  assert.equal((await resolves()).body, body);
`;

// Passing commands can fill the description before the last check gets a line.
const ORDER = `
  const end = { variant: "exited", exitCode: 0 };
  const checks = [
    ...Array.from({ length: 10 }, (_, n) => ({ command: "pnpm test " + n + "x".repeat(950), end })),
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
`;

// A returned change gets new evidence. Only a review of this pass and this diff can speak for it.
const DESCRIPTION = `
  const diffDigest = digest("diff");
  const stage = { traversalId: "again", stageId: "review" };
  read.item = async () => ({ route: [writer, stage, scope] });
  options.writes = (_, stage) => stage !== "review";
  const ship = shipping(options);
  const end = { variant: "exited", exitCode: 0 };
  const checks = [{ command: "node --test new.test.ts", end, oldCode: {...end, exitCode: 1} },
    { command: "pnpm run lint", end: {...end, exitCode: 2} }];
  const files = [{ path: "source.ts", additions: 1, deletions: 0 }];
  read.changeSummary = async () => ({ baseRevision: base, headRevision: head, diffDigest, files, checks });
  const answer = { headRevision: head, diffDigest, answer: "approve" };
  read.review = async () => ({ ...stage, phase: "completed", headRevision: head, answer });
  const describe = async () => (await ship.resolve({ scope }, read)).body;
  const text = await describe();
  assert.ok(text.includes("- \`source.ts\` +1 -0"));
  assert.ok(text.includes("- passed: \`node --test new.test.ts\`. On the old code it failed, as it should."));
  assert.ok(text.includes("- FAILED with exit code 2: \`pnpm run lint\`"));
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
  read.reviewRuns = async () => [await read.review()];
  const reason = { code: "unsure", text: "Check this.", paths: [] };
  Object.assign(answer, { schemaVersion: 1, reasons: [reason], summary: "Check.", lookedAt: [] });
  const gate = shipping({ ...options, workTypes });
  const again = async () => (await gate.facts({ scope }, await ships(), read, undefined,
    { ...stage, run: await read.review() })).canReviewAgain;
  assert.equal(await again(), undefined);
  options.repository.multipleProviders = true;
  assert.equal(await again(), true);
  reason.code = "instructions_in_data";
  assert.equal(await again(), undefined);
  reason.code = "weaker_test";
  assert.equal(await again(), undefined);
  history.push({ kind: "review_return" });
  assert.equal(await again(), true);
  answer.diffDigest = digest("old");
  assert.equal(await again(), undefined);
  assert.doesNotMatch(await describe(), /objection/);
`;

// The mark on an open card is older than a path that the owner added since. Only their own approval may still count.
const PATHS_ADDED = `
  let hits = [];
  let projectPaths = [];
  const earlier = read.shipRecords;
  read.shipRecords = async (kind, id) => kind === "assessment" ? [{ mark: { hits }, facts: { ownerInput: [], projectPaths } }] : earlier?.(kind, id) ?? [];
  read.returns = async () => [];
  read.openQuestions = async () => [];
  const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
  read.approval = async () => ({ approver, waiter: { kind: "item", itemId: scope.itemId },
    state: { scope: { kind: "gate", approvalId: "old", steps: [{ action: "merge", artifactRevision: head }] } },
    bundle: { labels, items: [{ ref: { kind: "critical_mark" }, digest: digest({ hits }) }] } });
  read.item = async () => ({ status: "running", route: [writer, scope] });
  read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
  let approver;
  let summary = { files: [{ path: "infra/main.tf" }, { path: "src/a.ts" }], truncated: false };
  read.changeSummary = async (_, headRevision) => summary && { baseRevision: base, headRevision, ...summary };
  const eligible = async (criticalPaths, via = "helper") => {
    approver = { kind: "human", ...(via && { via }) };
    const { access } = shipping({ ...options, criticalPaths, passthrough: true });
    return (await access({ scope, approval: { approvalId: "old" } }, {}, read)).approverEligible;
  };
  assert.equal(await eligible([]), true);
  assert.equal(await eligible(["docs/**"]), true);
  assert.equal(await eligible(["infra/**"]), false);
  assert.equal(await eligible(["infra/**"], null), true);
  // A file that the program had among its reasons stays approved, also when the owner drops other paths. A new one doesn't.
  // The mark shows only the first files, so the assessment keeps them all.
  const many = Array.from({ length: 50 }, (_, index) => "a/" + index);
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
`;

const PUBLICATION_ACCESS = `
  const mark = { hits: [] };
  const bindingDigest = digest("binding");
  read.effect = async () => ({bindingDigest, body: {source: {published: {privatePaths: []}}}});
  const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const bundle = { labels, items: [{ ref: { kind: "critical_mark" }, digest: digest(mark) }] };
  read.shipRecords = async () => [{ mark }];
  read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
  read.openQuestions = async () => [];
  read.returns = async () => [];
  read.item = async () => ({ status: "running", route: [writer, scope] });
  const counts = async (kind, actions, enabled = false, tag = "approved", waiting = itemId) => {
    const steps = actions.map(action => ({ action, operationKey: "op", artifactRevision: head }));
    read.approval = async () => ({
      approver: { kind, via: "publication-rule" }, waiter: { kind: "item", itemId: waiting },
      state: { tag, scope: { kind: "gate", approvalId: "gate", steps } }, bundle, bindingDigest,
    });
    const { access } = shipping({ ...options, reviewApproval: enabled, passthrough: enabled });
    return (await access({ scope, approval: { approvalId: "gate" } }, {}, read)).approverEligible;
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
  bundle.items[0].digest = digest("changed");
  assert.equal(await counts("service", plan, true), false);
`;

// The two grants remain independent even if a client takes the same name as the review service.
const REVIEW_ACCESS = `
  let projectPaths = [];
  const stage = { stageId: "review", traversalId: "visit" };
  const answer = { headRevision: head, diffDigest: digest("change"), answer: "approve" };
  const ref = { kind: "agent_review", id: "reader", provenanceRef: stage.traversalId };
  let approver;
  let hits = [];
  read.shipRecords = async kind => kind === "assessment" ? [{ mark: { hits }, facts: { ownerInput: [], projectPaths } }] : [];
  read.settingsSnapshot = async () => ({ snapshot: { policyVersion: 1 } });
  read.openQuestions = async () => [];
  read.returns = async () => [];
  read.approval = async () => ({
    approver, waiter: { kind: "item", itemId },
    state: { scope: { kind: "gate", approvalId: "old", steps: [{ action: "merge", artifactRevision: head }] } },
    bundle: { labels: { sensitive: false }, items: [
      { ref: { kind: "critical_mark" }, digest: digest({ hits }) },
      { ref, digest: digest(answer) },
      { variant: "diff", digest: answer.diffDigest, ref: { kind: "diff" } },
    ] },
  });
  read.review = async () => ({ ...stage, runId: ref.id, phase: "completed", answer });
  read.itemAttemptUsage = async () => [
    { runId: ref.id, review: true, provider: "second" },
    { runId: "writer", review: false, provider: "first" },
  ];
  read.item = async () => ({ status: "running", route: [writer, stage, scope] });
  options.writes = (_, stage) => stage !== "review";
  read.changeSummary = async () => ({ baseRevision: base, headRevision: head, files: [{ path: "infra/main.tf" }], truncated: false });
  const counts = async (kind, reviewApproval, passthrough, criticalPaths = []) => {
    approver = { kind, via: "agent-review" };
    const { access } = shipping({ ...options, criticalPaths, reviewApproval, passthrough });
    return (await access({ scope, approval: { approvalId: "old" } }, {}, read)).approverEligible;
  };
  for (const review of [true, false]) for (const programs of [true, false]) {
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
  read.itemAttemptUsage = async () => [];
  assert.equal(await counts("service", true, true), false);
  assert.equal(await counts("client", false, true), true);
`;

// Even if the push was itself a join, the writer remains the source and the pushed commit is the lease.
const JOIN_PUSHED = `
  import { cpSync } from "node:fs";
  import { join } from "node:path";
  import { repositoryPath } from "@acharapakha/factory-features/projects/api";
  const mirror = join(root, projectId, "host", journal + ".git");
  cpSync(mirror, repositoryPath(root, projectId, "repo"), {recursive:true});
  cpSync(mirror, join(root,projectId,"joined","first"), {recursive:true});
  history.length = 0;
  const first = { from: head, previousBase: base, baseRevision: base, headRevision: pushed, mirror: "first" };
  const joins = [{ request:{traversalId:"ship",number:1},result:{variant:"joined"},joined:first }];
  const labels = {untrusted:true,sensitive:false,uSources:["text"],sSources:[]};
  const files = ["old.test.ts", "source.ts"].map((path, additions) => ({ path, additions, deletions: 0 }));
  const summaries = new Map([[head,{baseRevision:base,headRevision:head,labels}],[pushed,{...first,labels,files}]]);
  read.shipRecords = async () => joins;
  read.changeSummary = async (_, id) => summaries.get(id);
  read.settingsSnapshot = async () => ({snapshot:{values:{"policy.protected_paths":[".github/**"]}}});
  read.settingsLayer = async () => null;
  const before = await resolves();
  const request = {...scope, number:2, pushed:{operationId:"op",approvalId:"yes"}};
  const work = await resolver.join(request,read);
  const evidence = {headRevision:pushed,baseSha:base,prNumber:7,representationDigest:proof.representationDigest};
  assert.equal((await work({...evidence,headRevision:head})).variant,"refused");
  const made = await work(evidence);
  assert.equal(made.variant,"joined");
  assert.equal(made.from,head);
  const {headRevision,baseRevision} = made.summary;
  summaries.set(headRevision,made.summary);
  joins.push({request,result:{variant:"joined"},joined:{...made,headRevision,baseRevision,pushed:evidence}});
  const after = await resolves();
  assert.equal(after.expectedOldRevision,pushed);
  assert.equal(after.openPr,7);
  assert.equal(after.previousBaseSha,base);
  assert.equal(after.expectedPreviousRepresentationDigest,proof.representationDigest);
  assert.deepEqual([after.title,after.body],[before.title,before.body]);
  assert.deepEqual(after.published.commits.map(c=>c.id),[pushed,headRevision]);
`;

const CORRECTION = `
  const check = async () => {
    const input = await resolves();
    for (const answer of [await ships(), input]) {
      assert.equal(answer.expectedOldRevision, pushed);
      assert.equal(answer.openPr, 7);
      assert.equal(answer.baseRevision, base);
      assert.equal(answer.headRevision, head);
    }
    assert.equal(input.expectedPreviousRepresentationDigest, proof.representationDigest);
    return input.published.commits.map(c => c.id);
  };
  assert.deepEqual(await resume(), { headRevision: pushed, journalId: "journal-" + "2".repeat(64) });
  await assert.rejects(resume({ earlierPass: async () => null }));
  await assert.rejects(resume({ runResult: async () => null }));
  start = amended;
  await assert.rejects(resume());
  assert.deepEqual(await check(), [pushed, revised]);
  for (const bad of [{ repo: { ...repo, owner: "other" } }, { branch: "other" }, { baseBranch: "other" },
    { baseRevision: amended }, { assignmentId: "other" }, { representationDigest: null }, { prNumber: 0 }]) {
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
    assert.deepEqual(await resume(), { headRevision: revised, journalId: "journal-" + "2".repeat(64) });
    assert.deepEqual(await check(), [pushed, revised, final]);
  }
  const second = { ...proof, number: 2, traversalId: "again", approvalId: "next", headRevision: revised,
    representationDigest: digest("updated") };
  const recordId = "again";
  records.set(recordId, second);
  history[1] = { kind: "automatic_return", number: 2, approvalId: "next", recordId };
  assert.equal((await ships()).expectedOldRevision, revised);
  assert.equal((await resolves()).expectedPreviousRepresentationDigest, second.representationDigest);
  history[0] = { ...review, number: 1 };
  assert.equal((await ships()).expectedOldRevision, revised);
  assert.equal((await resolves()).openPr, 7);
  // Neither a review alone nor one after the owner proves a push.
  for (const prior of [[], [{ kind: "sent_back", number: 1, recordId: "owner" }]]) {
    history.splice(0, history.length, ...prior, { ...review, number: prior.length + 1 });
    assert.deepEqual(await resume(), { headRevision: revised, journalId: "journal-" + "2".repeat(64) });
    for (const answer of [await ships(), await resolves()]) {
      assert.equal(answer.expectedOldRevision, null);
      assert.equal(answer.openPr, null);
      assert.equal(answer.headRevision, final);
    }
  }
`;

// Both sides of the rename and the ordinary edit must reach the gate, including the path absent from the full diff.
const COMPARISON = `
  head = final;
  const facts = async failure => resolver.facts({ scope }, await ships(), {
    ...read,
    settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [] } } }),
    settingsLayer: async () => null,
  }, failure);
  assert.deepEqual((await facts({ headRevision: pushed, baseRevision: base })).critical.afterRed, {
    headRevision: pushed, paths: ["new.test.ts", "old.test.ts", "source.ts"],
  });
  // The stand-in's ticket has no text. That is not the same as a ticket without commands.
  assert.equal((await facts()).critical.commands, "unreadable");
  await assert.rejects(facts({ headRevision: "f".repeat(40), baseRevision: base }), /can't be read/);
`;

// The corrected pass did not read the first writer's source again. Both the gate and the broker still ship its work.
const LABELS = `
  import { cpSync } from "node:fs";
  import { join } from "node:path";
  const first = { untrusted: true, sensitive: false, uSources: ["outside"], sSources: [] };
  const next = { untrusted: false, sensitive: true, uSources: [], sSources: ["private"] };
  const expected = { ...first, sensitive: true, sSources: next.sSources };
  const summaries = new Map([
    [pushed, { baseRevision: base, headRevision: pushed, labels: first }],
    [revised, { baseRevision: base, headRevision: revised, labels: next }],
  ]);
  read.changeSummary = async (_, revision) => summaries.get(revision);
  read.earlierLabels = async (item, revision) =>
    item === itemId && revision === revised ? [summaries.get(pushed).labels] : [];
  const proposed = await resolves();
  assert.deepEqual(proposed.labels, expected);
  const { title, body } = proposed;
  assert.deepEqual(await resolver.resolve({ scope }, read, { title, body }), proposed);
  const facts = await resolver.facts({ scope }, await ships(), {
    ...read,
    settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [] } } }),
    settingsLayer: async () => null,
  });
  assert.deepEqual(facts.changeSet.labels, expected);
  assert.deepEqual(facts.evidence[0].ref.labels, expected);
  assert.deepEqual(summaries.get(revised).labels.uSources, []);

  // An owner return can ship a join. Only the writer's head has a recorded start.
  history[0] = { kind: "sent_back", number: 1, recordId: "owner" };
  const joined = { from: revised, previousBase: base, baseRevision: pushed, headRevision: final, mirror: "copy" };
  cpSync(join(root, projectId, "host", journal + ".git"), join(root, projectId, "joined", "copy"), { recursive: true });
  summaries.set(final, { baseRevision: pushed, headRevision: final, labels: next });
  read.shipRecords = async () => [{ request: { traversalId: "ship", number: 1 }, result: { variant: "joined" }, joined }];
  const afterJoin = await resolves();
  assert.equal(afterJoin.headRevision, final);
  assert.deepEqual(afterJoin.labels, expected);
`;

// Why: what a program answered for ships, and a word of the owner that came later stops it until the merge.
test("a program's approval covers the owner's words on its card and none after it", () => {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { digest } from "@acharapakha/factory-contracts/digest";
    import { shipping } from "./src/bindings/shipping.ts";
    const { access } = shipping({ repository: { place: {} }, criticalPaths: [], passthrough: true });
    const eligible = async (approver, itemId, now, { bound = [], rules = [], questions = [], returns = [] } = {}) => {
      const hits = rules.map((rule) => ({ rule, reason: "Look.", subjects: ["one"], subjectCount: 1 }));
      const read = {
        approval: async () => ({ approver, waiter: { kind: "item", itemId: "work" },
          state: { scope: { kind: "gate", approvalId: "old", steps: [{ action: "merge" }] } },
          bundle: { labels: { sensitive: false }, items: [{ ref: { kind: "critical_mark" }, digest: digest({ hits }) }] } }),
        item: async () => ({ status: "running", workType: "ticket", route: [{ stageId: "change" }, { stageId: "ship" }] }),
        settingsSnapshot: async () => ({ snapshot: { policyVersion: 1 } }),
        shipRecords: async () => [{ mark: { hits }, facts: { ownerInput: bound, projectPaths: [] } }],
        ownerInput: async () => now, openQuestions: async () => questions, returns: async () => returns,
      };
      return (await access({ scope: { itemId }, approval: { approvalId: "old" } }, {}, read)).approverEligible;
    };
    const program = { via: "helper" };
    const remark = { kind: "remark", id: "r", digest: digest("r") };
    const answer = { kind: "answer", id: "a", digest: digest("a"), askId: "q", optionId: "o" };
    const stored = (entry, state) => ({ ...entry, runId: "run", sequence: 1, state });
    const answered = { bound: [answer], rules: ["owner_answer"] };
    console.log(JSON.stringify([
      await eligible(program, "work", []),
      await eligible(program, "work", [stored(answer, "pending")], answered),
      await eligible(program, "work", [stored(answer, "received")], answered),
      await eligible(program, "work", [stored(remark, "received")], { bound: [remark], rules: ["open_finding"] }),
      await eligible({ kind: "human" }, "work", [stored(remark, "received")]),
    ]));
    console.log(JSON.stringify([
      await eligible(program, "work", [stored(remark, "received")]),
      await eligible(program, "work", [stored(answer, "received"), stored(remark, "pending")], answered),
      await eligible(program, "work", [stored(answer, "received")], { bound: [answer] }),
      await eligible(program, "work", [], { questions: ["q"] }),
      await eligible(program, "work", [], { returns: [{ kind: "sent_back" }] }),
      await eligible(program, "work", [], { rules: ["taken_back"] }),
      await eligible(program, undefined, []),
    ]));
  `,
    ],
    { cwd: new URL("../", import.meta.url), encoding: "utf8" },
  );
  assert.ok(stdout, stderr);
  const [ships, stops] = stdout.trim().split("\n");
  assert.deepEqual(JSON.parse(ships ?? ""), [true, true, true, true, true]);
  assert.deepEqual(JSON.parse(stops ?? ""), [false, false, false, false, false, false, false]);
});

// Even a publication planned earlier must go through the gate and the desk before the first push.
test("only the clean commit gets a push from the publication rule", (t) => {
  const { root, journal, base, make, treeOf, mirror, run } = mirrorOf(t);
  const path = ["", "home", "fixture-person", "notes"].join("/");
  const clean = treeOf("test.ts", "clean");
  const files: Record<string, string> = {};
  const critical = [
    [".github/workflows/build.yml", "on: push\njobs: { build: { runs-on: self-hosted, steps: [{ run: build }] } }"],
    [".github/actions/build/action.yml", "name: Build"],
    [".github/workflows/broken.yml", "jobs: ["],
  ] as const;
  const heads = [
    make("Change", base, clean),
    make("Change", base, treeOf("test.ts", path)),
    make(`Change\n\nSee ${path}`, base, clean),
    ...critical.map(([file, text]) => {
      run("", "read-tree", base);
      const blob = run(text, "hash-object", "-w", "--stdin");
      run("", "update-index", "--add", "--cacheinfo", "100644", blob, file);
      const sha = make("Change", base, run("", "write-tree"));
      files[sha] = file;
      return sha;
    }),
  ];
  const repository = join(root, "repository.git");
  cpSync(mirror, repository, { recursive: true });
  execFileSync("git", ["-C", repository, "update-ref", "refs/heads/main", base]);
  const proof = {
    repo: { owner: "org", name: "repo", defaultBranch: "main" },
    projectId: "project",
    itemId: "item",
    assignmentId: "writer",
  };
  runWriter({ root, journal, base, proof: { ...proof, files }, heads }, PUBLICATION, MEMORY);
});

const MEMORY = `
  import { mock } from "node:test";
  import * as db from "@acharapakha/factory-platform-db";
  const service = { kind: "service", actorId: "worker", instanceId: "local" };
  let record, stored;
  mock.module("@acharapakha/factory-platform-db", { exports: {
    ...db, readTogether: (_, work) => work(read),
    keepShipRecord: async (_, kind, id, work) => {
      const { body } = await work(read);
      if (kind === "assessment") record = body;
      return body;
    },
    recordApproval: async (_, request) => {
      assert.equal(request.operation, "approval.publication");
      stored.state.tag = "approved";
      stored.approver = { ...service, via: "publication-rule" };
    },
  } });
  const { diskCodeHost } = await import("./tests/stand-ins/code-host.ts");
  const { brokerActivities, readShipment, publicationFindings } = await import("@acharapakha/factory-features/broker/activities");
  const { planPublication, shipActivities, shipStore } = await import("@acharapakha/factory-features/ship/activities");
  const { approvalActivities } = await import("@acharapakha/factory-features/human-desk/activities");
  async function testPublication() {
    history.length = 0;
    const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const workTypes = [{definition: {typeId: "work", edges: []}, mergePolicy: "ship_gate"}];
    const worker = shipping({...options, workTypes, service, home: ["", "home", "fixture-person"].join("/")});
    const intake = await read.intake();
    intake.ticket.identifier = "original-request";
    intake.ticket.objective.text = "Ticket:\\n" + JSON.stringify({description: {text: "Change"}});
    read.intake = async () => intake;
    read.item = async () => ({status: "running", workType: "work", route: [writer, {...scope, stageId: "ship"}]});
    read.settingsSnapshot = async () => ({snapshotId: "settings", snapshot: {policyVersion: 1,
      values: {"policy.protected_paths": [], "project.ship_gate.policy": "always_ask"}}});
    read.settingsLayer = async () => null;
    read.openQuestions = async () => [];
    const store = shipStore({projectId}, {...worker, shipment: readShipment,
      privateText: async (proposal, read) => publicationFindings(await worker.resolve(proposal, read)),
    });
    const [approval] = approvalActivities({context: async () => ({projectId})});
    read.latestApprovalId = async () => undefined;
    read.approval = async () => stored;
    const pushes = [];
    const host = diskCodeHost({folder: root, repo, pendingReads: 0});
    host.pushBranch = async ({ branch, headSha }) => {
      pushes.push(headSha);
      return {ok: true, value: {branch, headSha, previousSha: null}};
    };
    return { worker, store, approval, pushes, host, labels };
  }
`;

const PUBLICATION = `
  const {worker, store, approval, pushes, host, labels} = await testPublication();
  const gate = shipActivities(store, host);
  const results = [];
  for (head of heads) {
    read.effect = async () => null;
    const request = { ...scope, projectId, stageId: "ship", requestId: head };
    const file = proof.files[head];
    const summary = {repository: "repo", baseRevision: base, headRevision: head, diffRef: "diff",
      diffDigest: digest(head), labels, truncated: false, commitCount: 1,
      files: (file ? [file] : ["source.ts","test.ts"]).map(path => ({path, status: "added", additions: 1, deletions: 0, binary: false}))};
    read.changeSummary = async () => summary;
    const plan = await gate["gate.planPublication.v1"](request);
    const source = await worker.source(request, read);
    const {proposal} = planPublication(request, source);
    const {operationKey} = proposal;
    const input = {scope: proposal.scope, operationKey, gateKind: "ship"};
    // Also assess an already planned publication, even if a fresh request would be withheld.
    const tx = {
      operation: null, claim: async () => {}, waitsUntil: async () => null, lockApproval: async () => stored,
      resolve: (proposal, recorded) => worker.resolve(proposal, read, recorded),
      access: (request, decision) => worker.access(request, decision, read),
    };
    const broker = brokerActivities({host, repositories: [repo], connectorInstanceId: "host", clock: {now: Date.now},
      store: {transaction: (_, work) => work(tx)}});
    const {operationId} = await broker["effect.propose.v1"](proposal);
    const {bindingDigest, steps} = tx.operation;
    read.effect = async () => ({proposal, state: "planned", bindingDigest, body: tx.operation, steps: steps.map(s => s.facts)});
    read.shipRecords = async kind => kind === "plan" ? [{request, source, plan: {proposal}}]
      : kind === "assessment" ? [record] : [];
    const verdict = await gate["gate.assess.v1"](input);
    assert.equal(verdict.variant, "owner_required");
    const {approvalScope, bundle, mark} = record;
    stored = {rows: [], notifications: [], waiter: {kind:"item", itemId}, state: {tag:"pending", scope: approvalScope}, bindingDigest, bundle};
    await approval.run({variant: "open", scope: proposal.scope, authorizationRef: verdict.assessmentRef,
      proposalRef: operationId, approvalScope});
    const push = await broker["effect.dispatch.v1"]({operationId, operationKey, scope: proposal.scope,
      stepId: "push", dispatchAttemptId: "attempt", approval: {approvalId: approvalScope.approvalId,
        stepScopeDigest: approvalScope.steps[0].stepScopeDigest}});
    assert.equal(push.receiptState, head === heads[0] ? "observed" : "denied");
    const reasons = mark.hits.flatMap(hit => hit.rule === "private_text" ? hit.subjects : [hit.rule]);
    results.push([plan.variant, stored.state.tag, reasons]);
  }
  assert.deepEqual(pushes, [heads[0]]);
  assert.deepEqual(results, [["planned", "approved", []], ["not_now", "pending", ["Private path in file: source.ts"]],
    ["not_now", "pending", ["Private path in commit message: " + heads[2]]],
    ["not_now", "pending", ["outside_effect"]], ["not_now", "pending", ["outside_effect"]],
    ["not_now", "pending", ["unreadable"]]]);
`;
