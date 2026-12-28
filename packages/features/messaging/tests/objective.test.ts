import assert from "node:assert/strict";
import { test } from "node:test";
import { objectiveContent, returnReason } from "../src/activities/index.ts";

test("a publication protects the writer's commit after an owner return or a review finding", () => {
  for (const owner of [true, false]) {
    const source = {
      evidence: {
        run: { assignmentId: "writer" },
        artifacts: owner ? [] : [{ mediaKind: "stage_finding", sourceObjectId: "writer" }],
      },
      earlierPasses: 1,
      returns: owner ? [{ kind: "sent_back", number: 1 }] : [],
      reviewing: false,
      published: true,
    };
    const reason = (changes: object) =>
      returnReason({ ...source, ...changes } as unknown as Parameters<typeof returnReason>[0], []);
    const writer = reason({});
    assert.ok(writer);
    const { bytes } = objectiveContent("work", undefined, [], writer, [], []);
    assert.match(bytes.toString(), /Make a new commit on top of HEAD. Never amend a pushed commit/);
    assert.equal(reason({ reviewing: true })?.pushed, false);
    assert.equal(reason({ published: false })?.pushed, false);
  }
});
