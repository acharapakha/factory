import { afterEach, describe, expect, it } from "bun:test";
import { readLocal } from "../factory.ts";
import { cleanHomes, id, PROJECT, recoveryHome } from "./home.ts";
import { runLaunch } from "./launch-machine.ts";

describe("launch", () => {
  afterEach(cleanHomes);

  it("every project may use all places, and runners use the installed ones on start and resume", async () => {
    const fixture = recoveryHome();
    fixture.projectFile(2);
    const { projects } = await readLocal(fixture.at, fixture.env);
    const installed = (first: number, second: number) =>
      new Map([
        [PROJECT, { lifecycle: "active" as const, places: first }],
        [id(2), { lifecycle: "active" as const, places: second }],
      ]);
    const start = await runLaunch(fixture, projects, { installed: installed(3, 6) });
    expect(start.failure).toBeUndefined();
    expect(start.ready).toBe(true);
    expect(start.text).toMatch(/Room for 6 agents, limited by memory/);
    expect(start.text).toMatch(/keeps 3 agents until a start without open tickets/);
    const counts = (run: typeof start, name: string) =>
      [PROJECT, id(2)].map(
        (project) => run.calls.find((program) => program.name === `${name} ${project}`)?.env?.FACTORY_AGENT_PLACES,
      );
    expect(counts(start, "project setup")).toStrictEqual(["6", "6"]);
    expect(counts(start, "runner")).toStrictEqual(["3", "6"]);
    const resumed = await runLaunch(fixture, projects, { resume: true, installed: installed(4, 3) });
    expect(resumed.failure).toBeUndefined();
    expect(resumed.ready).toBe(true);
    expect(resumed.calls.map(({ name }) => name).join("\n")).not.toMatch(/project setup/);
    expect(counts(resumed, "runner")).toStrictEqual(["4", "3"]);
  });
});
