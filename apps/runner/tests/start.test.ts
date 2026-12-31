import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ok } from "@acharapakha/factory-contracts/kernel";
import {
  createSessionHost,
  handleOutput,
  type SessionHostOptions,
} from "@acharapakha/factory-features/session/activities/host";
import { parseHostSettings, parseHosts, parseRunnerConfig } from "../src/bindings/runner.ts";
import { openSessionHost } from "../src/bindings/session.ts";
import { ACCOUNT, installCodex, KEY, MAIN, machine, PROJECT, versionReads } from "./machine.ts";
import { closeMachineFiles } from "./machine-programs.ts";
import { connected, fakeAnswers, run } from "./workers.ts";
import "@acharapakha/factory-testkit/leftovers";

const second = "22222222-aaaa-4111-8111-111111111111";

async function start(env: Readonly<Record<string, string>>, beforeConnect?: () => void) {
  const { status, stdout, stderr } = await run(env, {
    workers: async () => {
      beforeConnect?.();
      throw new Error("connect failed");
    },
  });
  expect([status, stdout], stderr).toStrictEqual([1, ""]);
  if (!(!stderr.includes(ACCOUNT) && !stderr.includes(KEY))) expect.unreachable();
  return stderr;
}

/** Start with an API stand-in that receives checks and answers whether work is open. */
async function startBeside(
  open: (id: string) => boolean,
  made: Parameters<typeof machine>[0],
  projects = [PROJECT],
  broken = false,
  separate = false,
) {
  const { env, data } = machine(made);
  if (broken) {
    for (const id of projects) {
      const root = join(data, id, "host");
      mkdirSync(root, { recursive: true, mode: 0o700 });
      writeFileSync(join(root, "active.json"), "{");
    }
  }
  const reports: string[] = [];
  fakeAnswers(projects, open, async ({ projectId, passed }) => {
    reports.push(`${projectId}=${passed.length}`);
    return true;
  });
  if (separate) {
    const host = { profiles: MAIN, allowedHosts: [] };
    env.FACTORY_PROJECT_HOSTS = JSON.stringify(Object.fromEntries(projects.map((id) => [id, host])));
    delete env.FACTORY_PROFILES;
  }
  const { status, stderr } = await run(
    { ...env, FACTORY_PROJECTS: projects.join(",") },
    {
      workers: async () => {
        throw new Error("connect failed");
      },
    },
  );
  return { reports, code: status, last: stderr.trim().split("\n").at(-1) ?? "" };
}

