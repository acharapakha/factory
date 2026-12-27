// The factory's own programs with a stand-in for GitHub and one for the ticket tracker. scripts/first-ticket.live.ts
// starts them in place of the real entries. Everything else is what the owner runs.
//   node scripts/first-ticket-program.ts setup <project file> | api | worker | up

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { projectCommand, setupMessage } from "../apps/api/src/bindings/projects.ts";
import { serve as serveApi } from "../apps/api/src/bindings/serve.ts";
import { fileTicketSource } from "../apps/api/tests/stand-ins/ticket-source.ts";
import { OtherBuild, serve as serveWork } from "../apps/worker/src/bindings/service.ts";
import { parseWorkerConfig } from "../apps/worker/src/bindings/worker.ts";
import { diskCodeHost } from "../apps/worker/tests/stand-ins/code-host.ts";
import { places, up } from "../deploy/local/factory.ts";

/** The other side of the network: the repository, its pull requests and the tickets. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: The live proof sets this for its child process.
const outside = process.env.FIRST_TICKET_OUTSIDE ?? "";
const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
// One pending reading, since each further one makes the pipeline wait a minute. Its own tests cover that wait.
const host = diskCodeHost({ folder: outside, repo, pendingReads: 1 });

const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  }).trim();
/** A bare copy of one branch, brought up to date by each call. */
function copy(branch: string, path: string): string {
  if (!existsSync(path))
    git("clone", "--quiet", "--bare", "--single-branch", "--branch", branch, host.repository, path);
  git("-C", path, "fetch", "--quiet", host.repository, `+refs/heads/${branch}:refs/heads/${branch}`);
  return git("-C", path, "rev-parse", `refs/heads/${branch}`);
}

/**
 * Kills this process once, right before or right after a call to the code host, as the file `worker-dies` says. A test
 * that kills from outside hits another moment each time, and the moments differ in what is known afterwards.
 */
function dies(moment: string): void {
  const file = join(outside, "worker-dies");
  if (!existsSync(file) || readFileSync(file, "utf8") !== moment) return;
  rmSync(file);
  process.kill(process.pid, "SIGKILL");
}
/** Tells the test when a write was tried and when a look found nothing. A killed process has told it, too. */
const tell = (what: string) => appendFileSync(join(outside, "calls"), `${Date.now()} ${what}\n`);
const mortal: typeof host = {
  ...host,
  async pushBranch(request) {
    tell("push");
    dies("before the push");
    const sent = await host.pushBranch(request);
    dies("after the push");
    return sent;
  },
  async openPr(request) {
    tell("open");
    dies("before the opening");
    return host.openPr(request);
  },
  async probeRef(request) {
    dies("before the proof");
    const found = await host.probeRef(request);
    if (found.ok && found.result.variant === "absent") tell("no push");
    return found;
  },
  async probePr(request) {
    const found = await host.probePr(request);
    if (found.ok && found.result.variant === "absent") tell("no open");
    return found;
  },
};

const tracker = ({ connectorInstanceId }: { connectorInstanceId: string }) =>
  fileTicketSource(join(outside, "tickets.json"), connectorInstanceId);

const [name, ...args] = process.argv.slice(2);
try {
  if (name === "setup") {
    const from = {
      copy: async (_: unknown, branch: string, path: string) => void copy(branch, path),
      mergeRule: async () => undefined,
      tracker,
    };
    console.log(await projectCommand(["setup", ...args], process.env, from));
  } else if (name === "api") await serveApi(process.env, { tracker });
  else if (name === "worker")
    await serveWork(parseWorkerConfig(process.env), console.error, {
      codeHost: () => ({
        ...mortal,
        mirrorRepository: async ({ branch, path }) => {
          const revision = copy(branch, path);
          dies("during the join");
          return { ok: true, value: { revision } };
        },
      }),
    });
  else if (name === "up")
    // The whole start as the owner runs it. Only GitHub and Linear are not real, and the build can be another one.
    await up(places(), process.env, (program) => {
      const entries: Record<string, string[]> = {
        "project setup": ["setup", ...program.command.slice(4)],
        API: ["api"],
        worker: ["worker"],
      };
      // biome-ignore lint/suspicious/noUndeclaredEnvVars: The live proof sets this for its child process.
      const build = process.env.FIRST_TICKET_BUILD;
      const other = build && "FACTORY_WORKFLOW_BUILD" in program.env ? { FACTORY_WORKFLOW_BUILD: build } : {};
      const args = entries[program.name];
      // biome-ignore lint/suspicious/noUndeclaredEnvVars: The live proof sets this for its child process.
      const env = { ...program.env, NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE ?? "" };
      return args === undefined
        ? { ...program, env }
        : {
            ...program,
            command: [process.execPath, import.meta.filename, ...args],
            env: { ...env, ...other, FIRST_TICKET_OUTSIDE: outside },
          };
    });
  else throw new Error("Unknown program");
} catch (error) {
  console.error(name === "setup" ? setupMessage(error) : error);
  process.exit(error instanceof OtherBuild ? 75 : 1);
}
