// Projects that are asked for while the factory runs: the real launcher, queue and files, with small programs in place
// of the real ones. The API's part is its own handlers over HTTP, with a stand-in for the database.
import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { projectAdmissionOpen } from "../../../apps/api/src/bindings/instance-projects.ts";
import type { ProjectSettingsChange } from "../../../apps/api/src/bindings/project-requests.ts";
import { validateItemId, validateProjectId } from "../../../packages/contracts/src/index.ts";
import { ApiError } from "../../../packages/contracts/src/sdk.ts";
import { parseWorkerProfiles } from "../../../packages/features/projects/src/api/index.ts";
import { selectProfile } from "../../../packages/features/scheduling/src/activities/index.ts";
import { aFence, aLogicalTurn, aRelease } from "../../../packages/testkit/src/index.ts";
import { type Places, readLocal, writePrivate } from "../factory.ts";
import { onlyMaintenance } from "../maintenance.ts";
import { additionProblem } from "../recovery.ts";
import { fixturePacks, id, PROJECT } from "./home.ts";

import { assertRunning, cleanLaunchers, factory, advance as pause, type Readiness, until } from "./launcher.ts";

const running = (started: readonly string[]) => {
  for (const line of started) assertRunning(Number(line.split(" ")[2]));
};

/** What a backup does while it runs. */
function holdAdditions(at: Places, since: string) {
  writePrivate(join(at.home, "additions.json"), JSON.stringify({ kind: "backup", since }));
  return onlyMaintenance(at);
}

