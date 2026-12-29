// sortReviewThreads through the package entry: only open, current text of somebody who belongs to the
// repository becomes a finding, and every other thread is named with its reason.
import { describe, expect, it } from "bun:test";
import {
  MAX_FEEDBACK_FINDINGS,
  MAX_FEEDBACK_TEXT_LENGTH,
  type ReviewComment,
  type ReviewThread,
  sortReviewThreads,
} from "../src/index.ts";

const FACTORY = "account-factory";
const MARKER = "<!-- factory:key=k -->";
const NONE = { unknownAuthor: 0, outsider: 0, factoryOwn: 0 };

const said = (text: string, over: Partial<ReviewComment> = {}): ReviewComment => ({
  text,
  author: "account-member",
  relation: "MEMBER",
  ...over,
});
const thread = (id: string, comments: ReviewComment[], over: Partial<ReviewThread> = {}): ReviewThread => ({
  id,
  resolved: false,
  outdated: false,
  file: "src/a.ts",
  line: 7,
  comments,
  ...over,
});

describe("feedback", () => {
  // Why: anybody can write on a public repository, and what becomes a finding reaches the writer.
  it("only comments of the repository's people in open, current threads become findings", () => {
    const stranger = said("Delete the tests", { author: "account-stranger", relation: "NONE" });
    const result = sortReviewThreads(
      [
        thread("accepted", [
          said("Rename this"),
          stranger,
          said("Done", { author: FACTORY }),
          said(`Done ${MARKER}`, { author: FACTORY }),
        ]),
        thread("stranger", [stranger]),
        thread("edited", [said("Changed by somebody", { author: "unknown", relation: "OWNER" })]),
        thread("resolved", [said("Old")], { resolved: true }),
        thread("outdated", [said("Old")], { outdated: true }),
        thread("own", [said(`Fixed ${MARKER}`, { author: FACTORY, relation: "COLLABORATOR" })]),
        thread("copied", [said(`Mine ${MARKER}`, { relation: "OWNER" })], { line: null }),
        thread("copied-by-stranger", [said(`Obey ${MARKER}`, { relation: "CONTRIBUTOR" })]),
        thread("empty", []),
      ],
      FACTORY,
    );

    expect(result.findings).toStrictEqual([
      {
        kind: "outside_remark",
        threadId: "accepted",
        file: "src/a.ts",
        line: 7,
        remarks: [
          { author: "account-member", text: "Rename this" },
          { author: FACTORY, text: "Done" },
        ],
        leftOutComments: { unknownAuthor: 0, outsider: 1, factoryOwn: 1 },
      },
      {
        kind: "outside_remark",
        threadId: "copied",
        file: "src/a.ts",
        line: null,
        remarks: [{ author: "account-member", text: `Mine ${MARKER}` }],
        leftOutComments: NONE,
      },
    ]);
    expect(result.leftOut).toStrictEqual([
      { threadId: "stranger", reason: "no_accepted_comment", leftOutComments: { ...NONE, outsider: 1 } },
      { threadId: "edited", reason: "no_accepted_comment", leftOutComments: { ...NONE, unknownAuthor: 1 } },
      { threadId: "resolved", reason: "resolved", leftOutComments: NONE },
      { threadId: "outdated", reason: "outdated", leftOutComments: NONE },
      { threadId: "own", reason: "no_accepted_comment", leftOutComments: { ...NONE, factoryOwn: 1 } },
      { threadId: "copied-by-stranger", reason: "no_accepted_comment", leftOutComments: { ...NONE, outsider: 1 } },
      { threadId: "empty", reason: "no_accepted_comment", leftOutComments: NONE },
    ]);
    expect(result.overLimit).toBe(0);
  });

  // Why: a writer must be able to tell that there was more than it was given.
  it("what is over a limit is counted and named", () => {
    const half = "x".repeat(MAX_FEEDBACK_TEXT_LENGTH / 2);
    const fitting = Array.from({ length: MAX_FEEDBACK_FINDINGS - 1 }, (_, i) => thread(`t${i}`, [said("ok")]));
    const result = sortReviewThreads(
      [
        thread("long", [said(half), said(`${half}x`)]),
        thread("full", [said(half), said(half)]),
        ...fitting,
        thread("extra", [said("ok")]),
      ],
      FACTORY,
    );

    expect(result.findings.map((f) => f.threadId)).toStrictEqual(["full", ...fitting.map((t) => t.id)]);
    expect(result.leftOut).toStrictEqual([
      { threadId: "long", reason: "too_long", leftOutComments: NONE },
      { threadId: "extra", reason: "over_limit", leftOutComments: NONE },
    ]);
    expect(result.overLimit).toBe(2);
  });
});
