// Installs the fake program in a private folder and opens the connector on it.

import {
  chmodSync,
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
import { mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  type ClaudeRuntime,
  type ClaudeRuntimeOptions,
  type ClaudeValues,
  claudeRuntime,
} from "@acharapakha/factory-connectors/runtime-claude";
import type {
  AssignmentId,
  AttemptId,
  ProjectId,
  RunId,
  SessionProbeRequest,
  SessionProbeResult,
} from "@acharapakha/factory-contracts";
import type { SessionSpec, TurnInput } from "@acharapakha/factory-ports/worker-runtime";

export interface Control {
  version: string;
  scenario: string;
  /** The switches this copy of the program ignores. */
  leaks: string[];
  text?: string;
  failed?: boolean;
  init?: object;
  result?: object;
  frame?: object;
  frames?: readonly object[];
  afterResult?: readonly object[];
  exit?: number;
  liveOpen?: readonly ("no-proof" | "proven" | "exposed")[];
  liveClosed?: readonly ("no-proof" | "proven" | "exposed")[];
}

/** What one start of the fake saw. */
export interface Launch {
  readonly pid: number;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly input: string;
  readonly checking: boolean;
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
  readonly runtime: ClaudeRuntime;
  readonly spec: SessionSpec<ClaudeValues>;
  readonly control: Control;
  /** Writes `control`, for the next start of the program. */
  set(change: Partial<Control>): void;
  /** Replaces the program file by one with other bytes, as an update does. */
  update(version: string): void;
  request(change?: Partial<SessionProbeRequest>): Promise<SessionProbeRequest>;
  probe(): Promise<SessionProbeResult>;
  /** A runtime on the same program with other options. */
  open(options?: Partial<ClaudeRuntimeOptions>): ClaudeRuntime;
  /** Every start for a session, without those of the check. */
  launches(): readonly Launch[];
  allLaunches(): readonly Launch[];
  /** Does `work` while no signal ends a process of the program, and then ends them. */
  withoutSignals(work: () => Promise<void>): Promise<void>;
  /** Processes the program started and left running. */
  children(): readonly number[];
  dispose(): void;
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function until(holds: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 500; tries += 1) {
    if (holds()) return;
    await delay(10);
  }
  throw new Error(`${what} did not happen in 5 s`);
}

export function install(onHostTool = () => {}): Installed {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-")));
  const program = join(root, "claude");
  const file = join(root, "control.json");
  const control: Control = { version: "2.1.356", scenario: "completed", leaks: [] };
  const fake = join(import.meta.dirname, "fake-claude.ts");
  const writeProgram = (note: string) => {
    // Check before Node can reuse the gate's descriptor. Dash itself reads the script on 10.
    writeFileSync(
      program,
      `#!/bin/sh
# ${note}
[ ! -e /dev/fd/3 ] && [ ! -S /dev/fd/10 ] || exit 1
exec '${process.execPath}' '${fake}' '${file}' "$@"\n`,
    );
    chmodSync(program, 0o700);
  };
  const set = (change: Partial<Control>) => {
    Object.assign(control, change);
    writeFileSync(file, JSON.stringify(control));
  };
  /** The program may be writing right now. What follows the last line end is no line yet. */
  const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(0, -1) : []);
  const allLaunches = () => lines(`${file}.launches`).map((line): Launch => JSON.parse(line));
  writeProgram("first");
  set({});
  mkdirSync(join(root, "checks"), { mode: 0o700 });
  mkdirSync(join(root, "runs"), { mode: 0o700 });

  const open: Installed["open"] = (options) =>
    claudeRuntime({
      program,
      profile: { model: "claude-haiku-5-5", effort: "low" },
      tools: TOOLS,
      checkFolder: join(root, "checks"),
      runToken: async () => TOKEN,
      ...options,
    });
  const runtime = open({ onHostTool });
  const projectId = "project-1" as ProjectId;
  const request: Installed["request"] = async (change) => ({
    requestId: "request-1",
    projectId,
    profileId: "profile-1",
    probeGeneration: 1,
    trigger: "probe_started",
    ...(await runtime.pins()),
    ...change,
  });
  return {
    root,
    runtime,
    control,
    set,
    open,
    request,
    allLaunches,
    update: (version) => {
      set({ version });
      writeProgram(version);
    },
    probe: async () => runtime.probe(await request()),
    launches: () => allLaunches().filter((launch) => !launch.checking),
    withoutSignals: async (work) => {
      const kill = process.kill.bind(process);
      const deaf = mock.method(process, "kill", (pid: number, signal?: NodeJS.Signals | 0) =>
        kill(pid, pid < 0 ? 0 : signal),
      );
      try {
        await work();
      } finally {
        deaf.mock.restore();
        const left = () =>
          [...lines(`${file}.children`).map(Number), ...allLaunches().map(({ pid }) => pid)].filter(alive);
        for (const pid of left()) kill(pid, "SIGKILL");
        await until(() => left().length === 0, "the end of what stayed");
      }
    },
    children: () => lines(`${file}.children`).map(Number),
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
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}
