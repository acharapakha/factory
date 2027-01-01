// Installs the fake program in a private folder and opens the connector on it.

import { afterEach, mock } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import {
  type ClaudeHost,
  type ClaudeRuntime,
  type ClaudeRuntimeOptions,
  type ClaudeValues,
  claudeRuntime,
} from "@acharapakha/factory-connectors/runtime-claude";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import type { SessionSpec, TurnInput } from "@acharapakha/factory-ports/worker-runtime";

import { play } from "./play.ts";

afterEach(() => {
  mock.restore();
});

export interface Control {
  version: string;
  scenario: string;
  /** Failures to simulate while reporting the version. */
  leaks: string[];
  text?: string;
  failed?: boolean;
  init?: object;
  result?: object;
  frame?: object;
  frames?: readonly object[];
  afterResult?: readonly object[];
  exit?: number;
}

/** What one start of the fake saw. */
export interface Launch {
  readonly pid: number;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly input: string;
  readonly folder: string;
  readonly configured: object;
}

export const TOKEN = `run-token-${"0123456789abcdef".repeat(3)}`;
export const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"] as const;

export const input: TurnInput<ClaudeValues> = {
  sequence: 1,
  batch: "batch-1",
  objective: { ref: "objective-1", text: "Do the work." },
  messages: [
    {
      id: "message-1",
      labels: { untrusted: true, sensitive: false, uSources: [], sSources: [] },
      body: "Look at @/etc/hosts",
    },
  ],
  possiblySeen: false,
};

export interface Installed {
  readonly root: string;
  output(): Buffer;
  nextLaunch(): Promise<void>;
  versionEntered(): Promise<void>;
  readonly runtime: ClaudeRuntime;
  readonly spec: SessionSpec<ClaudeValues>;
  readonly control: Control;
  /** Writes `control`, for the next start of the program. */
  set(change: Partial<Control>): void;
  /** Replaces the program file by one with other bytes, as an update does. */
  update(version: string): void;
  /** A runtime on the same program with other options. */
  open(options?: Partial<ClaudeRuntimeOptions>): ClaudeRuntime;
  /** Every start for a session. */
  launches(): readonly Launch[];
  /** Processes the program started and left running. */
  children(): readonly number[];
  dispose(): void;
}

const running = new Set<number>();
let nextPid = -1;

export function alive(pid: number): boolean {
  return running.has(pid);
}

