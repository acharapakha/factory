// Which change a new try of a ticket is given, with the worker's own resolver.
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
  const text = (revision, title = "Same") => "Implement the ticket.\\n" + JSON.stringify({ title: { text: title, source: { revision } } });
  const { clashed } = shipping({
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
  const given = (before = {}, now = {}, summary = {}, extra = {}) => clashed("second", {
    tryBefore: async () => before && ({ itemId: "first", status: "failed", endReason: "base_clash:package.json", workType: "work",
      ticket: { objective: { text: text("1") } }, ...before }),
    intake: async (id) => ({ repository: "repo", baseRevision: base, workType: "work", record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "EX-1", objective: { text: text("2"), labels } }, ...(id === "second" && now) }),
    item: async () => ({ workType: "work", route: [{ stageId: "work", traversalId: "w" }, { stageId: "review", traversalId: "r2" }, { stageId: "ship", traversalId: "s2" }] }),
    itemWorkType: (_, name, shipped) => ({ entry: shipped.find(({ definition }) => definition.typeId === name) }),
    traversalRuns: async (_, pass) => pass === "w" ? [{ runId: "run", assignmentId: "writer", phase: "completed", provider: "claude", headRevision: head }] : [],
    stageFinal: async () => null, delegation: async () => null, runResult: async () => "journal",
    shipRecords: async () => extra.joins ?? [],
    changeSummary: async (_, rev) => rev === joined
      ? { baseRevision: moved, headRevision: joined, diffDigest: joinedDiff, labels, truncated: false, ...summary }
      : { baseRevision: base, headRevision: head, diffDigest: diff, labels, truncated: false, ...summary },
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

for (const endReason of ["base_clash:package.json", "head_moved"])
  test(`a new try after ${endReason} gets the writer's finished change on the same ticket`, () => {
    run(`
    const before = { endReason: ${JSON.stringify(endReason)} };
    const change = await given(before);
    assert.equal(change.diffDigest, diff);
    assert.equal(change.objection, undefined);
    assert.deepEqual(new Set(change.labels.uSources), new Set(["website", "pass before"]));
    for (const [why, ...facts] of [
      ["first try", null],
      ["another end", { endReason: "scan_failed" }],
      ["cancelled", { status: "cancelled" }],
      ["another ticket text", { ...before, ticket: { objective: { text: text("1", "Other") } } }],
      ["another kind of work", { ...before, workType: "other" }],
      ["bug work", { ...before, workType: "bug" }, { workType: "bug" }],
      ["cut summary", before, {}, { truncated: true }],
      ["private sources", before, {}, { labels: { ...labels, sensitive: true, sSources: ["mail"] } }],
    ]) assert.equal(await given(...facts), undefined, why);
    `);
  });

test("a try after head_moved gets the recorded join and its labels", () => {
  run(`
    const change = await given({ endReason: "head_moved" }, {}, {}, { joins: [join] });
    assert.equal(change.diffDigest, joinedDiff);
    assert.equal(change.objection, undefined);
    assert.deepEqual(new Set(change.labels.uSources), new Set(["website", "pass before"]));
  `);
});

test("a try after head_moved rejects a join based on a foreign branch head", () => {
  run(`
    const foreign = { ...join, joined: { ...join.joined, from: "4".repeat(40) } };
    assert.equal(await given({ endReason: "head_moved" }, {}, {}, { joins: [foreign] }), undefined);
  `);
});

// Why: after a join, an objection ends the try, and the next try can go on with the joined change and the objection.
test("a try after an objection to the joined change gets the joined diff, objection and both labels", () => {
  run(`
    const reason = { code: "not_the_ticket", text: "Misses an edge case.", paths: ["a.ts"] };
    const answer = {
      schemaVersion: 1, headRevision: joined, diffDigest: joinedDiff, answer: "ask_owner",
      summary: "Joined change breaks an edge case.", reasons: [reason], lookedAt: ["a.ts"],
    };
    const review = { runId: "reviewer", traversalId: "r2", phase: "completed", headRevision: joined, answer };
    const objected = (before = {}, extra = {}) => given({ endReason: "review_objected", ...before }, {}, {}, { joins: [join], review, ...extra });
    const next = await objected();
    assert.equal(next.diffDigest, joinedDiff);
    assert.deepEqual(JSON.parse(next.objection), { summary: answer.summary, reasons: [reason], omittedReasons: 0 });
    assert.deepEqual(new Set(next.labels.uSources), new Set(["website", "pass before", "reviewer-input", digest(["review", "first", "r2", "reviewer"])]));
    const both = { ...review, other: { runId: "other", answer } };
    const second = await objected({}, { review: both, otherLabels: { ...labels, uSources: ["other-input"] } });
    assert.ok(second.labels.uSources.includes("reviewer-input") && second.labels.uSources.includes("other-input"));
    assert.ok(await objected({}, { review: { ...both, other: { runId: "other", answer: null } } }), "a silent reviewer adds no words");
    for (const [why, before, extra] of [
      ["changed ticket", { ticket: { objective: { text: text("1", "Other") } } }, {}],
      ["missing review", {}, { review: null }],
      ["missing answer", {}, { review: { ...review, answer: null } }],
      ["unfinished", {}, { review: { ...review, phase: "running" } }],
      ["other pass", {}, { review: { ...review, traversalId: "r1" } }],
      ["writer commit", {}, { review: { ...review, headRevision: head, answer: { ...answer, headRevision: head, diffDigest: diff } } }],
      ["other commit", {}, { review: { ...review, answer: { ...answer, headRevision: head } } }],
      ["unjoined", {}, { joins: [] }],
      ["unsure", {}, { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "unsure" }] } } }],
      ["private_text", {}, { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "private_text" }] } } }],
      ["withheld secret", {}, { review: { ...review, answer: { ...answer, summary: "Quotes SECRET_KEY." } } }],
      ["withheld email", {}, { review: { ...review, answer: { ...answer, reasons: [{ ...reason, text: "Mentions secret@example.org." }] } } }],
      ["sensitive reviewer", {}, { reviewLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified review labels", {}, { reviewLabels: null }],
      ["invalid review labels", {}, { reviewLabels: { ...labels, sensitive: false, sSources: ["private"] } }],
      ["sensitive second reviewer", {}, { review: both, otherLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified labels of the second reviewer", {}, { review: both }],
    ]) assert.equal(await objected(before, extra), undefined, why);
  `);
});
