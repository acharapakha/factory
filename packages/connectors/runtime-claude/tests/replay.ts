import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ClaudeHost, type ClaudeValues, claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
import type { SessionSpec } from "@acharapakha/factory-ports/worker-runtime";
import { type Program, standInFor } from "@acharapakha/factory-testkit-processes";
import { TOOLS } from "./fake.ts";

const cleanups: (() => unknown)[] = [];

export function closeReplays() {
  const errors: unknown[] = [];
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
}

const version = "2.1.356";

export function option(args: readonly string[], name: string) {
  const index = args.indexOf(name);
  const value = args[index + 1];
  if (index === -1 || value === undefined) throw new Error(`Missing option ${name}`);
  return value;
}

export function init(session_id: string, connected = true) {
  return {
    type: "system",
    subtype: "init",
    session_id,
    claude_code_version: version,
    permissionMode: "dontAsk",
    apiKeySource: "none",
    skills: [],
    slash_commands: [],
    tools: TOOLS,
    mcp_servers: [
      { name: "factory", status: connected ? "connected" : "failed" },
      { name: "sandbox", status: connected ? "connected" : "failed" },
    ],
  };
}

export function toolFrames(session_id: string, name: string, content: string) {
  return [
    {
      type: "assistant",
      parent_tool_use_id: null,
      session_id,
      message: { content: [{ type: "tool_use", id: "call_1", name, input: {} }] },
    },
    {
      type: "user",
      parent_tool_use_id: null,
      session_id,
      message: { content: [{ type: "tool_result", tool_use_id: "call_1", content }] },
    },
  ];
}

export function result(session_id: string, usage: object) {
  return {
    type: "result",
    subtype: "success",
    is_error: false,
    stop_reason: "end_turn",
    terminal_reason: "completed",
    session_id,
    usage,
  };
}

export const jsonLines = (frames: readonly object[]) => frames.map((frame) => `${JSON.stringify(frame)}\n`).join("");

export function replayClaude(answer: Program, runToken: () => Promise<string>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-replay-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const program = join(root, "claude");
  writeFileSync(program, "fixture", { mode: 0o700 });
  mkdirSync(join(root, "runs"), { mode: 0o700 });
  standInFor({
    [program]: (call) => (call.args[0] === "--version" ? { stdout: `${version} (Claude Code)\n` } : answer(call)),
  });

  // Exercise the runtime's command and turn handling through its host parameter. The process-group
  // watcher belongs to the host platform and needs OS descriptors which the program stand-in lacks.
  const run: ClaudeHost["runBriefly"] = ({ path, args, env, cwd, input }) =>
    Promise.resolve(execFileSync(path, args, { env, cwd, input, encoding: "utf8" }));
  const host: ClaudeHost = {
    runBriefly: run,
    runBounded: async (command) => ({ code: 0, stdout: (await run(command, 0)) ?? "" }),
    launch: async ({ path, args, env, cwd, input }) => {
      const stdout = execFileSync(path, args, { env, cwd, input: input ?? "", encoding: "utf8" });
      return {
        output: (async function* () {
          yield Buffer.from(stdout);
        })(),
        send() {},
        complaint: async () => "",
        ended: Promise.resolve(0),
        stop: async () => {},
      };
    },
  };
  const profile = { model: "claude-haiku-5-5", effort: "low" };
  const spec: SessionSpec<ClaudeValues> = {
    project: "project-1" as ProjectId,
    assignment: "assignment-1" as AssignmentId,
    fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
    assembly: "assembly-1",
    workspace: { kind: "clone", path: "/workspace" },
    runDir: join(root, "runs", "one"),
    prompt: "Do exactly what the objective says. Be brief.",
    gatewayUrl: "http://127.0.0.1:4001/factory",
    workspaceToolsUrl: "http://127.0.0.1:4002/sandbox",
    profile,
    ceiling: "ceiling-1",
  };
  return { runtime: claudeRuntime({ program, profile, tools: TOOLS, runToken }, host), spec };
}
