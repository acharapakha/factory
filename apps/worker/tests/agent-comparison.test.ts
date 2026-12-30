import { describe, expect, it } from "bun:test";
import {
  type AgentInventory,
  compareAgents,
  type HostAgent,
  type HostContainer,
  type RecordedAgent,
} from "@acharapakha/factory-features/session/activities/host";

describe("factory agent comparison", () => {
  function factory() {
    const run = { runId: "old", generation: 1, revision: 1, itemId: "ticket", ended: false, working: true, held: true };
    const agent: HostAgent = {
      runId: run.runId,
      generation: run.generation,
      assignmentId: "assignment",
      working: true,
      process: { pid: 7, startedAt: 1, alive: true },
      containerId: "box",
      activityAt: 1,
    };
    const box: HostContainer = { id: "box", runId: run.runId, assignmentId: "assignment" };
    const other = { ...box, id: "foreign" };
    const engine = new Map([
      [box.id, { box, owned: true }],
      [other.id, { box: other, owned: false }],
    ]);
    const active = new Map([[run.runId, agent]]);
    const records = new Map<string, RecordedAgent & { workflow: "open" | "closed" }>([
      [run.runId, { ...run, workflow: "open" }],
    ]);
    let previous: ReadonlySet<string> = new Set();
    let epoch = "runner";
    let paused = false;
    function replaced(old: RecordedAgent) {
      records.set(old.runId, { ...old, ended: true, working: false, held: false, workflow: "closed" });
      active.delete(old.runId);
      engine.delete(box.id);
      records.set("new", { ...run, runId: "new", workflow: "open" });
      active.set("new", { ...agent, runId: "new", process: { pid: 8, startedAt: 2, alive: true }, containerId: "new" });
      engine.set("new", { owned: true, box: { ...box, id: "new", runId: "new" } });
      paused = false;
    }
    function look(available = true) {
      const inventory: AgentInventory = {
        epoch,
        agents: [...active.values()],
        containers: [...engine.values()].filter(({ owned }) => owned).map(({ box }) => box),
      };
      const next = compareAgents([...records.values()], available ? inventory : undefined, previous);
      previous = next.seen;
      for (const action of next.corrections) {
        if (action.kind === "remove") engine.delete(action.container.id);
        else if (action.kind === "cleanup") {
          active.delete(action.agent.runId);
          engine.delete(box.id);
        } else replaced(action.run);
      }
    }
    return {
      look,
      active,
      records,
      engine,
      agent,
      run,
      restartRunner() {
        active.clear();
        epoch = "restarted";
        // Losing the host activity is delivered by Temporal's existing heartbeat timeout.
        const old = records.get(run.runId);
        if (old?.workflow === "open") records.set(old.runId, { ...old, workflow: "closed" });
        engine.delete(box.id);
      },
      restartWorker() {
        previous = new Set();
        records.set(run.runId, { ...run, workflow: "closed" });
      },
      pause() {
        paused = true;
      },
      get paused() {
        return paused;
      },
    };
  }

  for (const [cause, disrupt] of [
    [
      "the program exits from outside",
      (f) => {
        if (f.agent.process) f.agent.process.alive = false;
      },
    ],
    ["the container is removed", (f) => f.engine.delete("box")],
    ["the runner restarts", (f) => f.restartRunner()],
    ["the worker restarts after the run workflow fails", (f) => f.restartWorker()],
    [
      "the factory stops and starts",
      (f) => {
        f.restartRunner();
        f.restartWorker();
      },
    ],
  ] as const satisfies readonly [string, (f: ReturnType<typeof factory>) => void][]) {
    it(`restores exactly one working agent after ${cause}`, () => {
      const f = factory();
      f.look();
      disrupt(f);
      f.look();
      expect(f.records.get("old")?.held).toBe(true);
      f.look();
      f.look();
      expect([...f.active.keys()]).toEqual(["new"]);
      expect(f.records.get("old")).toMatchObject({ ended: true, held: false });
      expect(f.engine.has("box")).toBe(false);
    });
  }

  it("keeps a working agent and its reservation over repeated looks", () => {
    const f = factory();
    for (let look = 0; look < 10; look++) f.look();
    expect([...f.active.keys()]).toEqual(["old"]);
    expect(f.records.get("old")?.held).toBe(true);
  });

  it("requires consecutive available looks with the same loss", () => {
    const f = factory();
    f.engine.delete("box");
    f.look();
    f.look(false);
    f.look();
    expect(f.records.get("old")?.held).toBe(true);
    if (!f.agent.process) expect.unreachable();
    f.agent.process.alive = false;
    f.look();
    expect(f.records.get("old")?.held).toBe(true);
    f.look();
    expect([...f.active.keys()]).toEqual(["new"]);
  });

  it("cleans up its unneeded program before removing its container", () => {
    const f = factory();
    f.records.clear();
    f.look();
    expect([...f.active.keys()]).toEqual(["old"]);
    f.look();
    expect([...f.active.keys()]).toEqual([]);
    expect([...f.engine.keys()]).toEqual(["foreign"]);
  });

  it("removes an owned container without a run and leaves the foreign container", () => {
    const f = factory();
    f.records.clear();
    f.active.clear();
    f.look();
    f.look();
    expect([...f.engine.keys()]).toEqual(["foreign"]);
  });

  it("frees the failed runs that paused three tickets at start", () => {
    for (const f of [factory(), factory(), factory()]) {
      f.restartWorker();
      f.pause();
      f.look();
      f.look();
      f.look();
      expect(f.paused).toBe(false);
      expect(f.records.get("old")?.held).toBe(false);
      expect([...f.active.keys()]).toEqual(["new"]);
    }
  });
});