describe("projects that are asked for later", () => {
  afterEach(cleanLaunchers);

  it("the last project stays readable across a stop and reboot, then starts with fresh checks", async () => {
    const { launch, readiness, lines, rows, read, put, putJson, control } = await factory();
    const up = await launch();
    const before = lines("started");
    if (before.length !== 2) expect.unreachable();
    expect(lines(`places-${PROJECT}`)).toStrictEqual(["6"]);
    put("lost-answer", "");
    await control(PROJECT, "suspend", up.text);
    if (rows()[0]?.lifecycle !== "suspended") expect.unreachable();
    expect([readiness().served, readiness().ready]).toStrictEqual([[PROJECT], []]);
    for (const program of before) expect(() => running([program])).toThrow(/ESRCH/);
    await up.stop();
    // An earlier version installed two. The start skips the setup, so the resume has to bring what it planned.
    putJson("rows", [{ ...rows()[0], places: 2 }]);
    const next = await launch();
    expect(lines("started")).toStrictEqual(before);
    expect([readiness().served, readiness().ready]).toStrictEqual([[PROJECT], []]);
    if (!read("api").FACTORY_RUNNER_PORT) expect.unreachable();
    if (read("api").FACTORY_PROJECTS !== PROJECT) expect.unreachable();
    expect(next.text()).toMatch(/Starting board/);
    await control(PROJECT, "resume", next.text);
    if (rows()[0]?.lifecycle !== "active") expect.unreachable();
    expect(readiness().ready, next.text()).toStrictEqual([PROJECT]);
    if (lines("started").length !== 4) expect.unreachable();
    expect(lines(`places-${PROJECT}`)).toStrictEqual(["6"]);
    running(lines("started").slice(2));
    await next.stop();
  });

  // Why: the owner moves a project between the sandbox and the Mac while its tickets go on.
  it("a move of a project's place reaches the operator and restarts no program", async () => {
    const { launch, readiness, lines, control } = await factory();
    const up = await launch();
    const before = lines("started");
    await control(PROJECT, "place", up.text);
    expect(lines("moved"), up.text()).toStrictEqual([`${PROJECT} machine`]);
    expect(lines("started")).toStrictEqual(before);
    running(before);
    expect(readiness().ready).toStrictEqual([PROJECT]);
    await up.stop();
  });

  // Why: the projects share the API, the proxy and the launcher. A stop may cost only the project that it names.
  it("another project's programs stay up while the first one is stopped and started", async () => {
    const { launch, readiness, lines, ask, control, put, putJson, snapshot } = await factory();
    const up = await launch();
    const { projectId } = await (await ask()).to("ready", up.text);
    const [first, other] = [lines("started").slice(0, 2), lines("started").slice(2)];
    await control(PROJECT, "suspend", up.text);
    for (const program of first) expect(() => running([program])).toThrow(/ESRCH/);
    running(other);
    expect([readiness().served, readiness().ready]).toStrictEqual([[PROJECT, projectId], [projectId]]);
    await control(PROJECT, "resume", up.text);
    expect(readiness().ready.toSorted(), up.text()).toStrictEqual([PROJECT, projectId].toSorted());
    running(other);
    if (lines("started").length !== 6) expect.unreachable();
    running(lines("started").slice(4));

    // A resume keeps the stopped project readable, doesn't start it and doesn't call it broken.
    await control(PROJECT, "suspend", up.text);
    await up.stop();
    put("mounted", "");
    const inventory = [PROJECT, projectId].flatMap((each) => snapshot({ projectId: each }).projects);
    putJson("inventory", {
      state: "complete",
      projects: inventory.map((p) => (p.projectId === PROJECT ? { ...p, lifecycle: "suspended" } : p)),
    });
    const resumed = await launch("resume");
    expect(readiness().served.toSorted(), resumed.text()).toStrictEqual([PROJECT, projectId].toSorted());
    expect(readiness().ready, resumed.text()).toStrictEqual([projectId]);
    expect(resumed.text()).not.toMatch(/Not running/);
    await resumed.stop();
  });

  // Why: the command is stored by then. Forgetting it would leave the programs running and say that all is well.
  it("a stop whose checkout changes meanwhile asks for a restart, which follows what was stored", async () => {
    const { launch, readiness, lines, put, control } = await factory();
    const up = await launch();
    put("new-checkout", "");
    void control(PROJECT, "suspend", up.text).catch(() => {});
    await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
    await up.stop();
    const next = await launch();
    expect([readiness().served, readiness().ready, lines("started").length]).toStrictEqual([[PROJECT], [], 2]);
    await next.stop();
  });

  // Each project has its own worker, so both reviews can approve, and the owner must hear about both.
  it("startup names every project where a passed review approves", async () => {
    const { launch, projectFile } = await factory();
    projectFile(2);
    const up = await launch();
    for (const project of [PROJECT, id(2)]) {
      const notices = up
        .text()
        .split("\n")
        .filter((line) => line.includes(project) && line.includes("reviewApproval: false"));
      expect(notices.length, up.text()).toBe(1);
      expect(notices[0] ?? "").toMatch(/passed review can approve changes without you/);
      expect(notices[0] ?? "").toMatch(/sole enabled provider/);
    }
    await up.stop();
  });

  // Why: the switch stands in the file of one project, and the API must learn which one, wherever it stands in the list.
  it("one project may let a program approve beside others, and two may not", async () => {
    const { root, launch, projectFile, putJson, claims, lines, readiness } = await factory();
    const on = (text: string) => text.replace("passthrough: false", "passthrough: true");
    projectFile(1);
    projectFile(2, on);
    putJson("rows", [
      { projectId: PROJECT, lifecycle: "active", claims: claims(1) },
      { projectId: id(2), lifecycle: "suspended", claims: claims(2) },
    ]);
    const up = await launch();
    expect(readiness().served.toSorted(), up.text()).toStrictEqual([PROJECT, id(2)].toSorted());
    const { FACTORY_PASSTHROUGH: named } = JSON.parse(readFileSync(join(root, "api"), "utf8"));
    expect(named).toBe(id(2));
    await up.stop();
    const before = lines("started");
    projectFile(1, on);
    const refused = await launch();
    expect(refused.text()).toMatch(/Set passthrough: true in one project at most/);
    expect(lines("started")).toStrictEqual(before);
  });

  // Why: the first look at what was stored can fail too. By the second one the checkout may be another.
  it("a stop that is looked at again only follows what was stored", async () => {
    const { launch, readiness, put, control } = await factory();
    const up = await launch();
    put("no-inventory", "");
    void control(PROJECT, "suspend", up.text).catch(() => {});
    await until(() => up.text().includes("Will check again"), up.text);
    put("head", "b".repeat(40));
    put("a-minute-later", "");
    await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
    await up.stop();
  });

  // Why: its programs run by then. Without the second try nobody could start a ticket before the next full start.
  it("a started project becomes ready once its readiness can be written again", async () => {
    const { launch, readiness, lines, put, remove, control } = await factory();
    const up = await launch();
    await control(PROJECT, "suspend", up.text);
    put("disk-broken", "");
    const started = control(PROJECT, "resume", up.text);
    await until(() => up.text().includes("Will check again"), up.text);
    expect(readiness().ready).toStrictEqual([]);
    remove("disk-broken");
    put("a-minute-later", "");
    await started;
    expect(readiness().ready, up.text()).toStrictEqual([PROJECT]);
    if (lines("started").length !== 4) expect.unreachable();
    await up.stop();
  });

  // Why: once the stop is stored, the API may not go on calling the project ready.
  it("a stop is carried out although the disk is full by then", async () => {
    const { launch, readiness, lines, put, remove, control } = await factory();
    const up = await launch();
    put("fill-disk", "");
    await control(PROJECT, "suspend", up.text);
    expect([readiness().served, readiness().ready], up.text()).toStrictEqual([[PROJECT], []]);
    for (const program of lines("started")) expect(() => running([program])).toThrow(/ESRCH/);
    remove("disk-full");
    await up.stop();
  });

  // Why: a resume starts what the record names. A project whose setup failed was not checked with this build.
  it("a start whose setup fails stays out of the record", async () => {
    const { at, launch, readiness, put, control } = await factory();
    // An earlier start left it, and it isn't even readable.
    const stale = join(at.home, "project-requests", `${PROJECT}.control.json`);
    mkdirSync(dirname(stale), { mode: 0o700 });
    writePrivate(stale, "{");
    const recorded = () => JSON.parse(readFileSync(join(at.home, "installation.json"), "utf8")).projectId;
    const up = await launch();
    if (existsSync(stale)) expect.unreachable();
    await control(PROJECT, "suspend", up.text);
    await up.stop();
    const next = await launch();
    put("fail-first-setup", "");
    await control(PROJECT, "resume", next.text);
    expect(next.text()).toMatch(/is active but down/);
    expect([readiness().ready, recorded()]).toStrictEqual([[], ""]);
    await next.stop();
  });

  it("a live host edit leaves the first project running and the addition queue open", async () => {
    const { at, launch, ask, lines, readiness } = await factory();
    const up = await launch();
    try {
      const file = join(at.home, "project.yaml");
      await until(() => readiness().additions.open, up.text);
      const before = lines("started");
      writePrivate(file, `${readFileSync(file, "utf8")}\nallowedHosts: [registry.npmjs.org]\n`);
      await (await ask()).to("ready", up.text);
      running(before);
    } finally {
      await up.stop();
    }
  });

  // Why: this is what the queue is for. The owner asks once, and nobody edits a file or starts anything again.
  it("a request becomes a served project while the open one goes on, and a resume accepts both", async () => {
    const { at, put, putJson, snapshot, lines, readiness, launch, client, askInChat, ask, leave, files, read } =
      await factory();
    put("late-failure", "");
    const up = await launch();
    await until(() => readiness().additions.open, up.text);
    expect(read("api").FACTORY_PROJECT_REQUESTS).toBe(join(at.home, "project-requests"));
    expect(readiness().names).toStrictEqual({ [PROJECT]: "factory" });
    const before = lines("started");
    const foreign = await leave({ instanceId: "local", name: "foreign" });
    const { projectId, found } = await (await askInChat()).to("ready", up.text);
    if (found?.repository !== "octo/repo2") expect.unreachable();
    expect(readiness().ready).toStrictEqual([PROJECT, projectId]);
    expect(readiness().names).toStrictEqual({ [PROJECT]: "factory", [projectId]: "docs" });
    // Its runner asks the API before it is ready, so the API must serve the project by then.
    const early: Readiness = read("runner-served");
    expect([early.served, early.ready]).toStrictEqual([[PROJECT, projectId], [PROJECT]]);
    const after = lines("started").map((line) => line.split(" ").slice(0, 2).join(" "));
    expect(after.slice(2)).toStrictEqual([`worker ${projectId}`, `runner ${projectId}`]);
    running(before);
    expect(foreign.read(), "a request of another installation was taken").toBe(undefined);
    expect(files()).toStrictEqual(["docs.yaml"]);
    const { acceptsProjects, projects } = await client.listInstanceProjects();
    if (acceptsProjects !== true) expect.unreachable();
    expect(projects.map(({ name, projectId: each, state }) => [name, each, state])).toStrictEqual([
      ["factory", PROJECT, "ready"],
      ["docs", projectId, "ready"],
    ]);
    const again = await (await ask("again")).to("refused", up.text);
    expect(again.problem).toStrictEqual({
      step: "checking",
      code: "repository_in_use",
      subject: "docs",
      subjectId: projectId,
    });
    expect(again.projectId).not.toBe(projectId);
    expect(readiness().ready).toStrictEqual([PROJECT, projectId]);
    await up.stop();
    expect(readiness().ready).toStrictEqual([]);
    expect(readiness().additions).toStrictEqual({ open: false, because: "maintenance" });

    // The record names both projects now. A resume has no login for a setup, so it leaves a request alone.
    put("mounted", "");
    putJson("inventory", {
      state: "complete",
      projects: [PROJECT, projectId].flatMap((each) => snapshot({ projectId: each }).projects),
    });
    const resumed = await launch("resume");
    expect(readiness().ready.toSorted(), resumed.text()).toStrictEqual([PROJECT, projectId].toSorted());
    expect(readiness().additions).toStrictEqual({ open: false, because: "restart_needed" });
    await expect(ask("later")).rejects.toThrow(
      expect.toSatisfy((e) => e instanceof ApiError && e.problem.code === "POLICY_STORE_UNAVAILABLE"),
    );
    if ((await client.listInstanceProjects()).closedBecause !== "restart_needed") expect.unreachable();
    const waiting = await leave({ name: "later" });
    await pause(700);
    expect(waiting.read()).toBe(undefined);
    // It has no queue, and maintenance still waits for an answer to its own hold.
    const since = new Date().toISOString();
    const command = holdAdditions(at, since);
    const held = JSON.stringify({ open: false, because: "maintenance", busy: false, holdSince: since });
    await until(() => JSON.stringify(readiness().additions) === held, resumed.text);
    command.close();
    await until(() => readiness().additions.open === false && !("holdSince" in readiness().additions), resumed.text);
    expect(readiness().additions).toStrictEqual({ open: false, because: "restart_needed" });
    await resumed.stop();
    expect(lines("setups")).toStrictEqual([projectId]);
  });

  // Why: a crash can come between any two steps. The queue must finish what it began, under the ID it chose first.
  for (const effects of [["find", "checkSet", "setup", "inventory", "place"], ["worker"], ["runner"]])
    it(`one project is left after a launcher was killed at ${effects.join(", then ")}`, async () => {
      const { put, lines, readiness, clean, launch, ask, files, stored, remove } = await factory();
      // A program takes the launcher away only while the queue is open, so never during the start.
      put(`crash-${effects[0]}`, "");
      let up = await launch();
      const request = await ask();
      let chosen: string | undefined;
      for (const [at, effect] of effects.entries()) {
        await until(up.ended, up.text);
        expect(() => remove(`crash-${effect}`), up.text()).toThrow(/ENOENT/);
        chosen ??= request.read()?.projectId;
        if (!chosen) expect.unreachable(up.text());
        if (request.read()?.projectId !== chosen) expect.unreachable();
        await clean();
        put("started", "");
        if (effects[at + 1]) put(`crash-${effects[at + 1]}`, "");
        up = await launch();
      }
      const { projectId } = await request.to("ready", up.text);
      if (projectId !== chosen) expect.unreachable();
      expect(files()).toStrictEqual(["docs.yaml"]);
      expect(stored()).toStrictEqual([PROJECT, projectId]);
      expect(readiness().served).toStrictEqual([PROJECT, projectId]);
      expect(readiness().ready).toStrictEqual([PROJECT, projectId]);
      if (lines("started").filter((line) => line.startsWith(`worker ${projectId}`)).length !== 1) expect.unreachable();
      await up.stop();
    });

  // Why: a refusal is an answer, not a half-made project that the next start would trip over.
  it("a refused request leaves no project, and the next one is taken", async () => {
    const { at, put, draft, lines, readiness, launch, ask, files, stored, remove, projectFile } = await factory();
    projectFile(1, (text) => text.replace("passthrough: false", "passthrough: true"));
    const up = await launch();
    const record = () => readFileSync(join(at.home, "installation.json"), "utf8");
    const before = record();
    const refused = async (code: string, more: object = {}, name?: string) => {
      const { problem } = await (await ask(name)).to("refused", up.text);
      expect(problem).toStrictEqual({ step: "checking", code, ...more });
    };
    expect((await (await ask("docs", "Docs", ["unavailable"])).to("refused", up.text)).problem).toEqual({
      step: "checking",
      code: "provider_unavailable",
    });
    expect(lines("finds")).toEqual([]);
    put("not-found", "");
    await refused("team_not_found", { matches: [{ key: "DOC", name: "Docs" }] });
    remove("not-found");
    await refused("name_in_use", { subject: "factory" }, "factory");
    draft((text) => text.replace("team2", "team1"));
    await refused("team_in_use", { subject: "factory", subjectId: PROJECT });
    draft((text) => text.replace("passthrough: false", "passthrough: true"));
    await refused("passthrough_on");
    draft((text) => text.replace("approvalCode: false", "approvalCode: true"));
    await refused("project_files_invalid");
    draft();
    put("head", "b".repeat(40));
    const found = lines("finds");
    await refused("factory_outdated");
    expect(lines("finds"), "another build looked the project up with the owner's login").toStrictEqual(found);
    put("head", "a".repeat(40));
    expect(lines("setups"), "a refused request reached setup").toStrictEqual([]);
    expect(stored()).toStrictEqual([PROJECT]);

    put("fail-setup", "");
    const failed = await (await ask()).to("refused", up.text);
    expect(failed.problem).toStrictEqual({ step: "repository_copy", code: "setup_failed" });
    expect(files()).toStrictEqual([]);
    expect(record()).toBe(before);
    expect(readiness().served).toStrictEqual([PROJECT]);
    if (lines("started").length !== 2) expect.unreachable();

    remove("fail-setup");
    const { projectId } = await (await ask()).to("ready", up.text);
    // What failed was never active and has no work. It stays behind and stands in nobody's way.
    expect(stored()).toStrictEqual([PROJECT, failed.projectId, projectId]);
    await up.stop();
  });

  // Why: a backup looks at a set of projects and must not get another one meanwhile.
  it("a held queue says so and takes nothing until the hold is gone", async () => {
    const { at, readiness, launch, client, ask, leave } = await factory();
    const up = await launch();
    const since = new Date().toISOString();
    const command = holdAdditions(at, since);
    const held = JSON.stringify({ open: false, because: "maintenance", busy: false, holdSince: since });
    await until(() => JSON.stringify(readiness().additions) === held, up.text);
    await expect(ask()).rejects.toThrow(
      expect.toSatisfy((e) => e instanceof ApiError && e.problem.code === "POLICY_STORE_UNAVAILABLE"),
    );
    const request = await leave();
    await pause(700);
    expect(request.read()).toBe(undefined);
    if ((await client.listInstanceProjects()).closedBecause !== "maintenance") expect.unreachable();
    command.close();
    await request.to("ready", up.text);
    await up.stop();
  });

  // Why: setup can take a quarter of an hour. A stop may neither wait for it nor leave its program behind.
  it("a stop ends a running setup and leaves its request to the next start", async () => {
    const { put, lines, readiness, launch, ask, files, remove } = await factory();
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setup-pid").length === 1, up.text);
    expect(readiness().additions).toStrictEqual({ open: true });
    await up.stop();
    expect(up.text()).toMatch(/\nThe factory is stopped\./);
    expect(() => assertRunning(Number(lines("setup-pid")[0]))).toThrow(expect.objectContaining({ code: "ESRCH" }));
    expect([readiness().ready, files()]).toStrictEqual([[], []]);
    if (request.read()?.state !== "setting_up") expect.unreachable();
    remove("slow-setup");
    // The stopped setup had not claimed the project yet. The request was accepted, so it is carried out all the same.
    const { projectId } = request.read() ?? {};
    const next = await launch();
    if ((await request.to("ready", next.text)).projectId !== projectId) expect.unreachable();
    if (lines("setups").length !== 2) expect.unreachable();
    await next.stop();
  });

  // Why: the next start and a backup go ahead as soon as the lock is free. Nothing may still be written then.
  // The launcher still does everything else, however long a program takes to answer.
  for (const program of ["git", "docker"])
    it(`a stop closes the factory at once and waits until the new project is recorded, with a slow ${program}`, async () => {
      const { at, root, put, readiness, launch, ask, remove } = await factory();
      put(`slow-${program}`, "");
      const up = await launch();
      await ask();
      await until(() => existsSync(join(root, "recording")), up.text);
      const stopped = up.stop();
      await until(() => !readiness().ready.length, up.text);
      await pause(500);
      expect(up.text()).not.toMatch(/Stopping|The factory is stopped/);
      remove(`slow-${program}`);
      await stopped;
      expect(readFileSync(join(at.home, "installation.json"), "utf8")).toMatch(/projects\/docs\.yaml/);
    });

  // Why: a new project is the least proven one. Its end may cost its own readiness and its grants, nothing else.
  for (const full of [false, true])
    it(`the end of a later runner withdraws its project and its grants${full ? " on a full disk" : ""}, and the factory goes on`, async () => {
      const { at, put, lines, readiness, launch, ask, root, remove } = await factory();
      const up = await launch();
      const { projectId } = await (await ask()).to("ready", up.text);
      if (full) put("disk-full", "");
      put("end-runner", "");
      await until(() => !readiness().ready.includes(projectId), up.text);
      expect([readiness().served, readiness().ready]).toStrictEqual([[PROJECT, projectId], [PROJECT]]);
      const grants = readFileSync(join(root, "runner-proxy"), "utf8");
      if (!grants.endsWith(`/${projectId}.json`)) expect.unreachable();
      if (full) {
        expect(existsSync(grants)).toBe(false);
      } else {
        expect(JSON.parse(readFileSync(grants, "utf8"))).toStrictEqual({ version: 1, runs: [] });
      }
      await pause(300);
      expect(up.ended(), up.text()).toBe(false);
      expect(readdirSync(at.home, { recursive: true }).filter((name) => String(name).endsWith(".new"))).toStrictEqual(
        [],
      );
      running(lines("started").slice(0, 2));
      if (full) remove("disk-full");
      await up.stop();
    });

  // Why: with one project at the start, its end used to be the end of the factory. Now another one can depend on it.
  it("the end of the first project leaves a later one running", async () => {
    const { put, readiness, lines, launch, ask } = await factory();
    const up = await launch();
    const { projectId } = await (await ask()).to("ready", up.text);
    put("end-first", "");
    await until(() => !readiness().ready.includes(PROJECT), up.text);
    await pause(300);
    expect(up.ended(), up.text()).toBe(false);
    expect(readiness().ready).toStrictEqual([projectId]);
    const other = lines("started").slice(2);
    await until(() => readiness().ready.includes(PROJECT), up.text);
    running(other);
    expect(lines("started").length).toBe(6);
    await up.stop();
  });

  // Why: an open ticket keeps the owner from stopping and starting its project, so nobody else could bring it back.
  for (const mode of ["up", "resume"] as const)
    it(`after ${mode}, a runner that ends by itself is started again with its worker`, async () => {
      const { launch, lines, put, putJson, readiness, snapshot } = await factory();
      let up = await launch();
      if (mode === "resume") {
        await up.stop();
        put("mounted", "");
        putJson("inventory", snapshot({}));
        up = await launch("resume");
      }
      const before = lines("started").slice(-2);
      running(before);
      put("end-first-runner", "");
      await until(() => !readiness().ready.length, up.text);
      expect(readiness().served).toStrictEqual([PROJECT]);
      expect(readiness().down?.[PROJECT]?.notice).toMatch(
        /starts them again by itself.*runner.* ended with exit code 4/,
      );
      await until(() => readiness().ready.includes(PROJECT), up.text);
      expect(readiness().down).toBe(undefined);
      for (const program of before) expect(() => running([program])).toThrow(/ESRCH/);
      const after = lines("started").slice(-2);
      running(after);
      expect(after).not.toStrictEqual(before);
      await up.stop();
    });

  // Why: a program that can't run would be started forever, and nobody would hear why its tickets stand still.
  for (const [when, starts] of [
    ["from the start of the factory", 4],
    ["after it ran", 5],
  ] as const)
    it(`a program that always ends at once ${when} is given up, and the project says why`, async () => {
      const { launch, lines, put, readiness, client } = await factory();
      if (starts === 4) put("broken-worker", "");
      const up = await launch();
      expect(up.ended(), up.text()).toBe(false);
      put("broken-worker", "");
      put("end-first", "");
      await until(() => up.text().includes("stopped trying"), up.text);
      const started = lines("started").length;
      expect(started).toBe(starts);
      await pause(150_000);
      expect(lines("started").length).toBe(started);
      expect(up.ended(), up.text()).toBe(false);
      expect([readiness().served, readiness().ready]).toStrictEqual([[PROJECT], []]);
      const { projects } = await client.listInstanceProjects();
      expect(projects).toMatchObject([{ projectId: PROJECT, state: "down" }]);
      expect(projects[0]?.downReason).toMatch(/stopped trying.*Temporal did not accept this worker/);
      await up.stop();
    });

  // Why: one failed connection at the start of the factory left the tickets waiting for the next start.
  it("a worker that fails once while the factory starts is started again", async () => {
    const { launch, put, readiness } = await factory();
    put("fail-worker", "");
    const up = await launch();
    expect(readiness().ready).toStrictEqual([]);
    await until(() => readiness().ready.includes(PROJECT), up.text);
    await up.stop();
  });

  // Why: the first start of an added project is a start like every other one.
  it("an added project whose runner fails at first says why and comes up by itself", async () => {
    const { launch, put, readiness, ask, client } = await factory();
    const up = await launch();
    put("fail-added-runner", "");
    const { projectId } = await (await ask()).to("down", up.text);
    const row = async () => (await client.listInstanceProjects()).projects.find((p) => p.projectId === projectId);
    expect((await row())?.downReason).toMatch(/starts them again by itself.*runner.*exit code 1: No connection/);
    await until(() => readiness().ready.includes(projectId), up.text);
    expect((await row())?.state).toBe("ready");
    expect(up.text()).not.toContain("The next start of the factory tries again");
    await up.stop();
  });

  // Why: the API waits 20 seconds for a stop. A worker can take 180 seconds to get ready.
  it("a slow new start of one project delays no command for another, and its own stop ends it", async () => {
    const { launch, lines, put, readiness, ask, control } = await factory();
    const up = await launch();
    const { projectId } = await (await ask()).to("ready", up.text);
    put("slow-worker", "");
    put("end-first", "");
    await until(() => lines("started").length === 5, up.text);
    const before = Date.now();
    await control(projectId, "suspend", up.text);
    expect(Date.now() - before).toBeLessThan(5_000);
    expect(readiness().ready).toStrictEqual([]);
    expect(readiness().down?.[PROJECT]?.notice).toMatch(/starts them again/);
    await control(PROJECT, "suspend", up.text);
    await pause(150_000);
    expect(lines("started").length, up.text()).toBe(5);
    expect(readiness().down).toBe(undefined);
    await up.stop();
  });

  // Why: the owner's stop counts, also when it comes while the programs wait for their next start.
  it("a project that is stopped before its programs start again stays stopped", async () => {
    const { launch, lines, put, readiness, control } = await factory();
    const up = await launch();
    put("end-first", "");
    await until(() => !readiness().ready.length, up.text);
    await control(PROJECT, "suspend", up.text);
    await pause(10_000);
    expect(lines("started").length, up.text()).toBe(2);
    expect(readiness().down).toBe(undefined);
    await control(PROJECT, "resume", up.text);
    expect(readiness().ready).toStrictEqual([PROJECT]);
    await up.stop();
  });

  // Why: a worker of another build must not take up the tickets of this one.
  it("a changed checkout starts no program again until it is back", async () => {
    const { launch, lines, put, readiness } = await factory();
    const up = await launch();
    put("head", "b".repeat(40));
    put("end-first", "");
    await until(() => !!readiness().down?.[PROJECT]?.notice.includes("code or settings changed"), up.text);
    expect(lines("started").length).toBe(2);
    put("head", "a".repeat(40));
    await until(() => readiness().ready.includes(PROJECT), up.text);
    expect(lines("started").length).toBe(4);
    await up.stop();
  });

  // Why: one request at a time. One that never ends would keep every later one waiting.
  it("a projects folder that turns into a file ends the request, and the next one gets its turn", async () => {
    const { at, put, lines, launch, ask, remove } = await factory();
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    const folder = join(at.home, "projects");
    writeFileSync(folder, "", { mode: 0o600 });
    remove("slow-setup");
    if ((await request.to("refused", up.text)).problem?.code !== "project_files_invalid") expect.unreachable();
    const next = await ask("other");
    if ((await next.to("refused", up.text)).problem?.code !== "project_files_invalid") expect.unreachable();
    expect(readFileSync(folder, "utf8")).toBe("");
    await up.stop();
  });

  // Why: the owner's own files come first. An addition never replaces one, whenever it appeared.
  for (const mode of [0o600, 0])
    it(`a file with mode ${mode.toString(8)} that appears during setup is kept, and the project keeps its repository`, async () => {
      const { at, put, lines, readiness, launch, ask, stored, remove } = await factory();
      put("slow-setup", "");
      const up = await launch();
      const request = await ask();
      await until(() => lines("setups").length === 1, up.text);
      const own = join(at.home, "projects/docs.yaml");
      mkdirSync(join(at.home, "projects"), { mode: 0o700 });
      writeFileSync(own, "mine", { mode });
      remove("slow-setup");
      const { projectId, problem } = await request.to("down", up.text);
      if (problem?.code !== "name_in_use") expect.unreachable();
      chmodSync(own, 0o600);
      expect(readFileSync(own, "utf8")).toBe("mine");
      expect(readiness().served).toStrictEqual([PROJECT]);
      // It is active all the same. A second project would work on the same repository and team, however one asks.
      rmSync(own);
      const again = await (await ask("again", "DOC")).to("refused", up.text);
      const inTheWay = { subject: "docs", subjectId: projectId };
      expect(again.problem).toStrictEqual({ step: "checking", code: "repository_in_use", ...inTheWay });
      expect(stored()).toStrictEqual([PROJECT, projectId]);
      await up.stop();
    });

  // Why: the API refuses a list of projects that don't fit together, so a wrong one would take the first one along.
  it("a project that no longer fits after a crash stays out, and the first one is served", async () => {
    const { at, put, draft, projectFile, readiness, clean, launch, ask, files, stored } = await factory();
    const on = (text: string) => text.replace("passthrough: false", "passthrough: true");
    draft(on);
    put("crash-inventory", "");
    const up = await launch();
    const request = await ask();
    await until(up.ended, up.text);
    await clean();
    projectFile(1, on);
    const changed = await launch();
    const { projectId, problem } = await request.to("refused", changed.text);
    expect(problem).toStrictEqual({ step: "checking", code: "passthrough_on" });
    expect([files(), readiness().served, readiness().ready]).toStrictEqual([[], [PROJECT], [PROJECT]]);
    await changed.stop();
    projectFile(1);
    // It belongs to the owner now. Its draft is the file that serves it.
    const folder = join(at.home, "project-requests");
    const [left] = readdirSync(folder).filter((name) => name.endsWith(".draft.yaml"));
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    renameSync(join(folder, left ?? ""), join(at.home, "projects/docs.yaml"));
    const next = await launch();
    expect(readiness().ready, next.text()).toStrictEqual([PROJECT, projectId]);
    expect(stored()).toStrictEqual([PROJECT, projectId]);
    await next.stop();
  });

  // Why: what runs was started with the old file. The new project would be checked against settings that don't run.
  it("a running project's file that changes during setup keeps the new project out", async () => {
    const { put, lines, projectFile, readiness, launch, ask, files, remove } = await factory();
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    projectFile(1, (text) => `${text}# edited\n`);
    remove("slow-setup");
    if ((await request.to("refused", up.text)).problem?.code !== "project_files_invalid") expect.unreachable();
    expect([files(), readiness().served, readiness().ready]).toStrictEqual([[], [PROJECT], [PROJECT]]);
    await up.stop();
  });

  // Why: two projects would push to one repository or take the tickets of one team, also when one has no file now.
  it("what any project ever worked on is refused, and what never came to life is not in the way", async () => {
    const { putJson, rows, claims, launch, ask, stored } = await factory();
    const up = await launch();
    const first = rows();
    const other = id(5);
    const team = { repositories: ["github.com/octo/elsewhere"], teams: claims(2).teams };
    for (const [row, code] of [
      [{ lifecycle: "active", claims: claims(2) }, "repository_in_use"],
      [{ lifecycle: "archived", claims: team }, "team_in_use"],
      [{ lifecycle: "provisioning_failed", step: "settings", claims: claims(2) }, "repository_in_use"],
      [{ lifecycle: "active" }, "setup_failed"],
    ] as const) {
      putJson("rows", [...first, { projectId: other, ...row }]);
      const { problem } = await (await ask()).to("refused", up.text);
      expect([problem?.code, problem?.step]).toStrictEqual([code, "checking"]);
    }
    // Only the owner knows whether somebody still finishes it.
    putJson("rows", [...first, { projectId: other, lifecycle: "provisioning" }]);
    await (await ask()).to("refused", up.text);
    // The answer and the output come by two ways, so the line may follow a moment later.
    const wayOut = `run: node deploy/local/factory.ts project abandon ${other}`;
    await until(() => up.text().includes(wayOut), up.text);
    putJson("rows", [
      ...first,
      { projectId: other, lifecycle: "provisioning_failed", unused: true, claims: claims(2) },
    ]);
    const { projectId } = await (await ask()).to("ready", up.text);
    expect(stored()).toStrictEqual([PROJECT, other, projectId]);
    await up.stop();
  });

  // Why: a project in provisioning holds up every update and recovery, and nobody would ever finish this one.
  it("an interrupted setup that can't be finished is marked as failed", async () => {
    const { at, put, lines, launch, ask, rows, remove } = await factory();
    for (const name of ["slow-setup", "unfinished-setup"]) put(name, "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    writeFileSync(join(at.home, "projects/docs.yaml"), "mine", { mode: 0o600 });
    remove("slow-setup");
    if ((await request.to("refused", up.text)).problem?.code !== "name_in_use") expect.unreachable();
    expect(rows().map(({ lifecycle }) => lifecycle)).toStrictEqual(["active", "provisioning_failed"]);
    await up.stop();
  });

  // Why: a setup that is repeated opens the project. Two would then work on one repository.
  for (const began of [true, false])
    it(`a repository taken while the launcher was away is refused, ${began ? "with" : "without"} a row of its own`, async () => {
      const { put, putJson, lines, rows, claims, clean, launch, ask, remove } = await factory();
      for (const name of ["unfinished-setup", "crash-setup"]) put(name, "");
      const up = await launch();
      const request = await ask();
      await until(up.ended, up.text);
      if (request.read()?.state !== "setting_up") expect.unreachable();
      await clean();
      remove("unfinished-setup");
      const left = rows().filter(({ projectId }) => began || projectId === PROJECT);
      putJson("rows", [...left, { projectId: id(5), lifecycle: "active", claims: claims(2) }]);
      const next = await launch();
      const { problem, projectId } = await request.to("refused", next.text);
      if (problem?.code !== "repository_in_use") expect.unreachable();
      if (lines("setups").length !== 1) expect.unreachable();
      const own = rows().find((row) => row.projectId === projectId);
      expect(own?.lifecycle).toBe(began ? "provisioning_failed" : undefined);
      await next.stop();
    });

  // Why: the name belongs to project.yaml. In provisioning it would hold up every update and backup, and no start could finish it.
  it("an interrupted setup whose name was taken meanwhile is given up", async () => {
    const { at, put, rows, clean, launch, ask, remove } = await factory();
    const own = join(at.home, "project.yaml");
    const named = join(at.home, "projects/first.yaml");
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    renameSync(own, named);
    for (const name of ["unfinished-setup", "crash-setup"]) put(name, "");
    const up = await launch();
    const request = await ask("factory");
    await until(up.ended, up.text);
    await clean();
    remove("unfinished-setup");
    renameSync(named, own);
    const next = await launch();
    const { problem, projectId } = await request.to("refused", next.text);
    if (problem?.code !== "name_in_use") expect.unreachable();
    if (rows().find((row) => row.projectId === projectId)?.lifecycle !== "provisioning_failed") expect.unreachable();
    await next.stop();
  });

  // Why: "ready" tells the owner that tickets can start, and the API takes none before the checks are confirmed.
  for (const checks of ["no-checks", "silent-checks"])
    it(`a project with ${checks} is down, and its programs are gone`, async () => {
      const { put, lines, readiness, launch, ask, stored } = await factory();
      const up = await launch();
      put(checks, "");
      await (await ask()).to("down", up.text);
      expect([readiness().served, readiness().ready]).toStrictEqual([stored(), [PROJECT]]);
      const [first, second, ...later] = lines("started");
      running([first ?? "", second ?? ""]);
      if (later.length !== 2) expect.unreachable();
      for (const line of later) expect(() => running([line])).toThrow(expect.objectContaining({ code: "ESRCH" }));
      await up.stop();
    });

  // Why: the next start publishes readiness before its runners have checks. The request still says ready only after them.
  it("a project whose checks stay silent after a crash is down, and its programs are gone", async () => {
    const { put, lines, readiness, clean, launch, ask } = await factory();
    put("crash-worker", "");
    const up = await launch();
    const request = await ask();
    await until(up.ended, up.text);
    if (request.read()?.state !== "starting") expect.unreachable();
    await clean();
    put("started", "");
    put("silent-checks", "");
    const next = await launch();
    const { projectId } = await request.to("down", next.text);
    expect(readiness().ready).toStrictEqual([PROJECT]);
    const its = lines("started").filter((line) => line.includes(projectId));
    if (its.length !== 2) expect.unreachable();
    for (const line of its) expect(() => running([line])).toThrow(expect.objectContaining({ code: "ESRCH" }));
    await next.stop();
  });

  // Why: the programs come from the checkout. Those of another build may not join the ones that run.
  for (const during of ["setup", "record"])
    it(`a checkout that changes during ${during} starts no program of the new project`, async () => {
      const { root, put, lines, readiness, launch, ask, remove } = await factory();
      const slow = during === "record" ? "slow-git" : "slow-setup";
      put(slow, "");
      const up = await launch();
      const request = await ask();
      await until(() => existsSync(join(root, during === "setup" ? "setup-pid" : "recording")), up.text);
      put("head", "b".repeat(40));
      remove(slow);
      if (during === "record") await request.to("down", up.text);
      else await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
      if (lines("started").length !== 2) expect.unreachable();
      await up.stop();
      if (during === "record") return;
      // The project is half made, so the build that began it goes on with it.
      put("head", "a".repeat(40));
      const next = await launch();
      await request.to("ready", next.text);
      await next.stop();
    });
});

describe("a change of a project's settings", () => {
  afterEach(cleanLaunchers);

  async function two() {
    const f = await factory();
    f.projectFile(2);
    const up = await f.launch();
    await until(() => f.readiness().additions.open && f.readiness().ready.length === 2, up.text);
    const file = join(f.at.home, "projects/repo2.yaml");
    const text = () => readFileSync(file, "utf8");
    const gone = ({ versions }: Awaited<ReturnType<typeof f.change>>) =>
      expect(Object.values(versions).filter((path) => existsSync(path))).toStrictEqual([]);
    /** The programs that were started since, by role and project. */
    const since = (before: number) =>
      f
        .lines("started")
        .slice(before)
        .map((line) => line.split(" ").slice(0, 2).join(" "));
    return { ...f, up, file, text, gone, since, before: text() };
  }
  const pair = [`worker ${id(2)}`, `runner ${id(2)}`];

  // Why: this is what the owner asks for. No file to edit, nothing to start again, and no other project notices.
  it("takes effect without a restart, and the other project's programs stay up", async () => {
    const { at, up, change, readiness, lines, rows, putJson, text, gone, since } = await two();
    putJson(
      "rows",
      rows().map((row) => ({ ...row, places: 3 })),
    );
    const asked = await change();
    await asked.to("ready", up.text);
    expect(lines(`places-${id(2)}`)).toStrictEqual(["3"]);
    expect(text()).toMatch(/p-11111111:\n +provider: claude\n.*\n +effort: low/);
    expect(readiness().ready.toSorted()).toStrictEqual([PROJECT, id(2)].toSorted());
    expect(since(4)).toStrictEqual(pair);
    running(lines("started").filter((line) => line.includes(PROJECT)));
    expect(readFileSync(join(at.home, "installation.json"), "utf8")).toMatch(new RegExp(id(2)));
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
    // Asking for what is there already ends nothing.
    await (await change()).to("ready", up.text);
    expect(since(6)).toStrictEqual([]);
    gone(asked);
    await up.stop();
  });

  it("replaces a waiting pool choice and applies it after open tickets end, including after restart", async () => {
    const { at, env, launch, projectFile, change, put, putJson, rows, read, readiness, lines, client } = await factory({
      machinePool: true,
    });
    const target = id(2);
    projectFile(2);
    const up = await launch();
    await until(() => readiness().additions.open && readiness().ready.length === 2, up.text);
    const runnerProfiles = () => parseWorkerProfiles(JSON.stringify(read(`profiles-${target}`))) ?? {};
    const initial = runnerProfiles();
    for (const kind of ["coding", "review"]) {
      expect(
        Object.values(initial)
          .filter((p) => p.modelClass === kind)
          .map((p) => p.provider),
      ).toEqual(["claude", "codex"]);
    }

    const quiet = rows();
    putJson(
      "rows",
      quiet.map((row) => (row.projectId === target ? { ...row, ticket: "DOC-12" } : row)),
    );
    const starting = lines("started");
    if (!validateProjectId(target)) expect.unreachable();
    const folder = join(at.home, "project-requests");
    const first = await change({ modelSelection: [{ provider: "claude", model: "claude-pool", effort: "high" }] });
    await until(() => first.read()?.modelWaiting === true, up.text);
    expect(projectAdmissionOpen(folder, target)).toBe(false);
    expect(readiness().ready).toContain(target);
    expect(lines("started")).toEqual(starting);
    expect(runnerProfiles()).toEqual(initial);
    const listed = (await client.listInstanceProjects()).projects.find(({ projectId }) => projectId === target);
    expect(listed?.modelPoolWaiting).toBe(true);
    expect(listed?.modelChoices?.models.find(({ id }) => id === "claude-pool")?.waitingEffort).toBe("high");

    await pause(20);
    const invalid = await change({ modelSelection: [{ provider: "codex", model: "missing", effort: "high" }] });
    expect((await invalid.to("refused", up.text)).problem?.code).toBe("model_choice_unavailable");
    expect(first.read()?.modelWaiting).toBe(true);

    await pause(20);
    const selection = { provider: "codex", model: "codex-pool", effort: "high" };
    const replacement = await change({ modelSelection: [selection] });
    await until(() => replacement.read()?.modelWaiting === true, up.text);
    expect((await first.to("refused", up.text)).problem?.code).toBe("model_selection_replaced");
    await up.stop();

    const resumed = await launch();
    await until(() => readiness().additions.open && readiness().ready.length === 2, resumed.text);
    expect(replacement.read()?.modelWaiting).toBe(true);
    expect(projectAdmissionOpen(folder, target)).toBe(false);
    expect(runnerProfiles()).toEqual(initial);
    const started = lines("started");
    putJson("rows", quiet);
    put("a-minute-later", "");
    await replacement.to("ready", resumed.text);
    expect(projectAdmissionOpen(folder, target)).toBe(true);
    const project = (await readLocal(at, env)).projects.find((p) => p.projectId === target);
    if (!project) expect.unreachable();
    const profiles = runnerProfiles();
    expect(profiles).toEqual(project.project.storedProfiles);
    const { manifest } = aRelease({ profiles: Object.keys(profiles) });
    const projectId = project.project.projectId;
    const { assignmentId } = aLogicalTurn();
    const itemId = "next-ticket";
    if (!validateItemId(itemId)) expect.unreachable();
    for (const profile of manifest.profiles) profile.provider = selection.provider;
    const workerStatus = {
      projectId,
      hostId: "host",
      profiles: manifest.profiles.map(({ profileId, provider, cli, adapter }) => ({
        variant: "ready" as const,
        profileId,
        provider,
        providerAccountRef: "login",
        pollQuota: false,
        cliVersion: cli.version,
        cliDigest: cli.digest,
        adapterVersion: adapter.version,
        configDigest: adapter.digest,
      })),
    };
    let writer: string | undefined;
    const packs = await fixturePacks();
    for (const roleId of ["lead", "validator", "researcher"]) {
      const role = packs.roles.find((entry) => entry.roleId === roleId);
      if (!role) expect.unreachable();
      const result = await selectProfile(
        {
          projectId,
          itemId,
          assignmentId,
          traversalId: "traversal",
          fence: aFence(),
          runtimeManifestRef: "release",
          selectionRevision: 0,
          role: roleId,
          workerStatus,
        },
        {
          manifest,
          role,
          values: project.project.values,
          pools: async () => [{ provider: selection.provider, providerAccountRef: "login", totalSlots: 2 }],
          earlier: async () => undefined,
          writers: async () => ({ providers: writer ? [writer] : [], delegated: false, twoStages: false }),
          quota: async () => undefined,
          explain: async () => {},
          waits: async () => {},
        },
      );
      if (result.variant !== "selected") expect.unreachable(JSON.stringify(result));
      expect(profiles[result.profileId]).toMatchObject(selection);
      if (roleId === "lead") writer = result.provider;
    }
    expect(
      lines("started")
        .slice(started.length)
        .map((line) => line.split(" ").slice(0, 2).join(" ")),
    ).toEqual(pair);
    await resumed.stop();
  });

  it("reads changed teams after restart and shows a later file edit separately", async () => {
    const { at, launch, projectFile, change, client, chatClient, put, remove } = await factory({
      settingsReadback: true,
    });
    projectFile(2);
    const up = await launch();
    const settings = async () =>
      (await client.listInstanceProjects()).projects.find(({ projectId }) => projectId === id(2))?.settings;
    const missingNotice = "Some team names could not be read. Those teams are shown by ID.";
    const firstRead = await settings();
    expect(firstRead?.allowedTeamIds).toStrictEqual({ current: { value: ["team2"], source: "file" } });
    expect(firstRead?.teams).toStrictEqual({ current: [{ id: "team2" }], notice: missingNotice });
    await pause(20);
    const original = await settings();
    const documentation = { id: "team2", name: "Documentation" };
    expect(original?.teams).toStrictEqual({ current: [documentation] });
    const requested = await change({
      teams: original?.teams?.current ?? [],
      linearTeams: ["Operations"],
      workType: "ticket_with_review",
    });
    await requested.to("ready", up.text);
    const installed = {
      allowedTeamIds: { current: { value: ["team2", "newTeam"], source: "change" } },
      teams: { current: [documentation, { id: "newTeam", name: "Operations" }] },
      workType: { current: { value: "ticket_with_review", source: "change" } },
    };
    expect((await settings())?.teams).toStrictEqual({
      current: [documentation, { id: "newTeam" }],
      notice: missingNotice,
    });
    await pause(20);
    expect(await settings()).toStrictEqual(installed);
    await up.stop();

    const next = await launch();
    put("tracker-down", "");
    expect(await settings()).toStrictEqual(installed);
    remove("tracker-down");
    const file = join(at.home, "projects/repo2.yaml");
    const edited = readFileSync(file, "utf8")
      .replace("newTeam", "laterTeam")
      .replace("workType: ticket_with_review", "workType: ticket_without_validation");
    writeFileSync(file, edited);
    expect((await settings())?.teams).toStrictEqual({
      ...installed.teams,
      next: [documentation, { id: "laterTeam" }],
      notice: missingNotice,
    });
    await pause(20);
    const withEdit = {
      allowedTeamIds: { ...installed.allowedTeamIds, next: ["team2", "laterTeam"] },
      teams: { ...installed.teams, next: [documentation, { id: "laterTeam", name: "Website" }] },
      workType: { ...installed.workType, next: "ticket_without_validation" },
    };
    expect(await settings()).toStrictEqual(withEdit);
    const chat = await (await chatClient()).listInstanceProjects();
    const chatRow = chat.projects.find(({ projectId }) => projectId === id(2));
    expect(chatRow).toBeDefined();
    expect(chatRow?.settings).toBeUndefined();
    await next.stop();
  });

  // Why: a ticket goes on with the settings that it began with, and the owner must know which one is in the way.
  it("is refused before anything is touched", async () => {
    const { up, change, rows, putJson, readiness, lines, text, before, gone, since, control } = await two();
    const setups = lines("setups");
    const refused = async (problem: object, more?: Partial<ProjectSettingsChange>) => {
      const asked = await change(more);
      expect<unknown>((await asked.to("refused", up.text)).problem).toStrictEqual({ step: "checking", ...problem });
      await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
      gone(asked);
    };
    const quiet = rows();
    const withTicket = (ticket: string) => quiet.map((r) => (r.projectId === id(2) ? { ...r, ticket } : r));
    putJson("rows", withTicket("DOC-12"));
    await refused({ code: "ticket_open", ticket: "DOC-12" });
    // Work without a ticket of the tracker has only an ID of its own.
    putJson("rows", withTicket(id(9)));
    await refused({ code: "ticket_open" });
    putJson("rows", quiet);
    await refused({ code: "team_not_found" }, { linearTeams: ["Nobody"] });
    expect(readiness().ready.toSorted()).toStrictEqual([PROJECT, id(2)].toSorted());
    expect([since(4), lines("setups"), text()]).toStrictEqual([[], setups, before]);
    await control(id(2), "suspend", up.text);
    await refused({ code: "project_stopped" });
    await up.stop();
  });

  // Why: a wrong model must cost minutes, not the project.
  it("that fails in setup leaves the earlier settings in force", async () => {
    const { up, change, put, readiness, text, before, gone, since } = await two();
    put("fail-low", "");
    const asked = await change();
    const { problem } = await asked.to("refused", up.text);
    expect(problem).toStrictEqual({ step: "repository_copy", code: "setup_failed" });
    expect(text()).toBe(before);
    expect(readiness().ready.toSorted()).toStrictEqual([PROJECT, id(2)].toSorted());
    expect(since(4)).toStrictEqual(pair);
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
    gone(asked);
    await up.stop();
  });

  // Why: GitHub can be away for hours. That is one project's trouble, and the owner must be told whose.
  it("that can't be taken back yet holds up neither other projects nor a stop", async () => {
    const { at, up, ask, change, put, readiness, remove, launch, text, before, gone } = await two();
    const third = before.replace("octo:repo2", "octo:repo3").replace("team2", "team3");
    put("draft", third);
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    remove("fail-high");
    const added = await (await ask()).to("ready", up.text);
    expect(readiness().ready.toSorted()).toStrictEqual([PROJECT, added.projectId].toSorted());
    if (asked.read()?.restoring !== true) expect.unreachable();
    const problem = additionProblem(at.home);
    expect(problem ?? "").toMatch(/^Project repo2 is going back .*setup_failed, repository_copy/);
    expect(additionProblem(at.home, true)).toBe(undefined);
    await up.stop();
    if (asked.read()?.state !== "setting_up") expect.unreachable();
    const next = await launch();
    await asked.to("refused", next.text);
    expect(text()).toBe(before);
    if (!readiness().ready.includes(id(2))) expect.unreachable();
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), next.text);
    gone(asked);
    await next.stop();
  });

  it("that can't be taken back is tried again a minute later", async () => {
    const { up, change, put, readiness, remove, text, before } = await two();
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    remove("fail-high");
    put("a-minute-later", "");
    await asked.to("refused", up.text);
    expect(text()).toBe(before);
    if (!readiness().ready.includes(id(2))) expect.unreachable();
    await up.stop();
  });

  // Why: nobody tries it again before the next start, so the owner must learn which file counts then.
  it("that can't be taken back by the next start either names the file that counts", async () => {
    const { up, change, put, launch, readiness, file, text, before } = await two();
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    await up.stop();
    const next = await launch();
    await asked.to("refused", next.text);
    if (!next.text().includes(`Its settings are those in ${file} again`)) expect.unreachable(next.text());
    expect(next.text()).toMatch(/The next start of the factory tries again/);
    expect([readiness().ready, text()]).toStrictEqual([[PROJECT], before]);
    await next.stop();
  });

  // Why: the API refuses a list that names a project twice, and then takes no ticket for any project.
  it("that couldn't be published at once is published once", async () => {
    const { up, change, put, remove, readiness, lines } = await two();
    put("slow-setup", "");
    const count = lines("setups").length;
    const asked = await change();
    await until(() => lines("setups").length > count, up.text);
    put("disk-broken", "");
    remove("slow-setup");
    await until(() => up.text().includes("Will try again"), up.text);
    if (asked.read()?.state !== "starting") expect.unreachable();
    remove("disk-broken");
    put("a-minute-later", "");
    await asked.to("ready", up.text);
    expect(readiness().ready).toStrictEqual([PROJECT, id(2)]);
    await up.stop();
  });

  // Why: what the owner writes by hand wins, always.
  it("never overwrites an edit that was made meanwhile", async () => {
    const { up, change, put, remove, file, text, before, lines } = await two();
    put("slow-setup", "");
    const count = lines("setups").length;
    const asked = await change();
    await until(() => lines("setups").length > count, up.text);
    const { earlier, draft } = asked.versions;
    expect(readFileSync(earlier, "utf8")).toBe(before);
    for (const path of [earlier, draft]) if ((statSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    const edited = `${before}\n# mine\n`;
    writeFileSync(file, edited);
    remove("slow-setup");
    const { problem } = await asked.to("refused", up.text);
    expect(problem).toStrictEqual({ step: "checking", code: "project_files_invalid" });
    expect(text()).toBe(edited);
    await up.stop();
  });

  // Why: the same holds when the launcher was killed in between. The start has taken the edited file by then.
  for (const step of ["setup", "worker"])
    it(`gives way to an edit that was made after the launcher was killed in ${step}`, async () => {
      const { up, change, put, clean, launch, readiness, file, text, before } = await two();
      put(`crash-${step}`, "");
      const asked = await change();
      await until(up.ended, up.text);
      await clean();
      const edited = before.replace("effort: high", "effort: high # mine");
      writeFileSync(file, edited);
      const next = await launch();
      const { problem } = await asked.to("refused", next.text);
      expect(problem).toStrictEqual({ step: "checking", code: "project_files_invalid" });
      expect(text()).toBe(edited);
      if (!readiness().ready.includes(id(2))) expect.unreachable(next.text());
      await next.stop();
    });

  // Why: the launcher can be killed at any step. One of the two versions must be in force after the next start.
  for (const [step, wanted] of [
    ["edit", "ready"],
    ["setup", "ready"],
    ["worker", "ready"],
  ] as const)
    it(`goes on after the launcher was killed in ${step}`, async () => {
      const { up, change, put, clean, launch, readiness, text, gone } = await two();
      put(`crash-${step}`, "");
      const asked = await change();
      await until(up.ended, up.text);
      await clean();
      const next = await launch();
      await asked.to(wanted, next.text);
      expect(text()).toMatch(/p-11111111:\n +provider: claude\n.*\n +effort: low/);
      if (!readiness().ready.includes(id(2))) expect.unreachable(next.text());
      await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), next.text);
      gone(asked);
      await next.stop();
    });

  it("reports internet reach from each project's file across states for the owner only", async () => {
    const { at, launch, projectFile, control, client, chatClient } = await factory({ settingsReadback: true });
    projectFile(2, (text) => `${text}\ninternet: open\n`);
    const up = await launch();
    try {
      const chat = await chatClient();
      const ownerReach = async () =>
        Object.fromEntries((await client.listInstanceProjects()).projects.map((p) => [p.name, p.network]));
      const chatReach = async () =>
        Object.fromEntries((await chat.listInstanceProjects()).projects.map((p) => [p.name, p.network]));

      expect(await ownerReach()).toStrictEqual({
        factory: { internet: "listed", allowedHosts: [] },
        repo2: { internet: "open" },
      });
      expect(await chatReach()).toStrictEqual({
        factory: undefined,
        repo2: undefined,
      });

      const file = join(at.home, "projects/repo2.yaml");
      writePrivate(
        file,
        `${readFileSync(file, "utf8").replace("internet: open", "internet: listed")}\nallowedHosts: [docs.example.org]\n`,
      );
      expect(await ownerReach()).toStrictEqual({
        factory: { internet: "listed", allowedHosts: [] },
        repo2: { internet: "listed", allowedHosts: ["docs.example.org"] },
      });
      expect(await chatReach()).toStrictEqual({
        factory: undefined,
        repo2: undefined,
      });

      await control(id(2), "suspend", up.text);
      expect(await ownerReach()).toStrictEqual({
        factory: { internet: "listed", allowedHosts: [] },
        repo2: { internet: "listed", allowedHosts: ["docs.example.org"] },
      });
      await control(id(2), "resume", up.text);
      expect(await ownerReach()).toStrictEqual({
        factory: { internet: "listed", allowedHosts: [] },
        repo2: { internet: "listed", allowedHosts: ["docs.example.org"] },
      });
    } finally {
      await up.stop();
    }
  });
});
