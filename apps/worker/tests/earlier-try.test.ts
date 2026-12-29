import { describe, expect, it } from "bun:test";
import { type ChangeSummary, type Labels, type ReviewAnswer, validateRunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { shipping } from "../src/bindings/shipping.ts";
import { baseRevision, change, headRevision, options, read, stored, ticket } from "./shipping-fixture.ts";

const first = "first";
const second = "second";
const moved = "c".repeat(40);
const joined = "d".repeat(40);
const diff = digest("diff");
const joinedDiff = digest("joined diff");
const labels: Labels = { untrusted: true, sensitive: false, uSources: ["website"], sSources: [] };
const text = (revision: string, title = "Same") =>
  `Implement the ticket.\n${JSON.stringify({ title: { text: title, source: { revision } } })}`;
const target = (revision: string, title?: string) => ({
  ...ticket,
  objective: { text: text(revision, title), labels },
});
const { clashed } = shipping({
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
const join = {
  request: { traversalId: "ship", number: 1 },
  writerTraversalId: "w",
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
const beforeTry = {
  ...stored,
  itemId: first,
  status: "failed" as const,
  endReason: "base_clash:package.json",
  ticket: target("1"),
};
type Review = Awaited<ReturnType<Reads["review"]>>;
interface Extra {
  joins?: (typeof join)[];
  review?: Review;
  reviewLabels?: Labels | null;
  otherLabels?: Labels;
}
function given(
  before: (Partial<Omit<typeof beforeTry, "status">> & { status?: "failed" | "cancelled" }) | null = {},
  now: Partial<typeof stored> = {},
  summary: Partial<ChangeSummary> = {},
  extra: Extra = {},
) {
  return clashed(
    second,
    read({
      tryBefore: async () => before && { ...beforeTry, ...before },
      intake: async (id) => ({ ...stored, ticket: target(id === second ? "2" : "1"), ...(id === second ? now : {}) }),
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
    }),
  );
}

describe("earlier try", () => {
  for (const endReason of ["base_clash:package.json", "head_moved"]) {
    it(`a new try after ${endReason} gets the writer's finished change on the same ticket`, async () => {
      const before = { endReason };
      const next = await given(before);
      expect(next?.diffDigest).toBe(diff);
      expect(next?.objection).toBeUndefined();
      expect(new Set(next?.labels.uSources)).toEqual(new Set(["website", "pass before"]));
      const cases: [string, ...Parameters<typeof given>][] = [
        ["first try", null],
        ["another end", { endReason: "scan_failed" }],
        ["cancelled", { status: "cancelled" }],
        ["another ticket text", { ...before, ticket: target("1", "Other") }],
        ["another kind of work", { ...before, workType: "other" }],
        ["bug work", { ...before, workType: "bug" }, { workType: "bug" }],
        ["cut summary", before, {}, { truncated: true }],
        ["private sources", before, {}, { labels: { ...labels, sensitive: true, sSources: ["mail"] } }],
      ];
      for (const [why, ...facts] of cases) expect(await given(...facts), why).toBeUndefined();
    });
  }

  it("a try after head_moved gets the recorded join and its labels", async () => {
    const next = await given({ endReason: "head_moved" }, {}, {}, { joins: [join] });
    expect(next?.diffDigest).toBe(joinedDiff);
    expect(next?.objection).toBeUndefined();
    expect(new Set(next?.labels.uSources)).toEqual(new Set(["website", "pass before"]));
  });

  it("a try after head_moved rejects a join based on a foreign branch head", async () => {
    const foreign = { ...join, joined: { ...join.joined, from: "4".repeat(40) } };
    expect(await given({ endReason: "head_moved" }, {}, {}, { joins: [foreign] })).toBeUndefined();
  });

  // After a join, a new try can go on with the joined change and the objection.
  it("a try after an objection to the joined change gets the joined diff, objection and both labels", async () => {
    const reason = { code: "not_the_ticket" as const, text: "Misses an edge case.", paths: ["a.ts"] };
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
    const objected = (before: Parameters<typeof given>[0] = {}, extra: Extra = {}) =>
      given({ endReason: "review_objected", ...before }, {}, {}, { joins: [join], review, ...extra });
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
    const both = { ...review, other: { runId: other, answer } };
    const two = await objected({}, { review: both, otherLabels: { ...labels, uSources: ["other-input"] } });
    expect(two?.labels.uSources).toEqual(expect.arrayContaining(["reviewer-input", "other-input"]));
    expect(
      await objected({}, { review: { ...both, other: { runId: other, answer: null } } }),
      "a silent reviewer adds no words",
    ).toBeDefined();
    for (const [why, before, extra] of [
      ["changed ticket", { ticket: target("1", "Other") }, {}],
      ["missing review", {}, { review: null }],
      ["missing answer", {}, { review: { ...review, answer: null } }],
      ["unfinished", {}, { review: { ...review, phase: "running" } }],
      ["other pass", {}, { review: { ...review, traversalId: "r1" } }],
      [
        "writer commit",
        {},
        { review: { ...review, headRevision, answer: { ...answer, headRevision, diffDigest: diff } } },
      ],
      ["other commit", {}, { review: { ...review, answer: { ...answer, headRevision } } }],
      ["unjoined", {}, { joins: [] }],
      ["unsure", {}, { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "unsure" }] } } }],
      [
        "private_text",
        {},
        { review: { ...review, answer: { ...answer, reasons: [{ ...reason, code: "private_text" }] } } },
      ],
      ["withheld secret", {}, { review: { ...review, answer: { ...answer, summary: "Quotes SECRET_KEY." } } }],
      [
        "withheld email",
        {},
        {
          review: { ...review, answer: { ...answer, reasons: [{ ...reason, text: "Mentions secret@example.org." }] } },
        },
      ],
      ["sensitive reviewer", {}, { reviewLabels: { ...labels, sensitive: true, sSources: ["private"] } }],
      ["unverified review labels", {}, { reviewLabels: null }],
      ["invalid review labels", {}, { reviewLabels: { ...labels, sensitive: false, sSources: ["private"] } }],
      [
        "sensitive second reviewer",
        {},
        { review: both, otherLabels: { ...labels, sensitive: true, sSources: ["private"] } },
      ],
      ["unverified labels of the second reviewer", {}, { review: both }],
    ] satisfies [string, Parameters<typeof given>[0], Extra][])
      expect(await objected(before, extra), why).toBeUndefined();
  });
});
