// Runs the headless agent: one process group per call, no shell, nothing inherited, always bounded.

import { spawn } from "node:child_process";
import { homedir, tmpdir, userInfo } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";

export interface AgentCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** A new empty folder, so no project file can reach the agent. */
  readonly cwd: string;
  readonly input: string;
  readonly timeoutMs: number;
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

export interface AgentReply {
  readonly code: number | null;
  readonly stdout: string;
  /** Set when this side ended the process. */
  readonly stopped?: "timeout" | "output_limit" | "aborted";
}

/** Runs one command to its end. It must stop on the signal and resolve only after every process of it is gone. */
export type AgentProcess = (command: AgentCommand) => Promise<AgentReply>;

/** The agent finds its own login through the home folder and user name. Nothing else is passed on. */
export const agentEnv = (): Readonly<Record<string, string>> => ({
  HOME: homedir(),
  USER: userInfo().username,
  PATH: "/usr/bin:/bin",
  TMPDIR: tmpdir(),
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  ENABLE_TOOL_SEARCH: "true",
});

/** Kills what is left of a process group. Returns false when nothing was left. */
function killGroup(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    return process.kill(-pid, "SIGKILL");
  } catch {
    return false;
  }
}

export const runAgentProcess: AgentProcess = async (command) => {
  const { file, args, env, cwd, input, timeoutMs, maxBytes, signal } = command;
  if (signal.aborted) return { code: null, stdout: "", stopped: "aborted" };
  const child = spawn(file, [...args], { cwd, env: { ...env }, detached: true, stdio: ["pipe", "pipe", "ignore"] });
  let stopped: AgentReply["stopped"];
  const stop = (why: NonNullable<AgentReply["stopped"]>) => {
    stopped ??= why;
    killGroup(child.pid);
  };
  const abort = () => stop("aborted");
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => stop("timeout"), timeoutMs);
  const chunks: Buffer[] = [];
  let bytes = 0;
  child.stdout.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > maxBytes) stop("output_limit");
    else chunks.push(chunk);
  });
  // The agent may exit before it reads its input; the exit code reports that.
  child.stdin.on("error", () => {});
  child.stdin.end(input);

  const code = await new Promise<number | null>((resolve) => {
    child.once("error", () => resolve(null));
    // A process left behind could hold the output open, so it ends with its leader.
    child.once("exit", () => killGroup(child.pid));
    child.once("close", resolve);
  });
  clearTimeout(timer);
  signal.removeEventListener("abort", abort);
  while (killGroup(child.pid)) await sleep(5);
  return stopped === undefined
    ? { code, stdout: Buffer.concat(chunks).toString("utf8") }
    : { code: null, stdout: "", stopped };
};
