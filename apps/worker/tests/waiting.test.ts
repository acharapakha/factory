import { afterEach, expect, it, mock, spyOn } from "bun:test";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { clientFor, outboxSink } from "@acharapakha/factory-platform/temporal";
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
  const place = { execution: "execution", historyLength: 40 };
  const position = mock(async (): Promise<typeof place | null> => ({ ...place }));
  const endWait = mock(
    async (
      _id: string,
      _place: object,
      _closed: readonly string[],
      _confirm: (runIds: readonly string[]) => Promise<boolean>,
    ) => true,
  );
  const look = waitingTickets(
    {} as db.ProjectContext,
    {
      position,
      endWait,
      async ask(id) {
        if (id === "other") throw new Error("No worker answers");
        return snapshot;
      },
      inspect: async () => ({ state: "closed", runs: [] }),
    },
    new AbortController().signal,
    (line) => lines.push(line),
  );
  return {
    look,
    snapshot,
    lines,
    settle,
    place,
    position,
    endWait,
    status: () => Object.fromEntries(notes.mock.calls.at(-1)?.[1] ?? []),
  };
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

const ENDED =
  "Ticket ticket waited for runs that have ended without an answer. Ended its workflow so that it restarts from its last saved position.";
const ofTicket = (lines: string[]) =>
  lines.filter((line) => line.includes("ticket ticket") || line.startsWith("Ticket"));

it("ends the exact workflow once all that it waits for has closed and it stood still between two looks", async () => {
  const { look, lines, settle, place, endWait, status } = factory();
  settle.mockResolvedValue("restart");
  await look();
  expect(endWait).not.toHaveBeenCalled();
  // Something happened to the workflow that its state doesn't show.
  place.historyLength++;
  await look();
  expect(endWait).not.toHaveBeenCalled();
  expect(status().ticket).toBe("lost");
  await look();
  expect(endWait.mock.calls).toMatchObject([
    ["ticket", { execution: "execution", historyLength: 41 }, ["run"], expect.any(Function), {}],
  ]);
  expect(ofTicket(lines).at(-1)).toBe(ENDED);
  expect(status().ticket).toBe("restart");
});

// Why: Temporal can list a closed run as pending for ever, and the ticket then never moves again.
it("ends a workflow whose closed run is still pending, but not once that or anything else has reached it", async () => {
  const { snapshot, lines, settle, status } = factory();
  spyOn(db, "readAdmission").mockResolvedValue({ activeItemIds: ["ticket"] } as Awaited<
    ReturnType<typeof db.readAdmission>
  >);
  spyOn(db, "confirmRestart").mockImplementation(async () => {
    duringCheck();
    return true;
  });
  settle.mockResolvedValue("restart");
  const RUNNING = 1;
  const TERMINATED = 5;
  let pending = ["run/run", "hs/step"];
  let duringCheck = () => {};
  const ended: unknown[] = [];
  const events = [{ workflowExecutionStartedEventAttributes: {} }, {}];
  const service = {
    async describeWorkflowExecution({ execution: { workflowId } }: { execution: { workflowId: string } }) {
      const item = workflowId === "wi/ticket";
      return {
        workflowExecutionInfo: {
          execution: { workflowId, runId: "execution" },
          type: { name: "Workflow" },
          status: item ? RUNNING : TERMINATED,
          historyLength: { toNumber: () => events.length },
          startTime: {},
        },
        pendingChildren: item ? pending.map((workflowId) => ({ workflowId })) : [],
      };
    },
    getWorkflowExecutionHistory: async () => ({ history: { events } }),
    async terminateWorkflowExecution({ workflowExecution }: { workflowExecution: unknown }) {
      ended.push(workflowExecution);
      return {};
    },
  };
  const pass = (_: unknown, send: () => Promise<unknown>) => send();
  const connection = {
    workflowService: service,
    ensureConnected: async () => {},
    withDeadline: pass,
    withAbortSignal: pass,
  } as unknown as Parameters<typeof clientFor>[0];
  const sink = outboxSink(clientFor(connection, "00000000-0000-4000-8000-000000000001" as ProjectId));
  const look = waitingTickets(
    {} as db.ProjectContext,
    { ...sink, ask: async () => snapshot, inspect: async () => ({ state: "closed", runs: [] }) },
    new AbortController().signal,
    (line) => lines.push(line),
  );
  for (let looks = 0; looks < 4; looks++) await look();
  expect(ended).toEqual([]);
  expect(status().ticket).toBe("lost");
  expect(lines).toEqual([
    "Ticket ticket stands still. What it waits for has ended without an answer. Nothing was changed.",
  ]);
  pending = ["run/run"];
  // Something reaches the workflow after storage has agreed, so two more looks have to agree.
  duringCheck = () => events.push({});
  await look();
  expect(ended).toEqual([]);
  duringCheck = () => {};
  await look();
  expect(ended).toEqual([]);
  await look();
  expect(ended).toEqual([{ workflowId: "wi/ticket", runId: "execution" }]);
  expect(status().ticket).toBe("restart");
});

it("ends a workflow only after storage has confirmed all runs in its history", async () => {
  const { look, settle, endWait, status } = factory();
  settle.mockResolvedValue("restart");
  const confirm = spyOn(db, "confirmRestart").mockResolvedValue(false);
  endWait.mockImplementation((_id, _place, _closed, confirmed) => confirmed(["earlier", "run"]));
  await look();
  await look();
  expect(confirm.mock.calls).toMatchObject([
    [
      {},
      "ticket",
      { runIds: ["run"], runClosed: true, closedStepIds: ["step"] },
      ["earlier", "run"],
      expect.any(Function),
    ],
  ]);
  expect(status().ticket).toBe("lost");
  confirm.mockResolvedValue(true);
  await look();
  expect(status().ticket).toBe("restart");
});

it("leaves a workflow alone that still has something under way", async () => {
  const { look, settle, position, endWait, status } = factory();
  settle.mockResolvedValue("restart");
  position.mockResolvedValue(null);
  await look();
  await look();
  expect(endWait).not.toHaveBeenCalled();
  expect(status().ticket).toBe("lost");
});

it("leaves a workflow alone that storage would not restart", async () => {
  const { look, endWait, status } = factory();
  await look();
  await look();
  expect(status().ticket).toBe("lost");
  expect(endWait).not.toHaveBeenCalled();
});

it("only reports a ticket whose workflow moved at the last moment, and tries again after a failed call", async () => {
  const { look, lines, settle, endWait, status } = factory();
  settle.mockResolvedValue("restart");
  await look();
  endWait.mockResolvedValueOnce(false);
  await look();
  expect(status().ticket).toBe("lost");
  endWait.mockRejectedValueOnce(new Error("Unavailable"));
  await look();
  expect(status().ticket).toBeNull();
  await look();
  expect(status().ticket).toBe("restart");
  expect(ofTicket(lines)).toEqual([
    "Ticket ticket stands still. What it waits for has ended without an answer. Nothing was changed.",
    "Cannot confirm the end of the workflow of ticket ticket. Will retry.",
    ENDED,
  ]);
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
