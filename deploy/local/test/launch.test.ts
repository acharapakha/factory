import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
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

  // Why: only a project without a container needs a way out on this computer, and one that is silent must not count.
  it("starts and checks a proxy on this computer only for a project whose work runs without a container", async () => {
    const fixture = recoveryHome();
    fixture.projectFile(2);
    const { projects } = await readLocal(fixture.at, fixture.env);
    const local = projects.map((project) =>
      project.projectId === id(2) ? { ...project, environment: { run: "machine" as const } } : project,
    );
    const states = new Map(projects.map((p) => [p.projectId, { lifecycle: "active" as const }]));
    const proxies = ({ calls }: Awaited<ReturnType<typeof runLaunch>>) =>
      calls.flatMap(({ name }) => (name.startsWith("machine proxy") ? [name] : []));
    using asked = spyOn(globalThis, "fetch");
    const answer = (headers: Record<string, string>) =>
      asked.mockImplementation(Object.assign(async () => new Response("", { headers }), { preconnect() {} }));

    answer({ "X-Proxy-Answer": "not_connect" });
    const without = await runLaunch(fixture, projects, { installed: states });
    expect(without.ready).toBe(true);
    expect(proxies(without)).toStrictEqual([]);
    expect(asked).not.toHaveBeenCalled();

    for (const resume of [false, true]) {
      const start = await runLaunch(fixture, local, { resume, installed: states });
      expect(start.failure).toBeUndefined();
      expect(start.ready).toBe(true);
      const names = start.calls.map(({ name }) => name);
      expect(proxies(start)).toStrictEqual([`machine proxy ${id(2)}`]);
      expect(names.at(names.indexOf(`machine proxy ${id(2)}`) + 1)).toBe(`runner ${id(2)}`);
      const portFile = (project: string) =>
        start.calls.find((p) => p.name === `runner ${project}`)?.env.FACTORY_PROXY_PORT_FILE;
      expect(portFile(PROJECT)).toBeUndefined();
      const home = (project: string) => start.calls.find((p) => p.name === `runner ${project}`)?.env.FACTORY_HOME;
      expect([home(PROJECT), home(id(2))]).toStrictEqual([undefined, fixture.at.home]);
      const file = portFile(id(2));
      if (!file) expect.unreachable();
      expect(dirname(file)).not.toBe(fixture.at.proxy);
      expect(readFileSync(file, "utf8").trim()).toBe("9123");
      expect(String(asked.mock.lastCall?.[0])).toBe("http://127.0.0.1:9123/");
      // A project that is added later gets its own, too.
      const later = local.map((p) => start.added.pair(p, 1).map(({ name }) => name.split(" ").slice(0, -1).join(" ")));
      expect(later).toStrictEqual([
        ["worker", "runner"],
        ["worker", "machine proxy", "runner"],
      ]);
    }

    // On a Mac the owner can move any project out of its sandbox while the factory runs, so each has its way out.
    const mac = await runLaunch(fixture, projects, { installed: states, platform: "darwin" });
    expect(mac.ready).toBe(true);
    expect(proxies(mac)).toStrictEqual(projects.map(({ projectId }) => `machine proxy ${projectId}`));

    const high = await runLaunch({ ...fixture, env: { ...fixture.env, FACTORY_PORT: "50000" } }, local, {
      installed: states,
    });
    expect(String(high.failure)).toContain("ports below 49152, not 50000");

    answer({});
    const silent = await runLaunch(fixture, local.slice(1), { installed: states });
    expect(silent.ready).toBe(false);
    expect(String(silent.failure)).toContain("machine proxy did not answer on port 9123");
    expect(silent.calls.map(({ name }) => name)).not.toContain("runner");
  });
});
