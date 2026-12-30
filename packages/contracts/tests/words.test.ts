import { describe, expect, it } from "bun:test";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import sample from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { validateProjectId, validateWorkStatus } from "../src/index.ts";
import { changeText, deliveryLine, failureText, notMoving, projectLook, projectText } from "../src/words/index.ts";
import { checked } from "./values.ts";

describe("words", () => {
  it("marks the ticket from its stored transition at exactly 30 minutes and never after it ends", () => {
    const work: unknown = sample.value;
    if (!validateWorkStatus(work) || !work.lastTransitionAt) expect.unreachable();
    const threshold = Date.parse(work.lastTransitionAt) + 30 * 60_000;
    const facts = { work, progress: {}, reason: {}, openApprovals: 1 };
    expect(notMoving(facts, threshold - 1)).toBeUndefined();
    expect(notMoving(facts, threshold)).toEqual({
      since: work.lastTransitionAt,
      waitingFor: "The change is ready and waits for an approval.",
    });
    expect(notMoving({ ...facts, work: { ...work, status: "closed" } }, threshold)).toBeUndefined();
  });

  it("reports a missing workflow even with an orphaned working run and an open approval", () => {
    const work: unknown = sample.value;
    if (!validateWorkStatus(work) || !work.lastTransitionAt || work.tasks.variant !== "known") expect.unreachable();
    const [task] = work.tasks.items;
    if (!task?.run) expect.unreachable();
    const facts = {
      work: {
        ...work,
        tasks: { ...work.tasks, items: [{ ...task, run: { ...task.run, phase: "in_turn" as const } }] },
      },
      progress: { waitsFor: { kind: "workflow_missing" as const } },
      reason: {},
      openApprovals: 1,
    };
    expect(notMoving(facts, Date.parse(work.lastTransitionAt) + 30 * 60_000)).toEqual({
      since: work.lastTransitionAt,
      waitingFor: expect.stringContaining("The factory could not find a workflow"),
    });
  });

  // Why: the reason comes from a tracker as open text, and names like these exist on every plain object.
  it("an unknown reason is shown as it is, also one that every object knows", () => {
    for (const reason of ["constructor", "toString", "brand_new"])
      expect(failureText(reason)).toBe(`Reason: ${reason}.`);
  });

  // Why: a browser has no Buffer, and its latin1 decoder would turn 0x80 to 0x9f into other signs.
  it("bytes that are no UTF-8 are written out without Node", () => {
    const { Buffer } = globalThis;
    let lines: readonly string[];
    try {
      Reflect.deleteProperty(globalThis, "Buffer");
      ({ lines } = changeText(Uint8Array.of(0x2b, 0x41, 0x5c, 0x80, 0x9f, 0xff)));
    } finally {
      globalThis.Buffer = Buffer;
    }
    expect(lines).toStrictEqual(["!+A\\\\\\x{80}\\x{9f}\\x{ff}"]);
  });

  // Why: the lists of states and codes are open, so the compiler no longer says that one lacks its sentence.
  it("each known state and refusal of a project has a sentence of its own, also for a change", () => {
    const { InstanceProjectState_v1: states, ProjectRequestProblemCode_v1: codes } = instanceApi.components.schemas;
    const requests = [
      { name: "docs", repository: "acme/docs", linearTeam: "DOC" },
      { name: "docs", changeOf: checked(validateProjectId, "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc") },
    ];
    for (const row of requests) {
      const refusal = (code: string) => projectText({ ...row, state: "refused", problem: { step: "checking", code } });
      const said = states["x-extensible-enum"].map((state) => projectText({ ...row, state }));
      const refused = codes["x-extensible-enum"].map(refusal);
      const all = [...said, projectText({ ...row, state: "added" }), ...refused, refusal("added")];
      expect(new Set(all).size).toBe(all.length);
      // As long as the request isn't over, nobody has refused it.
      const going = projectText({ ...row, state: "setting_up", problem: { step: "checking", code: "added" } });
      expect(going).toMatch(/reports a problem that this app doesn't know/);
      expect(all.filter((text) => text.includes("undefined"))).toStrictEqual([]);
    }
    expect(new Set([...states["x-extensible-enum"], "added"].map(projectLook)).size).toBe(9);
  });

  // No eligible change yet is different from knowing that nothing is ready.
  it("delivery words distinguish an undecided order from one with nothing ready", () => {
    const holder = { variant: "none" } as const;
    expect(deliveryLine({ holder, next: { variant: "undecided" } })).toBe(
      "No change holds the delivery turn. The order is undecided.",
    );
    expect(deliveryLine({ holder, next: { variant: "ordered", itemIds: [] } })).toBe(
      "No change holds the delivery turn. No change is waiting that could take it now.",
    );
  });
});
