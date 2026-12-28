import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { answerAutomatically } from "../src/activities/index.ts";
import { publicationApprovalHolds } from "../src/api/index.ts";

const publish = ["git_push", "open_pr"];

for (const [name, actions, rules, allowed] of [
  ["open", publish, [], true],
  ["update despite merge concerns", ["git_push", "update_pr"], ["sent_back", "owner_answer", "open_finding"], true],
  ["outside effect", publish, ["outside_effect"], false],
  ["withdrawal carried by the mark", publish, ["taken_back"], false],
  ["uncertain history", publish, ["earlier_answer_unknown"], false],
  ["sensitive", publish, [], false],
  ["revoked after approval", publish, [], false],
  ["missing bundle", publish, [], false],
  ["unreadable mark", publish, [], false],
  ["changed mark", publish, [], false],
  ["later question", publish, [], false],
  ["mixed", ["git_push", "merge"], [], false],
  ["merge", ["merge"], [], false],
  ["three steps", [...publish, "merge"], [], false],
  ["reversed", ["open_pr", "git_push"], [], false],
] as const) {
  test(`publication rule reads the stored scope and evidence for ${name}`, async () => {
    const mark = { hits: rules.map((rule) => ({ rule, reason: "Check.", subjects: ["change"], subjectCount: 1 })) };
    const read = {
      shipRecords: async () => [{ mark: name === "unreadable mark" ? {} : mark }],
      openQuestions: async () => (name === "later question" ? ["question"] : []),
    } as unknown as Reads;
    const sensitive = name === "sensitive";
    const stored = {
      waiter: { kind: "item", itemId: "item" },
      state: {
        ...(name === "revoked after approval" ? { tag: "voided", cause: "revoked" } : { tag: "pending" }),
        scope: { kind: "gate", approvalId: "gate", steps: actions.map((action) => ({ action })) },
      },
      bundle:
        name === "missing bundle"
          ? null
          : {
              labels: { untrusted: false, sensitive, uSources: [], sSources: sensitive ? ["private"] : [] },
              items: [{ ref: { kind: "critical_mark" }, digest: digest(name === "changed mark" ? "earlier" : mark) }],
            },
    } as unknown as NonNullable<Awaited<ReturnType<Reads["approval"]>>>;
    assert.equal(await publicationApprovalHolds(read, stored), allowed);
  });
}

test("a failed publication decision leaves the request pending even if reporting fails", async () => {
  const fail = async () => {
    throw new Error("unavailable");
  };
  const report = () => {
    throw new Error("offline");
  };
  let writes = 0;
  const store = async () => {
    writes++;
  };
  assert.equal(await answerAutomatically({ report }, "gate", "publication rule", fail, store), "failed");
  assert.equal(writes, 0);
  assert.equal(await answerAutomatically({ report }, "gate", "publication rule", async () => true, fail), "failed");
});
