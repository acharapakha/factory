import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { programs, readStack, writeReadiness } from "../factory.ts";
import { type directory, launch } from "../launch.ts";
import type { Models } from "../models.ts";
import { installation } from "../recovery.ts";
import { type Program, type SupervisorSystem, supervise } from "../supervisor.ts";
import { IMAGE, type recoveryHome } from "./home.ts";

type Site = ReturnType<typeof recoveryHome>;
type States = Awaited<ReturnType<typeof directory>>;

export async function runLaunch(
  { at, config, env }: Site,
  projects: Parameters<typeof launch>[1],
  {
    resume = false,
    before = new Map(),
    installed = before,
    refresh = async () => ({ kept: {} }),
    setupFails = false,
    platform = "linux",
  }: {
    resume?: boolean;
    before?: States;
    installed?: States;
    refresh?: (open: readonly string[]) => Promise<Models>;
    setupFails?: boolean;
    platform?: NodeJS.Platform;
  } = {},
) {
  const calls: Program[] = [];
  const lines: string[] = [];
  const stop = new AbortController();
  const jobs = programs(
    at,
    readStack(config),
    {
      build: "aaaaaaaaaaaa",
      image: IMAGE,
      scanner: "/scanner",
      dockerSocket: "/socket",
      apiEnv: {},
      platform,
    },
    env,
    { stackRuns: true, token: "test", boardToken: "test" },
    projects,
  );
  const binding: ReturnType<typeof installation> = {
    ...installation(
      at,
      config,
      env,
      {
        machine: {
          build: "aaaaaaaaaaaa",
          image: IMAGE,
          scanner: "/scanner",
          dockerSocket: "/socket",
          apiEnv: {},
          platform,
        },
        projects,
        commit: "a".repeat(40),
      },
      jobs.hostId,
      IMAGE,
      writeReadiness,
      async () => true,
    ),
    save: async () => {},
  };
  let reads = 0;
  const boot = launch(
    at.home,
    projects,
    jobs,
    binding,
    resume ? projects : undefined,
    (program) => program,
    writeReadiness,
    (line) => lines.push(line),
    () => {},
    {
      managed: false,
      room: { memory: 14 * 2 ** 30, processors: 8 },
      refresh,
    },
    {
      inventory: async () => (reads++ === 0 ? before : installed),
      directory: async () => installed,
    },
  );
  const system: SupervisorSystem = {
    start(program) {
      calls.push(program);
      const child = Object.assign(new EventEmitter(), {
        pid: calls.length,
        exitCode: null as number | null,
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      child.stdin.on("data", () => {
        if (!program.ready) {
          const code = setupFails && program.name.startsWith("project setup") ? 1 : 0;
          if (code) child.stderr.write(`setup failed: ${program.env?.FACTORY_MODELS}\n`);
          child.exitCode = code;
          child.emit("exit", code);
          child.emit("close");
          return;
        }
        const id = program.env?.FACTORY_PROJECTS;
        const line =
          program.name === "API"
            ? "Listening on loopback"
            : program.name === "board"
              ? "Board ready: loopback"
              : /^(machine )?proxy/.test(program.name)
                ? '{"ready":true,"port":9123}'
                : program.name.startsWith("runner")
                  ? `Runner ready for ${id} on host ${jobs.hostId}\nAPI confirmed program checks for ${id}: ready`
                  : "Worker ready here";
        child.stdout.write(`${line}\n`);
      });
      return child;
    },
    send(child) {
      if (child.exitCode !== null) return;
      Object.assign(child, { exitCode: 0 });
      child.emit("exit", 0);
      child.emit("close");
    },
    timer() {
      return { done: new Promise<"late">(() => {}), clear() {} };
    },
  };
  let ready = false;
  let failure: unknown;
  await supervise(
    {
      programs: boot.programs,
      signal: stop.signal,
      report: (line) => lines.push(line),
      onReady: () => {
        ready = true;
        stop.abort();
      },
    },
    system,
  ).catch((error: unknown) => {
    failure = error;
  });
  return { calls, text: lines.join("\n"), ready, failure, added: boot.added };
}
