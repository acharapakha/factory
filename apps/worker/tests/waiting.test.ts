import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import type { ProjectContext } from "@acharapakha/factory-platform-db";
import * as db from "@acharapakha/factory-platform-db";
import { waitingTickets } from "../src/bindings/waiting.ts";

type Found = Awaited<ReturnType<typeof db.settleStandstill>>;

describe("the look at waiting tickets", () => {
  afterEach(() => mock.restore());

  function factory(found: Found) {
    const snapshot = {
      item: { tag: "running" },
      intake: { tag: "admitted" },
      effectSeq: 7,
      tasks: {} as Record<string, { tag: string; stepId: string }>,
      runs: { run: "task" } as Record<string, string>,
      stoppedRuns: [] as string[],
      approval: null,
      awaitedEvidence: null,
      workDefinition: { typeId: "ticket" },
    };
    const f = {
      run: "closed" as "open" | "closed" | "missing",
      step: "open" as "open" | "closed",
      /** The tickets whose workflow can't be asked, and those whose workflow has closed. */
      unreadable: new Set<string>(),
      closed: false,
      lines: [] as string[],
      /** What the status of each ticket says after the last look. */
      status: {} as Record<string, unknown>,
    };
    const reads = spyOn(db, "settleStandstill").mockResolvedValue(found);
    spyOn(db, "noteStandstills").mockImplementation(async (_, notes) => {
      f.status = Object.fromEntries(notes);
      return [];
    });
    const admission = { activeItemIds: ["T"] } as unknown as Awaited<ReturnType<typeof db.readAdmission>>;
    spyOn(db, "readAdmission").mockImplementation(async () => admission);
    const look = waitingTickets(
      {} as ProjectContext,
      {
        async ask(itemId) {
          if (f.unreadable.has(itemId)) throw new Error("No worker answers");
          return f.closed ? null : structuredClone(snapshot);
        },
        inspect: async ({ kind }) => {
          const state = kind === "run" ? f.run : f.step;
          return state === "closed" ? { state, runs: [] } : { state };
        },
      },
      new AbortController().signal,
      (line) => f.lines.push(line),
    );
    return { f, snapshot, admission, reads, look };
  }

  for (const [found, line] of [
    ["answer", "Ticket T stands still. The answer it waits for has already come. The factory has sent it again."],
    ["lost", "Ticket T stands still. What it waits for has ended without an answer. Nothing was changed."],
    ["unknown", "Ticket T stands still. Nothing stored says what became of what it waits for. Nothing was changed."],
  ] as const)
    it(`says once that a ticket stands still when two looks agree: ${found}`, async () => {
      const { f, look, snapshot } = factory(found);
      await look();
      expect(f.lines).toEqual([]);
      expect(f.status).toEqual({ T: null });
      await look();
      await look();
      expect(f.lines).toEqual([line]);
      expect(f.status).toEqual({ T: found });
      // A later wait is another one, and the ticket has moved.
      snapshot.effectSeq += 1;
      await look();
      expect(f.lines).toHaveLength(1);
      expect(f.status).toEqual({ T: null });
      await look();
      expect(f.lines).toEqual([line, line]);
    });

  it("tells storage which runs and steps have ended", async () => {
    const { f, look, snapshot, reads } = factory(null);
    snapshot.tasks = { task: { tag: "waiting_human_step", stepId: "step" } };
    f.step = "closed";
    await look();
    await look();
    expect(reads.mock.calls.map(([, , waits]) => waits)).toEqual([
      {
        approvalId: null,
        stepIds: ["step"],
        closedStepIds: ["step"],
        runIds: ["run"],
        direction: false,
        intake: false,
        runClosed: true,
      },
    ]);
    expect(f.lines).toEqual([]);
  });

  it("leaves out a ticket that goes on, is stopped, paused or closed", async () => {
    const { f, look, snapshot, reads } = factory("lost");
    for (let step = 0; step < 3; step++) {
      snapshot.effectSeq += 1;
      await look();
    }
    snapshot.stoppedRuns = ["run"];
    await look();
    await look();
    snapshot.stoppedRuns = [];
    snapshot.item.tag = "paused";
    await look();
    await look();
    snapshot.item.tag = "running";
    f.closed = true;
    await look();
    await look();
    expect(reads).not.toHaveBeenCalled();
    expect(f.lines).toEqual([]);
  });

  it("says when it can't tell, and still looks at the other tickets", async () => {
    const { f, look, admission, reads } = factory("lost");
    (admission.activeItemIds as string[]).push("U");
    f.unreadable.add("U");
    const unreadable = (id: string) => `Cannot tell what ticket ${id} waits for. Nothing was changed.`;
    await look();
    await look();
    expect(f.lines.sort()).toEqual([
      unreadable("U"),
      "Ticket T stands still. What it waits for has ended without an answer. Nothing was changed.",
    ]);
    expect(f.status).toEqual({ T: "lost", U: "unknown" });
    // Neither a run that the server doesn't know nor a failed read is a loss.
    f.lines.length = 0;
    f.run = "missing";
    await look();
    await look();
    expect(f.lines).toEqual([unreadable("T")]);
    f.lines.length = 0;
    f.run = "closed";
    reads.mockRejectedValue(new Error("No database"));
    await look();
    await look();
    await look();
    expect(f.lines).toEqual([unreadable("T")]);
  });
});
