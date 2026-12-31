import { afterEach, expect, it, mock, spyOn } from "bun:test";
import * as db from "@acharapakha/factory-platform-db";
import { waitingTickets } from "../src/bindings/waiting.ts";

afterEach(() => mock.restore());

function factory() {
  const snapshot = {
    item: { tag: "running" },
    effectSeq: 7,
    nextStageId: "review",
    tasks: { task: { tag: "waiting_human_step", stepId: "step" } },
    runs: { run: "task" },
    stoppedRuns: [] as string[],
    approval: null,
    awaitedEvidence: null,
    workDefinition: { typeId: "ticket" },
  };
  const lines: string[] = [];
  const settle = spyOn(db, "settleStandstill").mockResolvedValue("lost");
  const notes = spyOn(db, "noteStandstills").mockResolvedValue([]);
  spyOn(db, "readAdmission").mockResolvedValue({ activeItemIds: ["ticket", "other"] } as Awaited<
    ReturnType<typeof db.readAdmission>
  >);
  const look = waitingTickets(
    {} as db.ProjectContext,
    {
      async ask(id) {
        if (id === "other") throw new Error("No worker answers");
        return snapshot;
      },
      inspect: async () => ({ state: "closed", runs: [] }),
    },
    new AbortController().signal,
    (line) => lines.push(line),
  );
  return { look, snapshot, lines, settle, status: () => Object.fromEntries(notes.mock.calls.at(-1)?.[1] ?? []) };
}

it("checks each wait twice and reports it once even when another ticket cannot be read", async () => {
  const { look, snapshot, lines, settle, status } = factory();
  await look();
  expect(settle).not.toHaveBeenCalled();
  expect(lines).toEqual([]);
  await look();
  await look();
  expect(settle.mock.calls[0]?.[2]).toMatchObject({ runIds: ["run"], runClosed: true, closedStepIds: ["step"] });
  expect(lines.sort()).toEqual([
    "Cannot tell what ticket other waits for. Nothing was changed.",
    "Ticket ticket stands still. What it waits for has ended without an answer. Nothing was changed.",
  ]);
  expect(status()).toEqual({ ticket: "lost", other: "unknown" });
  snapshot.effectSeq++;
  await look();
  expect(status().ticket).toBeNull();
  settle.mockRejectedValue(new Error("Cannot read the answer"));
  await look();
  expect(status().ticket).toBe("unknown");
});

it("leaves moving, paused and stopped work alone", async () => {
  const { look, snapshot, settle } = factory();
  await look();
  snapshot.effectSeq++;
  await look();
  snapshot.stoppedRuns.push("run");
  await look();
  await look();
  snapshot.stoppedRuns = [];
  snapshot.item.tag = "paused";
  await look();
  await look();
  expect(settle).not.toHaveBeenCalled();
});
