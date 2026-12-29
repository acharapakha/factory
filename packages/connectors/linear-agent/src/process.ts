// Runs the headless agent: one process group per call, with a fixed environment and limits.

import { homedir, tmpdir, userInfo } from "node:os";
import { HostProblem, runBounded } from "@acharapakha/factory-platform/host-program";
import { unavailable } from "./stream.ts";

export interface AgentCommand {
  /** An in-process runner can invoke the same PreToolUse hook as the executable. */
  readonly preToolUse?: (input: string) => string;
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

export const runAgentProcess: AgentProcess = async ({ file, args, env, cwd, input, timeoutMs, maxBytes, signal }) => {
  try {
    return await runBounded({ path: file, args, env, cwd, input, killOnStop: true }, timeoutMs, maxBytes, signal);
  } catch (error) {
    if (!(error instanceof HostProblem)) throw error;
    if (error.reason === "launch_failed") return { code: null, stdout: "" };
    throw unavailable(error.reason);
  }
};
