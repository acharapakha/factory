// Which change a new round of an item is given, with the worker's own resolver.
import { describe, expect, it } from "bun:test";
import {
  type ChangeSummary,
  type Labels,
  type ReviewAnswer,
  validateItemId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { shipping } from "../src/bindings/shipping.ts";
import { baseRevision, change, headRevision, item, options, read, run } from "./shipping-fixture.ts";

const first = "first";
const moved = "c".repeat(40);
const joined = "d".repeat(40);
const diff = digest("diff");
const joinedDiff = digest("joined diff");
const labels: Labels = { untrusted: true, sensitive: false, uSources: ["website"], sSources: [] };
const ship = shipping({
  ...options,
  accountEmails: async () => ["secret@example.org"],
  scanner: {
    scan: async (bytes) => ({
      ok: true,
      value: bytes.toString().includes("SECRET_KEY")
        ? [{ kind: "rule", rule: "secret", startLine: 1, endLine: 1, startColumn: 1, endColumn: 10 }]
        : [],
    }),
  },
});
const { carry, lastChange, reviewed, writer } = ship;
const join = {
  request: { traversalId: "writer", number: 1 },
  writerTraversalId: "writer",
  result: { variant: "joined" },
  joined: {
    from: headRevision,
    previousBase: baseRevision,
    baseRevision: moved,
    headRevision: joined,
    mirror: "mirror",
  },
};
const reviewer = "reviewer";
const other = "other";
if (!validateRunId(reviewer) || !validateRunId(other)) throw new Error("invalid reviewers");
const reviewerLabels = { ...labels, uSources: ["website", "reviewer-input"] };
type Review = Awaited<ReturnType<Reads["review"]>>;
interface Extra {
  joins?: (typeof join)[];
  review?: Review;
  reviewLabels?: Labels | null;
  otherLabels?: Labels;
}
function reads(summary: Partial<ChangeSummary> = {}, extra: Extra = {}) {
  return read({
    traversalRuns: async (_, traversal) => (traversal === "writer" ? [run] : []),
    earlierLabels: async () => [{ ...labels, uSources: ["pass before"] }],
    shipRecords: async () => extra.joins ?? [],
    changeSummary: async (_, revision) =>
      revision === joined
        ? { ...change, baseRevision: moved, headRevision: joined, diffDigest: joinedDiff, labels, ...summary }
        : { ...change, diffDigest: diff, labels, ...summary },
    review: async (_, evenRevoked) => (evenRevoked ? (extra.review ?? null) : null),
    reviewLabels: async (id) =>
      id === other
        ? (extra.otherLabels ?? null)
        : id !== reviewer
          ? null
          : "reviewLabels" in extra
            ? (extra.reviewLabels ?? null)
            : reviewerLabels,
  });
}

describe("earlier try", () => {
  it("the last finished change of the item survives a round, including joins and labels", async () => {
    for (const [revision, digest, joins] of [
      [headRevision, diff, []],
      [joined, joinedDiff, [join]],
    ] as const) {
      const db = { ...reads({}, { joins: [...joins] }), changeJournal: async () => "journal" };
      expect(await lastChange(first, db)).toEqual({ headRevision: revision, finishedRevision: headRevision });
      const next = await carry(first, revision, db);
      expect(next?.diffDigest).toBe(digest);
      expect(next?.merge).toEqual({
        baseRevision: revision === joined ? moved : baseRevision,
        headRevision: revision,
        mirror: revision === joined ? "mirror" : "journal",
      });
      expect(next?.objection).toBeUndefined();
      expect(new Set(next?.labels.uSources)).toEqual(new Set(["website", "pass before"]));
    }
    for (const summary of [
      { truncated: true },
      { repository: "other" },
      { headRevision: baseRevision },
      { labels: { ...labels, sensitive: true, sSources: ["private"] } },
    ])
      expect(await carry(first, headRevision, reads(summary))).toBeUndefined();
  });

  it("a round ignores a join based on a foreign branch head", async () => {
    const foreign = { ...join, joined: { ...join.joined, from: "4".repeat(40) } };
    expect(await lastChange(first, reads({}, { joins: [foreign] }))).toEqual({
      headRevision,
      finishedRevision: headRevision,
    });
  });

  // Why: a partial attempt with no sealed summary must leave the complete earlier diff available to the next round.
  it("carries the same complete diff after a writer finishes without a sealed change", async () => {
    const round = { traversalId: "writer", baseRevision: moved, headRevision: joined, reason: "no_change_summary" };
    const db = {
      ...reads({}, { joins: [join] }),
      item: async () => ({ ...item, route: [{ stageId: "writer", traversalId: "writer", round }] }),
      traversalRuns: async () => [{ ...run, headRevision: null }],
      continuation: async () => null,
    };
    const { itemId } = run;
    if (!validateItemId(itemId)) expect.unreachable();
    expect(await lastChange(itemId, db)).toEqual({ headRevision: joined });
    const next = await ship.workspace(
      { itemId, assignmentId: run.assignmentId, traversalId: "writer", runId: run.runId },
      db,
    );
    expect(next?.earlier?.diffDigest).toBe(joinedDiff);
  });

  const unusable: Partial<ChangeSummary>[] = [
    { truncated: true },
    { labels: { ...labels, sensitive: true, sSources: ["private"] } },
  ];
  it.each(unusable)("starts on the refreshed base when the saved change cannot be carried (%j)", async (summary) => {
    const round = { traversalId: "writer", baseRevision: moved, headRevision: joined, reason: "workflow_failed" };
    const db = reads(summary, { joins: [join] });
    const { itemId } = run;
    if (!validateItemId(itemId)) expect.unreachable();
    const workspace = await ship.workspace(
      { itemId, assignmentId: run.assignmentId, traversalId: "writer", runId: run.runId },
      {
        ...db,
        item: async () => ({ ...item, route: [{ stageId: "writer", traversalId: "writer", round }] }),
        continuation: async () => null,
        review: async () => {
          throw new Error("Protected objection must not be read");
        },
      },
    );
    expect(workspace).toStrictEqual({ repository: change.repository, baseRevision: moved });
  });

  it("only verified review words about this commit accompany the change", async () => {
    const reason = { code: "unsure" as const, text: "Does this cover the edge case?", paths: ["a.ts"] };
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision: joined,
      diffDigest: joinedDiff,
      answer: "ask_owner",
      summary: "Joined change breaks an edge case.",
      reasons: [reason],
      lookedAt: ["a.ts"],
    };
    const review = { runId: reviewer, traversalId: "review", phase: "completed", headRevision: joined, answer };
    const objected = (extra: Extra = {}) => carry(first, joined, reads({}, { joins: [join], review, ...extra }));
    const next = await objected();
    expect(next?.diffDigest).toBe(joinedDiff);
    expect(JSON.parse(next?.objection ?? "")).toEqual({
      summary: answer.summary,
      reasons: [reason],
      omittedReasons: 0,
    });
    expect(new Set(next?.labels.uSources)).toEqual(
      new Set(["website", "pass before", "reviewer-input", digest(["review", first, "review", reviewer])]),
    );
    const long = { ...answer, reasons: Array(10).fill({ ...reason, text: "a".repeat(2000) }) };
    expect((await objected({ review: { ...review, answer: long } }))?.objection?.length).toBeLessThanOrEqual(16_384);
    const both = { ...review, other: { runId: other, answer } };
    const two = await objected({ review: both, otherLabels: { ...labels, uSources: ["other-input"] } });
    expect(two?.labels.uSources).toEqual(expect.arrayContaining(["reviewer-input", "other-input"]));
    expect(
      await objected({ review: { ...both, other: { runId: other, answer: null } } }),
      "a silent reviewer adds no words",
    ).toBeDefined();
    for (const [why, extra] of [
      ["missing review", { review: null }],
      ["missing answer", { review: { ...review, answer: null } }],
      ["unfinished", { review: { ...review, phase: "running" } }],
      ["writer commit", { review: { ...review, headRevision, answer: { ...answer, headRevision, diffDigest: diff } } }],
      ["other commit", { review: { ...review, answer: { ...answer, headRevision } } }],
      [
        "private_text",
        { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "private_text" }] } } },
      ],
      ["withheld secret", { review: { ...review, answer: { ...answer, summary: "Quotes SECRET_KEY." } } }],
      [
        "withheld email",
        {
          review: { ...review, answer: { ...answer, reasons: [{ ...reason, text: "Mentions secret@example.org." }] } },
        },
      ],
      ["sensitive reviewer", { reviewLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified review labels", { reviewLabels: null }],
      ["invalid review labels", { reviewLabels: { ...labels, sensitive: false, sSources: ["private"] } }],
      [
        "sensitive second reviewer",
        { review: both, otherLabels: { ...labels, sensitive: true, sSources: ["private"] } },
      ],
      ["unverified labels of the second reviewer", { review: both }],
    ] satisfies [string, Extra][])
      expect((await objected(extra))?.objection, why).toBeUndefined();
  });

  it("a later writer and review use the round base and compare with the previous head", async () => {
    const round = { traversalId: "writer", baseRevision: moved, headRevision: joined, reason: "workflow_failed" };
    type Row = Awaited<ReturnType<Reads["reviewRuns"]>>[number];
    const approved = {
      runId: reviewer,
      traversalId: "previous",
      launched: true,
      revoked: false,
      focus: null,
      phase: "completed",
      headRevision: joined,
      answer: {
        schemaVersion: 1,
        answer: "approve",
        headRevision: joined,
        diffDigest: joinedDiff,
        summary: "Approved",
        reasons: [],
        lookedAt: [],
      },
    } satisfies Row;
    let previous: Row[] = [approved];
    const db: Reads = {
      ...reads({ baseRevision: moved, files: [] }),
      item: async () => ({
        ...item,
        route: [{ stageId: "writer", traversalId: "writer", round }, ...item.route.slice(1)],
      }),
      reviewRuns: async () => previous,
      selectedRun: async () => reviewer,
      itemAttemptUsage: async () => [],
      changeJournal: async (_, revision) => (revision === joined ? "previous" : undefined),
    };
    const finish = { itemId: first, traversalId: "ship" };
    const current = await writer(finish, db);
    expect(current?.baseRevision).toBe(moved);
    expect(current?.headRevision).toBe(headRevision);
    const review = await reviewed(first, "review", db);
    expect(review?.workspace.baseRevision).toBe(headRevision);
    expect(review?.review.baseRevision).toBe(joined);
    expect(review?.review.previousMirror).toBe("previous");
    expect(review?.review.diffDigest).toBe(diff);
    const objection = {
      ...approved,
      answer: {
        ...approved.answer,
        answer: "ask_owner",
        reasons: [{ code: "not_the_ticket", text: "Missing a case", paths: ["a.ts"] }],
      },
    } satisfies Row;
    const file = { path: "a.ts", status: "added" as const, additions: 800, deletions: 0, binary: false };
    let beforeFix = { ...file, additions: 600 };
    const fixes: Reads = {
      ...db,
      reviewLabels: async () => reviewerLabels,
      changeSummary: async (id, revision) => {
        const saved = await db.changeSummary(id, revision);
        return saved && { ...saved, files: [revision === joined ? beforeFix : file] };
      },
    };
    let delta = [{ ...file, additions: 200 }];
    const judge = shipping(options, undefined, async () => ({ files: delta }));
    previous = [objection];
    const larger = await judge.reviewed(first, "review", fixes);
    expect(larger?.planOfReview?.kind).toBe("item");
    expect(larger?.big).toBeUndefined();
    beforeFix = file;
    delta = [{ ...file, path: "elsewhere.ts", additions: 1 }];
    for (const focus of ["design", "correctness"]) {
      previous = [
        { ...objection, focus },
        { ...approved, runId: other, focus: focus === "design" ? "correctness" : "design" },
      ];
      const next = await judge.reviewed(first, "review", fixes);
      expect(next?.planOfReview).toMatchObject({ kind: "item", only: focus });
      expect(next?.big).toBeUndefined();
      expect(next?.review.baseRevision).toBe(joined);
      delta = [file];
      expect((await judge.reviewed(first, "review", fixes))?.planOfReview?.kind).toBe("item");
      delta = [{ ...file, additions: 801 }];
      const rewrite = await judge.reviewed(first, "review", fixes);
      expect(rewrite?.planOfReview?.kind).toBe("rewrite");
      expect(rewrite?.big).toBeTrue();
      // Why: without the previous head the reviewer can't tell a regression from what was already missing.
      expect(rewrite?.review).toMatchObject({
        baseRevision: joined,
        fullBaseRevision: moved,
        previousMirror: "previous",
      });
      delta = [{ ...file, additions: 1 }];
    }
    previous = [approved];
    // Neither a generated name nor Git's whitespace heuristic proves an unchanged tree.
    for (const whitespaceOnly of [true, false]) {
      const files = [{ ...file, path: whitespaceOnly ? "a.ts" : "generated/a.ts", additions: 2000 }];
      const uncertain = shipping(options, undefined, async () => ({ files, whitespaceOnly }));
      expect((await uncertain.reviewed(first, "review", fixes))?.planOfReview?.kind).toBe("item");
    }
    const identical = await judge.reviewed(first, "review", {
      ...db,
      changeSummary: async (_, revision) => ({
        ...change,
        headRevision: revision,
        baseRevision: moved,
        diffDigest: joinedDiff,
      }),
    });
    expect(identical?.planOfReview?.kind).toBe("mechanical");
    for (const prior of [
      [],
      [{ ...approved, answer: null }],
      [{ ...approved, phase: "running" }],
      [{ ...approved, refusal: { decision: "spend_limit", diffDigest: joinedDiff } }],
      [{ ...objection, revoked: true }],
      [{ ...objection, focus: "design" }],
      [
        { ...objection, focus: "design" },
        { ...approved, runId: other, focus: "correctness", answer: null },
      ],
      [{ ...objection, answer: { ...objection.answer, diffDigest: diff } }],
      [
        {
          ...objection,
          answer: { ...objection.answer, reasons: [{ code: "outside_ticket", text: "SECRET_KEY", paths: [] }] },
        },
      ],
    ] satisfies Row[][]) {
      previous = prior;
      const full = await reviewed(first, "review", db);
      expect(full?.review.baseRevision).toBe(moved);
      expect(full?.review.previousMirror).toBeUndefined();
      expect(full?.objections?.text ?? "").not.toContain("SECRET_KEY");
    }
    previous = [objection];
    const withheld = await reviewed(first, "review", { ...db, reviewLabels: async () => null });
    expect(withheld?.review.baseRevision).toBe(moved);
    expect(withheld?.objections).toBeUndefined();

    // A clean merge can touch the same file and lack an exact proof. A conflict has its own comparison tree.
    const tree = "f".repeat(40);
    for (const conflictTree of [undefined, tree]) {
      previous = [{ ...approved, headRevision, answer: { ...approved.answer, headRevision, diffDigest: diff } }];
      const movedDb: Reads = {
        ...reads({}, { joins: [join] }),
        reviewRuns: async () => previous,
        selectedRun: async () => reviewer,
        changeJournal: async () => "previous",
      };
      const movedReview = await shipping(options, undefined, async () =>
        conflictTree ? { conflictTree } : {},
      ).reviewed(first, "review", movedDb);
      expect(movedReview?.planOfReview?.kind).toBe(conflictTree ? "resolution" : "join");
      expect(movedReview?.review).toMatchObject({
        baseRevision: conflictTree ?? headRevision,
        fullBaseRevision: moved,
        diffDigest: joinedDiff,
      });
      expect(movedReview?.review.mergeHead).toBe(conflictTree ? headRevision : undefined);
      expect(movedReview?.review.mergeBase).toBe(conflictTree ? baseRevision : undefined);
      if (conflictTree) {
        const large = shipping(options, undefined, async () => ({ conflictTree, files: [file] }));
        expect((await large.reviewed(first, "review", movedDb))?.planOfReview?.kind).toBe("resolution");
      }
    }
    // A restart may pick up the target of an earlier join. Only its proof can exclude the target's edits.
    const corrected = "e".repeat(40);
    previous = [{ ...objection, headRevision, answer: { ...objection.answer, headRevision, diffDigest: diff } }];
    const before = reads();
    for (const approved of [headRevision, baseRevision, undefined]) {
      const proof = approved && { approved, target: moved, joined };
      const result = await reviewed(first, "review", {
        ...db,
        traversalRuns: async () => [{ ...run, headRevision: corrected }],
        changeSummary: async (id, revision) =>
          revision === corrected
            ? { ...change, headRevision: corrected, baseRevision: moved, diffDigest: digest(corrected) }
            : before.changeSummary(id, revision),
        shipRecords: async () => [
          {
            ...join,
            writerTraversalId: "previous-writer",
            result: { ...join.result, headRevision: joined, baseRevision: moved },
            joined: { ...join.joined, proof },
          },
        ],
      });
      expect(result?.workspace.baseRevision).toBe(corrected);
      expect(result?.review.diffDigest).toBe(digest(corrected));
      expect(JSON.parse(result?.objections?.text ?? "")).toEqual(objection.answer.reasons);
      if (approved === headRevision)
        expect(result?.review).toMatchObject({
          baseRevision: joined,
          fullBaseRevision: moved,
          previousMirror: "mirror",
        });
      else expect(result?.review.baseRevision).toBe(moved);
    }
    round.baseRevision = baseRevision;
    expect(await writer(finish, db)).toBeNull();
  });
});
