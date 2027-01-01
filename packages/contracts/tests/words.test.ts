import { describe, expect, it } from "bun:test";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import sample from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { validateProjectId, validateWorkStatus } from "../src/index.ts";
import {
  changeText,
  deliveryLine,
  failureText,
  notMoving,
  projectLook,
  projectText,
  statusSentence,
} from "../src/words/index.ts";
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

  it("shows a failed check ahead of the agent step without calling the owner after 30 minutes", () => {
    const work: unknown = sample.value;
    if (!validateWorkStatus(work) || !work.lastTransitionAt) expect.unreachable();
    const at = Date.parse(work.lastTransitionAt) + 30 * 60_000;
    for (const [code, next] of [
      ["ci_failed", "the factory tries to run the failed check once more and waits for the result."],
      [
        "ci_return",
        "the factory checks whether it can send the failed check back to the writer. A corrected commit needs your approval.",
      ],
    ] as const) {
      const progress = { waitsFor: { kind: "checks", reason: `${code}:unit_test` } };
      const facts = { work, progress, reason: {}, openApprovals: 0 };
      expect(statusSentence(facts, at)).toStrictEqual({ now: "A check on the pull request failed: unit_test.", next });
      expect(notMoving(facts, at)).toBeUndefined();
    }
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
    for (const endReason of ["ticket_not_stored", "start_not_delivered"]) {
      const received = {
        work: { ...work, status: "received" as const },
        progress: {},
        reason: { endReason },
        openApprovals: 0,
      };
      const { now, next } = statusSentence(received, 0);
      expect(now).not.toContain("automatically");
      expect(next).toContain("continues automatically");
    }
    expect(notMoving(facts, Date.parse(work.lastTransitionAt) + 30 * 60_000)).toEqual({
      since: work.lastTransitionAt,
      waitingFor: expect.stringContaining("The factory could not find a workflow"),
    });
  });

  it("uses the last activity independently of the age of an agent's report", () => {
    const work: unknown = sample.value;
    if (!validateWorkStatus(work) || work.tasks.variant !== "known") expect.unreachable();
    const [task] = work.tasks.items;
    if (!task?.run) expect.unreachable();
    const { runId } = task.run;
    const facts = {
      work: {
        ...work,
        stage: { stageId: "validate", traversalSeq: 2, state: "running" },
        tasks: { ...work.tasks, items: [{ ...task, run: { runId, phase: "in_turn" } }] },
      },
      progress: {},
      reason: {},
      openApprovals: 0,
    };
    const recent = { runId, at: "2026-01-02T03:04:05.000Z" };
    const report = { runId, at: "2026-01-02T02:54:05.000Z", line: "Progress: running tests | 60% | 5 min" };
    const now = Date.parse(recent.at) + 2_000;
    const repairing = statusSentence(
      {
        ...facts,
        reason: { endReason: "returned:repair-2-check" },
        reports: [{ ...report, line: "Progress: fixing tests | 5% | 5 min" }],
      },
      now,
    );
    expect(repairing.now).toMatch(
      /^Stage: validate\. Repair round 2\. The change went back because a check failed.*5 % of this turn done/,
    );
    const refused = "change_unscannable:decode-depth-exceeded:src~file.ts";
    expect(statusSentence({ ...facts, reason: { endReason: `returned:round:${refused}` } }, now).now).toContain(
      "Correction 1 of 1. The factory could not finish scanning the change. src/file.ts",
    );
    expect(
      statusSentence(
        {
          ...facts,
          work: { ...facts.work, status: "paused" },
          reason: { endReason: refused },
        },
        now,
      ).now,
    ).toContain("The work is paused after 1 correction. The factory could not finish scanning the change.");
    expect(statusSentence({ ...facts, reports: [recent] }, now).now).toContain("last active 2 s ago");
    expect(statusSentence({ ...facts, reports: [recent] }, now + 60_000).now).toContain("last active 1 min ago");
    expect(statusSentence({ ...facts, reports: [report, recent] }, now).now).toContain(
      "running tests, 60 % of this turn done, about 5 more minutes (said 10 min ago)",
    );
    expect(
      statusSentence(
        {
          ...facts,
          reports: [report, recent],
          progress: {
            waitsFor: { kind: "checks", reason: "in_merge_queue" },
          },
        },
        now,
      ).now,
    ).toBe("Waiting in the merge queue.");
  });

  it("still names the active step when another agent has released its turn", () => {
    const work: unknown = {
      ...sample.value,
      stage: { stageId: "validate", traversalSeq: 2, state: "running" },
      tasks: {
        variant: "known",
        omitted: 0,
        items: [
          { assignmentId: "part-1", state: "running", run: { runId: "run-1", phase: "idle" } },
          { assignmentId: "part-2", state: "running", run: { runId: "run-2", phase: "in_turn" } },
        ],
      },
    };
    if (!validateWorkStatus(work)) expect.unreachable();
    expect(statusSentence({ work, progress: {}, reason: {}, openApprovals: 0 }, 0).now).toBe(
      "An agent is checking the change.",
    );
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

  // Why: a project that was not finished, or whose file could not be written, has no allowed address.
  it("a project with a problem names no network address as allowed", () => {
    const found = {
      repository: "acme/docs",
      account: "acme",
      baseBranch: "main",
      team: { key: "DOC", name: "Docs" },
      profile: "main",
      model: "model-1",
      effort: "high",
      workType: "ticket",
      allowedHosts: [],
      approvedHosts: ["docs.example.org"],
      skippedPaths: [],
    };
    const problem = { step: "checking", code: "name_in_use" };
    for (const state of ["down", "refused"])
      expect(projectText({ name: "docs", state, found, problem })).not.toContain("docs.example.org");
    expect(projectText({ name: "docs", state: "down", found })).toContain("docs.example.org");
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
