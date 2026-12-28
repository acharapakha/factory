// Installs the fake program in a private folder, with a home of its own, and opens the connector on it.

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
  type CodexRuntime,
  type CodexRuntimeOptions,
  type CodexValues,
  codexRuntime,
} from "@acharapakha/factory-connectors/runtime-codex";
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
  /** Its own list of models. */
  models: unknown;
  text?: string;
  frame?: object;
  account?: object | null;
  list?: readonly object[];
  liveReplies?: readonly ("no-result" | "no-proof" | "proven" | "exposed" | "exposed-with-limit" | "late-exposure")[];
}

/** What one start of the fake saw. */
export interface Launch {
  readonly pid: number;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly checking: boolean;
}

export const TOKEN = `run-token-${"0123456789abcdef".repeat(3)}`;
export const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"] as const;
export const PROFILE = { model: "gpt-6-luna", effort: "low" } as const;

/** One entry of the real list, with only the fields that matter here. */
export const MODEL = {
  slug: PROFILE.model,
  base_instructions: "You are Codex.",
  supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }],
  tool_mode: "code_mode_only",
  shell_type: "unified_exec",
  apply_patch_tool_type: "freeform",
  experimental_supported_tools: ["clock"],
  input_modalities: ["text", "image"],
  default_service_tier: "priority",
};

export const input: TurnInput<CodexValues> = {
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
  readonly home: string;
  readonly runtime: CodexRuntime;
  readonly spec: SessionSpec<CodexValues>;
  readonly control: Control;
  /** Writes `control`, for the next start of the program. */
  set(change: Partial<Control>): void;
  /** Replaces the program file by one with other bytes, as an update does. */
  update(version: string): void;
  request(change?: Partial<SessionProbeRequest>): Promise<SessionProbeRequest>;
  probe(): Promise<SessionProbeResult>;
  /** A runtime on the same program with other options. */
  open(options?: Partial<CodexRuntimeOptions>): CodexRuntime;
  /** Every start for a session, without those of the check and the short questions. */
  launches(): readonly Launch[];
  allLaunches(): readonly Launch[];
  liveTurns(): readonly { readonly cwd: string; readonly mark: string; readonly token: string }[];
  /** What the last start for work was given. */
  given(): { readonly input: string; readonly instructions: string; readonly catalogue: string };
  /** Processes the program started and left running. */
  children(): readonly number[];
  /** Does `work` while no signal ends a process of the program, and then ends them. */
  withoutSignals(work: () => Promise<void>): Promise<void>;
  /** Removes what `versionLocks` left. */
  unlock(): void;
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
  const root = realpathSync(mkdtempSync(join(tmpdir(), "codex-")));
  const program = join(root, "bin", "codex");
  const home = join(root, "home");
  const file = join(root, "control.json");
  const control: Control = {
    version: "0.179.0",
    scenario: "completed",
    leaks: [],
    models: { models: [MODEL] },
  };
  const fake = join(import.meta.dirname, "fake-codex.ts");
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
  for (const folder of ["bin", "checks", "runs", "home"]) mkdirSync(join(root, folder), { mode: 0o700 });
  mkdirSync(join(home, ".codex"));
  writeProgram("first");
  set({});
  // The connector looks into the user's home. A test must never look into the real one.
  const realHome = process.env.HOME;
  process.env.HOME = home;

  const open: Installed["open"] = (options) =>
    codexRuntime({
      program,
      profile: PROFILE,
      tools: TOOLS,
      checkFolder: join(root, "checks"),
      runToken: async () => TOKEN,
      ...options,
    });
  const runtime = open({ onHostTool });
  const request: Installed["request"] = async (change) => ({
    requestId: "request-1",
    projectId: "project-1" as ProjectId,
    profileId: "profile-1",
    probeGeneration: 1,
    trigger: "probe_started",
    ...(await runtime.pins()),
    ...change,
  });
  return {
    root,
    home,
    runtime,
    control,
    spec: {
      project: "project-1" as ProjectId,
      assignment: "assignment-1" as AssignmentId,
      fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
      assembly: "assembly-1",
      workspace: { kind: "clone", path: "/workspace" },
      runDir: join(root, "runs", "run-1"),
      prompt: "Work in /workspace.",
      gatewayUrl: "http://127.0.0.1:4001/mcp/v1",
      workspaceToolsUrl: "http://127.0.0.1:4002/mcp",
      profile: PROFILE,
      ceiling: "ceiling-1",
    },
    set,
    open,
    request,
    allLaunches,
    liveTurns: () => lines(`${file}.live`).map((line) => JSON.parse(line)),
    update: (version) => {
      set({ version });
      writeProgram(version);
    },
    probe: async () => runtime.probe(await request()),
    launches: () => allLaunches().filter((launch) => launch.args[0] === "exec" && !launch.checking),
    given: () => JSON.parse(readFileSync(`${file}.last`, "utf8")),
    children: () => lines(`${file}.children`).map(Number),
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
    unlock: () => {
      const homes = allLaunches().flatMap(({ args, env }) => (args[0] === "--version" && env.HOME ? [env.HOME] : []));
      for (const left of homes.filter((path) => existsSync(join(path, "locked")))) {
        chmodSync(join(left, "locked"), 0o700);
        rmSync(left, { recursive: true });
      }
    },
    dispose: () => {
      if (realHome === undefined) delete process.env.HOME;
      else process.env.HOME = realHome;
      rmSync(root, { recursive: true, force: true });
    },
  };
}