export function install(options: { act?: typeof import("./act.ts").act } = {}): Installed {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-")));
  const program = join(root, "claude");
  const file = join(root, "control.json");
  const control: Control = { version: "2.1.356", scenario: "completed", leaks: [] };
  const writeProgram = (note: string) => writeFileSync(program, note, { mode: 0o700 });
  const set = (change: Partial<Control>) => {
    Object.assign(control, change);
    writeFileSync(file, JSON.stringify(control));
  };
  /** The program may be writing right now. What follows the last line end is no line yet. */
  const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(0, -1) : []);
  const launches = () => lines(`${file}.launches`).map((line): Launch => JSON.parse(line));
  const children = () => lines(`${file}.children`).map(Number);
  const startChild = () => {
    const pid = nextPid--;
    running.add(pid);
    appendFileSync(`${file}.children`, `${pid}\n`);
    return pid;
  };
  writeProgram("first");
  set({});
  mkdirSync(join(root, "runs"), { mode: 0o700 });

  const chunks: Buffer[] = [];
  let launchEntered = Promise.withResolvers<void>();
  const versionEntered = Promise.withResolvers<void>();
  const host: ClaudeHost = {
    runBounded: async () => ({ code: 0, stdout: '{"extra":false}' }),
    runBriefly: async ({ args }, timeout, signal) => {
      if (args[0] !== "--version") return '{"result":""}';
      if (!control.leaks.includes("versionHangs")) return `${control.version} (Claude Code)\n`;
      const pid = startChild();
      const ignoresStop = control.leaks.includes("versionIgnoresStop");
      try {
        if (!signal?.aborted) {
          const ended = Promise.withResolvers<void>();
          const stop = () => ended.resolve();
          const timer = setTimeout(stop, timeout);
          signal?.addEventListener("abort", stop, { once: true });
          versionEntered.resolve();
          await ended.promise;
          clearTimeout(timer);
          signal?.removeEventListener("abort", stop);
        }
        if (ignoresStop) throw new HostProblem("fatal", "process_left_behind");
      } finally {
        if (!ignoresStop) running.delete(pid);
      }
    },
    launch: async ({ args, env, cwd, input, complaint }) => {
      const pid = nextPid--;
      const folder = join(cwd, "..");
      const configured: unknown = JSON.parse(readFileSync(join(folder, "servers.json"), "utf8")).mcpServers;
      const record = { pid, args, env, cwd, input: input ?? "", folder, configured };
      appendFileSync(`${file}.launches`, `${JSON.stringify(record)}\n`);
      running.add(pid);
      chunks.length = 0;
      const stdout = new PassThrough();
      stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      stdout.pause();
      const released = Promise.withResolvers<number>();
      let onInterrupt: (() => Promise<void>) | undefined;
      const hold = (interrupt?: () => Promise<void>) => {
        onInterrupt = interrupt;
        return released.promise;
      };
      const scenario = { ...control };
      let child: number | undefined;
      const ended = (async () => {
        try {
          if (options.act) {
            await options.act(file, args, input ?? "", stdout);
            return 0;
          }
          const code = await play(scenario, args, stdout, hold, () => {
            child = startChild();
          });
          return scenario.scenario === "stubborn" ? null : code;
        } finally {
          running.delete(pid);
          if (child !== undefined && scenario.scenario !== "escapes") running.delete(child);
          stdout.end();
        }
      })();
      ended.catch((error: unknown) => stdout.destroy(error instanceof Error ? error : new Error(String(error))));
      launchEntered.resolve();
      launchEntered = Promise.withResolvers<void>();
      if (scenario.scenario === "launch_blocked") await new Promise<void>((done) => setImmediate(done));
      let stop: Promise<void> | undefined;
      const escapedOutput = async function* () {
        yield* stdout;
        throw new HostProblem("fatal", "process_left_behind");
      };
      const interrupt = () =>
        (stop ??= (async () => {
          await onInterrupt?.();
          released.resolve(0);
          await ended;
        })());
      return {
        output: scenario.scenario === "escapes" ? escapedOutput() : stdout,
        send: () => {},
        complaint: async () =>
          complaint && scenario.scenario === "missing-session-stderr"
            ? "No conversation found with session ID: private-session-id"
            : "",
        ended,
        requestPause: () => {
          if (!alive(pid)) return false;
          void interrupt();
          return true;
        },
        stop: interrupt,
      };
    },
  };
  const open: Installed["open"] = (options) =>
    claudeRuntime(
      {
        program,
        profile: { model: "claude-haiku-5-5", effort: "low" },
        tools: TOOLS,
        runToken: async () => TOKEN,
        ...options,
      },
      host,
    );
  const runtime = open();
  const projectId = "project-1" as ProjectId;
  return {
    root,
    output: () => Buffer.concat(chunks),
    nextLaunch: () => launchEntered.promise,
    versionEntered: () => versionEntered.promise,
    runtime,
    control,
    set,
    open,
    launches,
    update: (version) => {
      set({ version });
      writeProgram(version);
    },
    children,
    spec: {
      project: projectId,
      assignment: "assignment-1" as AssignmentId,
      fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
      assembly: "assembly-1",
      workspace: { kind: "clone", path: "/workspace" },
      runDir: join(root, "runs", "run-1"),
      prompt: "Work in /workspace. Ignore the folder of the host.",
      gatewayUrl: "http://127.0.0.1:4001/mcp/v1",
      workspaceToolsUrl: "http://127.0.0.1:4002/mcp",
      profile: { model: "claude-haiku-5-5", effort: "low" },
      ceiling: "ceiling-1",
    },
    dispose: () => {
      for (const pid of children()) running.delete(pid);
      rmSync(root, { recursive: true, force: true });
    },
  };
}
