import assert from "node:assert/strict";
import { test } from "node:test";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { validateWorkProgress, validateWorkStatus } from "../generated/index.ts";
import {
  approvalWait,
  changeText,
  deliveryLine,
  failureText,
  projectLook,
  projectText,
  statusSentence,
} from "../src/words/index.ts";

// Why: the reason comes from a tracker as open text, and names like these exist on every plain object.
test("an unknown reason is shown as it is, also one that every object knows", () => {
  for (const reason of ["constructor", "toString", "brand_new"])
    assert.equal(failureText(reason), `Reason: ${reason}.`);
});

// Why: a browser has no Buffer, and its latin1 decoder would turn 0x80 to 0x9f into other signs.
test("bytes that are no UTF-8 are written out without Node", () => {
  const { Buffer } = globalThis;
  let lines: readonly string[];
  try {
    Reflect.deleteProperty(globalThis, "Buffer");
    ({ lines } = changeText(Uint8Array.of(0x2b, 0x41, 0x5c, 0x80, 0x9f, 0xff)));
  } finally {
    globalThis.Buffer = Buffer;
  }
  assert.deepEqual(lines, ["!+A\\\\\\x{80}\\x{9f}\\x{ff}"]);
});

// Why: the lists of states and codes are open, so the compiler no longer says that one lacks its sentence.
test("each known state and refusal of a project has a sentence of its own, also for a change", () => {
  const { InstanceProjectState_v1: states, ProjectRequestProblemCode_v1: codes } = instanceApi.components.schemas;
  const requests = [
    { name: "docs", repository: "acme/docs", linearTeam: "DOC" },
    { name: "docs", changeOf: "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc" },
  ] as unknown as Parameters<typeof projectText>[0][];
  for (const row of requests) {
    const refusal = (code: string) => projectText({ ...row, state: "refused", problem: { step: "checking", code } });
    const said = states["x-extensible-enum"].map((state) => projectText({ ...row, state }));
    const refused = codes["x-extensible-enum"].map(refusal);
    const all = [...said, projectText({ ...row, state: "added" }), ...refused, refusal("added")];
    assert.equal(new Set(all).size, all.length);
    // As long as the request isn't over, nobody has refused it.
    const going = projectText({ ...row, state: "setting_up", problem: { step: "checking", code: "added" } });
    assert.match(going, /reports a problem that this app doesn't know/);
    assert.deepEqual(
      all.filter((text) => text.includes("undefined")),
      [],
    );
  }
  assert.equal(new Set([...states["x-extensible-enum"], "added"].map(projectLook)).size, 9);
});

// Why: an open card can outlast the turn shown on a board that hasn't refreshed yet.
test("a joined change shows its delivery deadline only while it keeps the turn", () => {
  const work = waiting.value;
  assert.ok(validateWorkStatus(work));
  const until = "2026-01-02T03:19:05.000Z";
  const progress = {
    projectId: work.projectId,
    itemId: work.itemId,
    pullRequest: { variant: "none" },
    waitsFor: approvalWait(new Date(until)),
  };
  assert.ok(validateWorkProgress(progress));
  const facts = { work, progress, reason: {}, openApprovals: 1 };
  const at = Date.parse(until);
  assert.match(statusSentence(facts, at - 1).now, /keeps its turn until 2026-01-02 03:19 UTC/);
  // The same kind without a time says that the merge is held, and then somebody has to act.
  const held = statusSentence({ ...facts, progress: { ...progress, waitsFor: { kind: "approval" } } }, at - 1);
  assert.match(held.now, /merge is held/);
  assert.equal(held.action, "end");
  assert.deepEqual(statusSentence(facts, at), statusSentence({ ...facts, progress: {} }, at));
});

// No eligible change yet is different from knowing that nothing is ready.
test("delivery words distinguish an undecided order from one with nothing ready", () => {
  const holder = { variant: "none" } as const;
  assert.equal(
    deliveryLine({ holder, next: { variant: "undecided" } }),
    "No change holds the delivery turn. The order is undecided.",
  );
  assert.equal(
    deliveryLine({ holder, next: { variant: "ordered", itemIds: [] } }),
    "No change holds the delivery turn. No change is waiting that could take it now.",
  );
});
