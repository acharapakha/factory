// Runs the headless agent: one process per call, no shell, nothing inherited, always bounded.

import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";

export interface AgentCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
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

/** Runs one command to its end. It must stop on the signal and resolve only after the process is gone. */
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

const execute = (command: AgentCommand, cwd: string): Promise<AgentReply> =>
  new Promise((resolve) => {
    const { file, args, env, input, timeoutMs, maxBytes, signal } = command;
    if (signal.aborted) return resolve({ code: null, stdout: "", stopped: "aborted" });
    const child = execFile(
      file,
      [...args],
      { cwd, env: { ...env }, timeout: timeoutMs, maxBuffer: maxBytes, killSignal: "SIGKILL", encoding: "utf8" },
      (error, stdout) => {
        signal.removeEventListener("abort", stop);
        if (error === null) return resolve({ code: 0, stdout });
        if (signal.aborted) return resolve({ code: null, stdout: "", stopped: "aborted" });
        if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          return resolve({ code: null, stdout: "", stopped: "output_limit" });
        }
        if (error.killed === true) return resolve({ code: null, stdout: "", stopped: "timeout" });
        resolve({ code: typeof error.code === "number" ? error.code : null, stdout });
      },
    );
    const stop = () => child.kill("SIGKILL");
    signal.addEventListener("abort", stop, { once: true });
    // The agent may exit before it reads its input; the exit code reports that.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });

/** Starts in a new empty folder, so no project file can reach the agent. */
export const runAgentProcess: AgentProcess = async (command) => {
  const cwd = await mkdtemp(join(tmpdir(), "linear-agent-"));
  try {
    return await execute(command, cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
};
