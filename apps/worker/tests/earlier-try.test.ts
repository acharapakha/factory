// Which change a new round of an item is given, with the worker's own resolver.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const SETUP = `
  import assert from "node:assert/strict";
  import { digest } from "@acharapakha/factory-contracts/digest";
  import { shipping } from "./src/bindings/shipping.ts";
  const labels = { untrusted: true, sensitive: false, uSources: ["website"], sSources: [] };
  const [base, head, moved, joined] = ["0", "1", "2", "3"].map((c) => c.repeat(40));
  const [diff, joinedDiff] = [digest("diff"), digest("joined diff")];
  const { carry, lastChange, reviewed, writer } = shipping({
    projectId: "project", dataRoot: "/data", criticalPaths: [], writes: (_, stage) => stage === "work",
    workTypes: [{ definition: { typeId: "work", edges: [] } }],
    accountEmails: async () => ["secret@example.org"],
    scanner: { scan: async (b) => ({ ok: true, value: b.includes("SECRET_KEY") ? [{}] : [] }) },
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo: { owner: "org", name: "repo" } } },
  });
  const join = {
    request: { traversalId: "s1", number: 1 }, writerTraversalId: "w", result: { variant: "joined" },
    joined: { from: head, previousBase: base, baseRevision: moved, headRevision: joined, mirror: "mirror" },
  };
  const reads = (summary = {}, extra = {}) => ({
    intake: async () => ({ repository: "repo", baseRevision: base, workType: "work", record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "EX-1", objective: { text:"ticket", labels } } }),
    item: async () => ({ workType: "work", route: [{ stageId: "work", traversalId: "w" }, { stageId: "review", traversalId: "r2" }, { stageId: "ship", traversalId: "s2" }] }),
    traversalRuns: async (_, pass) => pass === "w" ? [{ runId: "run", assignmentId: "writer", phase: "completed", provider: "claude", headRevision: head }] : [],
    stageFinal: async () => null, delegation: async () => null, runResult: async () => "journal",
    shipRecords: async () => extra.joins ?? [],
    changeSummary: async (_, rev) => rev === joined
      ? { repository:"repo", baseRevision: moved, headRevision: joined, diffDigest: joinedDiff, labels, truncated: false, ...summary }
      : { repository:"repo", baseRevision: base, headRevision: head, diffDigest: diff, labels, truncated: false, ...summary },
    earlierLabels: async () => [{ ...labels, uSources: ["pass before"] }],
    review: async (_, evenRevoked = false) => evenRevoked && "review" in extra ? extra.review : null,
    reviewLabels: async (id) => id === "other" ? extra.otherLabels ?? null : id !== "reviewer" ? null : "reviewLabels" in extra ? extra.reviewLabels : { ...labels, uSources: ["website", "reviewer-input"] },
  });
`;

function run(body: string) {
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", SETUP + body], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(status, 0, stderr);
}

test("the last finished change of the item survives a round, including joins and labels", () => {
  run(`
    for(const [rev,expected,joins] of [[head,diff,[]],[joined,joinedDiff,[join]]]){
      const read=reads({}, {joins});
      assert.equal(await lastChange("first",read),rev);
      const change = await carry("first",rev,read);
      assert.equal(change.diffDigest,expected);
      assert.deepEqual(new Set(change.labels.uSources),new Set(["website","pass before"]));
    }
    for (const summary of [{truncated:true},{repository:"other"},{headRevision:base},{labels:{...labels,sensitive:true,sSources:["private"]}}])
      assert.equal(await carry("first",head,reads(summary)),undefined);
  `);
});

test("only verified review words about this commit accompany the change", () => {
  run(`
    const reason = { code: "not_the_ticket", text: "Misses an edge case.", paths: ["a.ts"] };
    const answer = {
      schemaVersion: 1, headRevision: joined, diffDigest: joinedDiff, answer: "ask_owner",
      summary: "Joined change breaks an edge case.", reasons: [reason], lookedAt: ["a.ts"],
    };
    const review = { runId: "reviewer", traversalId: "r2", phase: "completed", headRevision: joined, answer };
    const objected = (extra = {}) => carry("first",joined,reads({}, { joins: [join], review, ...extra }));
    const next = await objected();
    assert.equal(next.diffDigest, joinedDiff);
    assert.deepEqual(JSON.parse(next.objection), { summary: answer.summary, reasons: [reason], omittedReasons: 0 });
    assert.deepEqual(new Set(next.labels.uSources), new Set(["website", "pass before", "reviewer-input", digest(["review", "first", "r2", "reviewer"])]));
    const both = { ...review, other: { runId: "other", answer } };
    const second = await objected({ review: both, otherLabels: { ...labels, uSources: ["other-input"] } });
    assert.ok(second.labels.uSources.includes("reviewer-input") && second.labels.uSources.includes("other-input"));
    assert.ok(await objected({ review: { ...both, other: { runId: "other", answer: null } } }), "a silent reviewer adds no words");
    for (const [why, extra] of [
      ["missing review", { review: null }],
      ["missing answer", { review: { ...review, answer: null } }],
      ["unfinished", { review: { ...review, phase: "running" } }],
      ["writer commit", { review: { ...review, headRevision: head, answer: { ...answer, headRevision: head, diffDigest: diff } } }],
      ["other commit", { review: { ...review, answer: { ...answer, headRevision: head } } }],
      ["unsure", { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "unsure" }] } } }],
      ["private_text", { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "private_text" }] } } }],
      ["withheld secret", { review: { ...review, answer: { ...answer, summary: "Quotes SECRET_KEY." } } }],
      ["withheld email", { review: { ...review, answer: { ...answer, reasons: [{ ...reason, text: "Mentions secret@example.org." }] } } }],
      ["sensitive reviewer", { reviewLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified review labels", { reviewLabels: null }],
      ["invalid review labels", { reviewLabels: { ...labels, sensitive: false, sSources: ["private"] } }],
      ["sensitive second reviewer", { review: both, otherLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified labels of the second reviewer", { review: both }],
    ]) assert.equal((await objected(extra)).objection, undefined, why);
  `);
});

test("a later writer and review use the round base and compare with the previous head", () => {
  run(`
    const read=reads({baseRevision:moved, files:[]});
    const item=await read.item();
    item.route[0].round={traversalId:"w",baseRevision:moved,headRevision:joined,reason:"workflow_failed"};
    read.item=async()=>item;
    const approved = {phase:"completed", headRevision:joined, answer:{answer:"approve",headRevision:joined,diffDigest:joinedDiff}};
    read.review=async()=>approved;
    read.itemAttemptUsage=async()=>[];
    read.changeJournal=async(_item,rev)=>rev===joined?"previous":null;
    const change=await writer({itemId:"first",traversalId:"s2"},read);
    assert.equal(change.baseRevision,moved);
    assert.equal(change.headRevision,head);
    const review=await reviewed("first","r2",read);
    assert.equal(review.workspace.baseRevision,head);
    assert.equal(review.review.baseRevision,joined);
    assert.equal(review.review.previousMirror,"previous");
    assert.equal(review.review.diffDigest,diff);
    for (const prior of [null, {...approved,answer:null}, {...approved,phase:"running"},
      {...approved,answer:{...approved.answer,answer:"ask_owner",reasons:[{paths:["a.ts"]}]}}]) {
      read.review=async()=>prior;
      const full=await reviewed("first","r2",read);
      assert.equal(full.review.baseRevision,moved);
      assert.equal(full.review.previousMirror,undefined);
    }
    item.route[0].round.baseRevision=base;
    assert.equal(await writer({itemId:"first",traversalId:"s2"},read),null);
  `);
});