describe("start", () => {
  afterEach(closeMachineFiles);
  // Why: sharing an image between projects would run code selected by another owner.
  it("keeps the project's environment separate on a shared runner", () => {
    const { env } = machine();
    const projectIds = [PROJECT, second];
    const host = { profiles: MAIN, allowedHosts: [] };
    const environment = { devcontainer: ".devcontainer.json" };
    delete env.FACTORY_PROFILES;
    env.FACTORY_PROJECTS = projectIds.join(",");
    env.FACTORY_PROJECT_HOSTS = JSON.stringify({ [PROJECT]: { ...host, environment }, [second]: host });
    const result = parseHosts(env, parseRunnerConfig(env));
    if (!("projects" in result)) expect.unreachable();
    expect([...result.projects.values()].map((settings) => settings.environment)).toEqual([
      { run: "container", ...environment },
      undefined,
    ]);
  });

  it("a machine host requires a successful check and uses the local port without a proxy container", async () => {
    const { env, home } = machine();
    const portFile = join(home, "proxy.port");
    const settingsFile = join(home, "proxy", "settings.json");
    env.FACTORY_PROXY_ID_FILE = join(home, "missing");
    env.FACTORY_PROXY_SETTINGS = settingsFile;
    env.FACTORY_PROXY_PORT_FILE = portFile;
    const {
      projectIds: [id],
      hostId,
    } = parseRunnerConfig(env);
    if (!id) expect.unreachable();
    expect(() => parseHostSettings({ ...env, FACTORY_PROXY_PORT_FILE: "relative" })).toThrow("absolute");
    expect(parseHostSettings({ ...env, FACTORY_HOME: "/factory " }).factoryHome).toBe("/factory ");
    const unnamed = { ...parseHostSettings(env), environment: { run: "machine" as const } };
    const settings = { ...unnamed, factoryHome: join(home, "factory") };
    let options: SessionHostOptions | undefined;
    const said: string[] = [];
    const open = (reason: string | null, given: typeof unnamed = settings) =>
      openSessionHost(given, id, hostId, (line) => said.push(line), undefined, undefined, undefined, {
        checkMachine: async () => reason,
        scanner: async () => ok({ scan: async () => ok([]), extractSecret: async () => ok(undefined) }),
        observer: () => {
          throw new Error("No observer");
        },
        async createHost(given) {
          options = given;
          throw new Error("Host reached");
        },
      });
    await expect(open("Process discovery failed.")).rejects.toThrow("Process discovery failed.");
    await expect(open(null)).rejects.toThrow("proxy port");
    writeFileSync(portFile, "65536");
    await expect(open(null)).rejects.toThrow("proxy port");
    writeFileSync(portFile, "9123\n");
    await expect(open(null, unnamed)).rejects.toThrow("Set FACTORY_HOME");
    await expect(open(null)).rejects.toThrow("Host reached");
    // The owner reads at each start what such a project gives its agents.
    expect(said.join(" ")).toMatch(/without a container.*none of your logins.*can't call a server it starts itself/);
    expect(options?.proxy).toEqual({ port: 9123, settingsFile });
    expect(typeof options?.machine?.open).toBe("function");
    expect(typeof options?.machine?.end).toBe("function");
  });

  it("a trial checks programs and connects without recovering runs or observing agents", async () => {
    const { env, data } = machine();
    const root = join(data, PROJECT, "host");
    const turns = join(root, "turns");
    const pending = join(root, "usage", "pending", "mac-1");
    mkdirSync(turns, { recursive: true, mode: 0o700 });
    mkdirSync(pending, { recursive: true, mode: 0o700 });
    const checkpoint = join(pending, `journal-${"1".repeat(64)}.json`);
    writeFileSync(checkpoint, "{}");
    let inspections = 0;
    const result = await run(
      { ...env, FACTORY_HAND_BACK_TRIAL: "1" },
      {
        session: {
          async createHost(options) {
            const host = await createSessionHost(options);
            return {
              ...host,
              async observeAgents() {
                inspections++;
              },
            };
          },
        },
        async workers(_, config, ready) {
          expect(config.held).toBe(true);
          expect(config.registrations[0]?.role).toBe("host");
          await ready?.();
          process.emit("SIGTERM", "SIGTERM");
        },
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`Runner ready for ${PROJECT} on host mac-1\n`);
    expect(versionReads).toEqual(["claude"]);
    expect(existsSync(turns)).toBe(true);
    expect(existsSync(checkpoint)).toBe(true);
    expect(inspections).toBe(0);
  });

  it("the runner reads the program before it connects", async () => {
    const { env } = machine();
    const output = await start({ ...env, FACTORY_PROJECTS: `${PROJECT},${second}` }, () => {
      expect(versionReads).toEqual(["claude", "claude"]);
    });
    expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
  });

  // Why: the program took some words back, so the file that the owner can read must not bring them up again.
  it("the stored transcript holds only the text that the agent showed", async () => {
    const { env, data } = machine();
    let options: SessionHostOptions | undefined;
    await run(env, {
      session: {
        async createHost(given) {
          options = given;
          throw new Error("Not needed");
        },
      },
    });
    if (!options) expect.unreachable();
    const output = options.output({ runId: "run-1" } as Parameters<SessionHostOptions["output"]>[0]);
    const stored = await handleOutput(
      {
        ...output,
        projectId: PROJECT,
        activeValues: () => ({ provider: [], rotated: [], runToken: Buffer.from("the token of this run") }),
        quarantine: async () => {},
      },
      {
        kind: "transcript",
        events: (async function* () {
          yield { type: "session.started", nativeSessionId: "native", cliVersion: "1" };
          yield { type: "assistant.text", text: "Shown. " };
          yield { type: "assistant.text", text: "Discarded words.", dropped: true };
          yield { type: "assistant.text", text: "Done." };
          yield { type: "turn.completed", stopReason: "end" };
        })(),
      },
    );
    expect(stored).toStrictEqual(ok({ kind: "transcript", byteLength: 12 }));
    const folder = join(data, PROJECT, "host", "outputs");
    expect(readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8"))).toStrictEqual(["Shown. Done."]);
  });

  // A missing program must leave the other program available so the runner attempts to connect.
  for (const missing of ["claude", "codex", "agy"])
    it(`the runner still connects when only ${missing} is missing`, async () => {
      const { env, home } = machine();
      const address = "worker@example.invalid";
      writeFileSync(join(home, "account"), `claude: ${address}\ncodex: ${address}\nagy: ${address}\n`);
      const program = missing === "claude" ? installCodex(home) : join(home, "codex");
      const model = "gpt-6-luna";
      const output = await start({
        ...env,
        ...(missing === "claude" && { FACTORY_CLAUDE_PROGRAM: "", PATH: "/nonexistent" }),
        [missing === "agy" ? "FACTORY_AGY_PROGRAM" : "FACTORY_CODEX_PROGRAM"]: program,
        FACTORY_PROFILES: JSON.stringify({
          ...MAIN,
          second: {
            provider: missing === "agy" ? "agy" : "codex",
            model: missing === "agy" ? "gemini-test" : model,
            effort: "low",
            modelClass: "review",
          },
        }),
      });
      expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
      if (!output.includes(`(${missing}) is unavailable`)) expect.unreachable(output);
      if (!output.includes(`${missing} --version`)) expect.unreachable(output);
    });

  it("the runner still connects when no connector knows one profile's provider", async () => {
    const { env } = machine();
    const second = { provider: "other", model: "test", effort: "low", modelClass: "review" };
    const output = await start({ ...env, FACTORY_PROFILES: JSON.stringify({ ...MAIN, second }) });
    expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
    if (!output.includes("Profile second (other) is unavailable")) expect.unreachable(output);
  });

  // A restarted runner must withdraw the previous pass before checking a possibly different program.
  it("a failed connection or missing version clears all projects before and after the start", async () => {
    const good = await startBeside(() => false, {});
    expect(good.reports).toStrictEqual([`${PROJECT}=0`, `${PROJECT}=0`]);
    const failed = await startBeside(() => true, { version: "none" }, [PROJECT, second]);
    expect(failed.reports.sort()).toStrictEqual([`${PROJECT}=0`, `${PROJECT}=0`, `${second}=0`, `${second}=0`]);
  });

  // Why: Claude updates itself. If the runner then took the API down, nobody could see or cancel the
  // open ticket. Exit code 75 tells the start to go on without the runner. Without open work nothing is lost by stopping.
  it("with open work a runner without a usable program sits out and says why", async () => {
    const made = { version: "none" };
    const { code, last } = await startBeside(() => true, made);
    expect(code, last).toBe(75);
    expect(last).toMatch(/^Runner stopped: .*No configured profile.*No agent runs.*open ticket/);
    if (!last.includes("claude --version")) expect.unreachable(last);
    // The last line is what the owner sees of a start that ended, so there it must say what to do, too.
    const closed = await startBeside(() => false, made);
    expect(closed.code, closed.last).toBe(1);
    if (!(closed.last.includes("claude --version") && !closed.last.includes("open ticket")))
      expect.unreachable(closed.last);
  });

  // Why: the login is shared. A ticket in either project must keep the board available.
  it("an unavailable program counts every project, including one that cannot answer", async () => {
    const made = { version: "none" };
    for (const projects of [
      [PROJECT, second],
      [second, PROJECT],
    ]) {
      const asked = new Set<string>();
      const result = await startBeside(
        (id) => {
          asked.add(id);
          return id === second;
        },
        made,
        projects,
      );
      expect(result.code, result.last).toBe(75);
      expect(asked).toStrictEqual(new Set(projects));
      expect(result.last).toMatch(/cancel the open ticket/);
    }
    const unknown = await startBeside(
      (id) => {
        if (id === second) throw new Error("busy");
        return false;
      },
      made,
      [PROJECT, second],
    );
    expect(unknown.code, unknown.last).toBe(75);
    expect(unknown.last).toMatch(/could not be found out/);
    if ((await startBeside(() => false, made, [PROJECT, second])).code !== 1) expect.unreachable();
  });

  // Why: an empty runner cannot take work, but the owner may still need to cancel a ticket.
  it("when no host recovers the runner stops and leaves the board up for open work", async () => {
    for (const open of [true, false]) {
      const result = await startBeside((id) => open && id === second, {}, [PROJECT, second], true);
      expect(result.code, result.last).toBe(open ? 75 : 1);
      expect(result.last).toMatch(/stop the factory and start it again/i);
    }
  });

  // Why: one lost answer must not take the API away from an open ticket, and no answer is not the same as "none is open".
  it("without an answer the runner asks again, and then doesn't claim that nothing is open", async () => {
    let asked = 0;
    const once = await startBeside(
      () => {
        if (++asked === 1) throw new Error("busy");
        return true;
      },
      { version: "none" },
    );
    expect(once.code, once.last).toBe(75);
    expect(once.last).toMatch(/cancel the open ticket/);
    const never = await startBeside(
      () => {
        throw new Error("busy");
      },
      { version: "none" },
    );
    expect(never.code, never.last).toBe(75);
    expect(never.last).toMatch(/No configured profile.*could not be found out whether a ticket is open/);
  });

  // Why: without the address or the key the host could not find them in an output, or could not ask for the live run.
  it("a missing or readable key stops the start and names its place", async () => {
    const { env, home } = machine();
    const path = join(home, "key");
    writeFileSync(path, "short");
    expect(await start(env)).toMatch(/at least 8 bytes/);
    chmodSync(path, 0o644);
    if (!(await start(env)).includes(`chmod 600 '${path}'`)) expect.unreachable();
    rmSync(path);
    if (!(await start(env)).includes(`(${path})`)) expect.unreachable();
  });

  // Why: each forgotten setting must be named at the start, not in the middle of the first run.
  it("every setting of the host is required, and a repeated project is refused", async () => {
    const { env } = machine();
    for (const name of Object.keys(env).filter(
      (key) => key.startsWith("FACTORY_") && key !== "FACTORY_CLAUDE_PROGRAM",
    )) {
      const { [name]: _, ...others } = env;
      const missing = name === "FACTORY_TEST_STAND_INS" ? "FACTORY_CLAUDE_PROGRAM" : name;
      if (!(await start({ ...others, PATH: "/usr/bin:/bin" })).includes(missing)) expect.unreachable(name);
    }
    expect(await start({ ...env, FACTORY_TEST_STAND_INS: "1" })).toMatch(/Unset FACTORY_CLAUDE_PROGRAM/);
    expect(await start({ ...env, FACTORY_ALLOWED_HOSTS: "example.invalid" })).toMatch(/FACTORY_PROXY_ID_FILE/);
    // A run of an earlier start may still be connected to the proxy, so the proxy counts without any host now, too.
    const proxy = { FACTORY_PROXY_ID_FILE: "/nonexistent/proxy.id", FACTORY_PROXY_SETTINGS: "/nonexistent/settings" };
    expect(await start({ ...env, ...proxy })).toMatch(/proxy's container is not known/);
    expect(await start({ ...env, FACTORY_SANDBOX_IMAGE: "sandbox-base:local" })).toMatch(/by digest/);
    expect(await start({ ...env, FACTORY_PROJECTS: `${PROJECT}, ${PROJECT}` })).toMatch(/more than once/);
  });

  // Why: a malformed profile must stop startup without showing its contents or falling back to the primary model.
  it("the runner refuses malformed extra profiles and requires the configured program", async () => {
    const { env } = machine();
    const profile = { provider: "codex", model: "test", effort: "low", modelClass: "review" };
    for (const value of [
      "canary",
      "null",
      "[]",
      '{"second":null}',
      "{}",
      JSON.stringify({ second: { ...profile, provider: "Not an ID" } }),
      JSON.stringify({ second: { ...profile, model: "a b" } }),
      JSON.stringify({ second: { ...profile, token: "canary" } }),
    ]) {
      expect(await start({ ...env, FACTORY_PROFILES: value })).toBe("Runner stopped: Invalid FACTORY_PROFILES\n");
    }
    for (const [provider, name] of [
      ["codex", "FACTORY_CODEX_PROGRAM"],
      ["agy", "FACTORY_AGY_PROGRAM"],
    ] as const) {
      // Without a Claude profile the runner needs no Claude.
      const { FACTORY_CLAUDE_PROGRAM: _, FACTORY_TEST_STAND_INS: __, ...without } = env;
      const alone = { ...without, PATH: "", FACTORY_PROFILES: JSON.stringify({ first: { ...profile, provider } }) };
      expect(await start(alone)).toMatch(new RegExp(`Set ${name}`));
      const both = { ...env, FACTORY_PROFILES: JSON.stringify({ ...MAIN, second: { ...profile, provider } }) };
      expect(await start(both)).toMatch(new RegExp(`Set ${name}`));
      expect(await start({ ...both, [name]: "relative" })).toMatch(/must be an absolute path/);
    }
  });

  it("the runner validates separate project hosts", async () => {
    const { env } = machine();
    const { FACTORY_PROFILES: _, ...common } = env;
    const host = { profiles: MAIN, allowedHosts: [] };
    const hosts = {
      [PROJECT]: { ...host, profiles: { profile: { ...MAIN.profile, model: "bad-model" } } },
      [second]: host,
    };
    const run = (input: object, more = {}) =>
      start({
        ...more,
        ...common,
        FACTORY_PROJECTS: `${PROJECT},${second}`,
        FACTORY_PROJECT_HOSTS: JSON.stringify(input),
      });
    for (const invalid of [
      { [PROJECT]: host },
      { ...hosts, other: host },
      { ...hosts, [second]: { ...host, program: "untrusted" } },
      { ...hosts, [second]: { ...host, allowedHosts: ["a.example,b.example"] } },
    ])
      expect(await run(invalid)).toBe("Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
    expect(await run(hosts, { FACTORY_HELPERS: "on" })).toBe("Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
  });

  it("when every project lacks an available profile the last line explains how to fix it", async () => {
    const { code, last } = await startBeside(() => false, { version: "none" }, [PROJECT, second], false, true);
    expect(code, last).toBe(1);
    expect(last).toMatch(/Runner stopped: .*claude --version/);
  });

  it("each session host gets the installed places and a bad count stops the runner before readiness", async () => {
    const { env } = machine();
    for (const places of ["0", "1.5", ""])
      expect(await start({ ...env, FACTORY_AGENT_PLACES: places })).toMatch(
        /FACTORY_AGENT_PLACES must be a whole number/,
      );
    const shared = await connected({ ...env, FACTORY_AGENT_PLACES: "4" }, "places");
    expect(shared.stdout).toMatch(new RegExp(`Places ${PROJECT} 4\nRunner ready`));
    const { FACTORY_PROFILES: _, ...common } = env;
    const host = { profiles: MAIN, allowedHosts: [] };
    const separate = await connected(
      {
        ...common,
        FACTORY_PROJECTS: `${PROJECT},${second}`,
        FACTORY_PROJECT_HOSTS: JSON.stringify({ [PROJECT]: host, [second]: host }),
        FACTORY_AGENT_PLACES: "3",
      },
      "places",
    );
    expect(separate.stdout).toMatch(new RegExp(`Places ${PROJECT} 3\nPlaces ${second} 3\nRunner ready`));
  });

  it("the first withdrawal can time out before reading programs and workers still connect", async () => {
    const { env } = machine();
    const { stdout } = await connected(env, "initial-withdrawal");
    expect(stdout).toBe(`Runner ready for ${PROJECT} on host mac-1\n`);
  });

  it("a signal during worker startup prevents readiness and pass reports", async () => {
    const { env } = machine();
    for (const signal of ["SIGINT", "SIGTERM"]) {
      const reports: number[] = [];
      fakeAnswers([PROJECT], expect.unreachable, async ({ passed }) => {
        reports.push(passed.length);
        return true;
      });
      const { stdout } = await connected(env, signal);
      expect(stdout, signal).toBe("");
      expect(reports, signal).toStrictEqual([0, 0]);
    }
  });

  it("workers serve before confirmation and each project keeps reporting independently", async () => {
    const { env } = machine();
    env.FACTORY_PROJECTS = `${PROJECT},${second}`;
    fakeAnswers([PROJECT, second], expect.unreachable, async () => true);
    const { stdout, stderr } = await connected(env, "retry");
    expect(stdout).toBe(`Runner ready for ${PROJECT}, ${second} on host mac-1\nWorkers connected\n`);
    if (!stderr.includes(`confirmed program checks for ${PROJECT}`)) expect.unreachable();
    if (!stderr.includes(`Waiting for the API to confirm program checks for ${second}`)) expect.unreachable();
    if (stderr.includes(KEY)) expect.unreachable();
  });

  // A stop has to interrupt the request while the workers are still draining.
  it("a stop aborts an in-flight report and withdraws immediately", async () => {
    const { env } = machine();
    fakeAnswers([PROJECT], expect.unreachable, async () => true);
    const { stdout, stderr } = await connected(env, "stop");
    expect(stdout).toBe(`Runner ready for ${PROJECT} on host mac-1\n`);
    if (stderr !== "") expect.unreachable();
  });

  // Both workers answer the same activity names. Only the registered host may answer for each project.
  it("each project has its own host activities", async () => {
    const { env } = machine();
    env.FACTORY_PROJECTS = `${PROJECT},${second}`;
    const { stdout } = await connected(env, "poll");
    expect(stdout).toBe(`Runner ready for ${PROJECT}, ${second} on host mac-1\n`);
  });

  it("only the host that could not recover is left out of the runner", async () => {
    const { env, data } = machine();
    const root = join(data, PROJECT, "host");
    mkdirSync(root, { recursive: true, mode: 0o700 });
    writeFileSync(join(root, "active.json"), "{");
    env.FACTORY_PROJECTS = `${PROJECT},${second}`;
    const { stdout, stderr } = await connected(env, "skipped");
    expect(stdout).toBe(`Runner ready for ${second} on host mac-1\n`);
    expect(stderr.split("\n").find((line) => line.includes(`skipped project ${PROJECT}`)) ?? "").toMatch(
      /stop the factory and start it again/i,
    );
  });

  // Why: another project's API can accept the same attempt numbers. Its acknowledgement would erase our checkpoint.
  it("old usage stays pending when only the other project answers for the same run", async () => {
    const { env, data } = machine();
    const folder = join(data, PROJECT, "host", "usage", "pending", "mac-1");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = join(folder, `journal-${"1".repeat(64)}.json`);
    const attempt = { runId: "shared", generation: 1, turn: 1 };
    writeFileSync(file, JSON.stringify({ ...attempt, newInputTokens: 1, cachedInputTokens: 2, outputTokens: 3 }));
    let credited = false;
    fakeAnswers([second], expect.unreachable, undefined, {
      used: async ({ runId, generation, turn, outputTokens }) => {
        expect<unknown>({ runId, generation, turn }).toStrictEqual(attempt);
        credited = true;
        if (outputTokens !== 3) expect.unreachable();
        return true;
      },
    });
    const { stderr } = await connected(env, "serve");
    expect(stderr).toMatch(/usage_store_failed/);
    if (credited !== false) expect.unreachable();
    if (!existsSync(file)) expect.unreachable();
  });
});
