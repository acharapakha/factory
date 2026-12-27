// A private machine for the runner: folders, key, account address, scanner and a stand-in for the Claude program.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { WORKSPACE_TOOL_NAMES } from "@acharapakha/factory-features/session/activities/host";
import { type HostQuestions, serveHostQuestions } from "@acharapakha/factory-features/session/api";

export const PROJECT = "11111111-aaaa-4111-8111-111111111111";
export const ACCOUNT = "owner@example.invalid";
export const KEY = "k".repeat(43);
const packages = fileURLToPath(new URL("../../../packages/", import.meta.url));
const stand = join(packages, "connectors/runtime-claude/tests");
const SERVED = ["evidence_read", "get_work_context", "pipeline_read", "record_evidence"];

/**
 * The other stand-in plays the version and the check. A real turn commits a file through the sandbox and then says
 * what `says` returns, a JavaScript expression that can use the run's `token`.
 */
function program(folder: string, says: string, leaks: readonly string[], version: string, loggedOut: boolean) {
  const control = join(folder, "control.json");
  const path = join(folder, "claude.mjs");
  writeFileSync(control, JSON.stringify({ version, scenario: "completed", leaks }));
  const frames = readFileSync(join(stand, "recordings/start.jsonl"), "utf8").trim().split("\n").slice(0, -1);
  const tools = [...SERVED.map((n) => `mcp__factory__${n}`), ...WORKSPACE_TOOL_NAMES.map((n) => `mcp__sandbox__${n}`)];
  writeFileSync(
    path,
    `#!${process.execPath}
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (${loggedOut} && !args.includes("--version") && !process.env.ANTHROPIC_BASE_URL) {
  const session = args[args.indexOf("--session-id") + 1];
  const frames = readFileSync(${JSON.stringify(join(stand, "recordings/logged-out.jsonl"))}, "utf8").trim().split("\\n");
  const { exit } = JSON.parse(frames.pop());
  for (const line of frames) {
    const frame = JSON.parse(line.replaceAll("{{session}}", session));
    if (frame.subtype === "init") frame.tools = ${JSON.stringify(tools)};
    console.log(JSON.stringify(frame));
  }
  process.exitCode = exit;
} else if (args.includes("--version") || process.env.CLAUDE_CONFIG_DIR || args.includes("--no-session-persistence")) {
  process.argv.splice(1, 1, ${JSON.stringify(join(stand, "fake-claude.ts"))}, ${JSON.stringify(control)});
  await import(process.argv[1]);
} else {
  appendFileSync(${JSON.stringify(join(folder, "launches"))}, "turn\\n");
  for await (const _ of process.stdin);
  const { sandbox } = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8")).mcpServers;
  const token = sandbox.headers.Authorization.slice("Bearer ".length);
  const command = "echo done > done.txt && git add done.txt && git commit -qm done";
  const reply = await fetch(sandbox.url, {
    method: "POST",
    headers: { ...sandbox.headers, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "run", arguments: { command } } }),
  });
  if ((await reply.json()).result?.isError !== false) process.exit(3);
  const session = args[args.indexOf("--session-id") + 1];
  for (const line of ${JSON.stringify(frames)}) {
    const frame = JSON.parse(line.replaceAll("{{session}}", session));
    if (frame.subtype === "init") frame.tools = ${JSON.stringify(tools)};
    const [part] = frame.message?.content ?? [];
    if (part?.type === "text") part.text = ${says};
    console.log(JSON.stringify(frame));
  }
}
`,
    { mode: 0o700 },
  );
  return path;
}

export function machine(
  t: TestContext,
  { says = '"finished"', leaks = [] as readonly string[], version = "2.1.356", loggedOut = false } = {},
) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "runner-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const data = join(home, "data");
  for (const path of [data, join(data, "artifacts"), join(data, "sources"), join(data, "sources", PROJECT)])
    mkdirSync(path, { mode: 0o700 });
  const file = (name: string, text: string) => {
    writeFileSync(join(home, name), text, { mode: 0o600 });
    return join(home, name);
  };
  // Prints the path of the pinned scanner, which it downloads only when it isn't there.
  const scanner = execFileSync(process.execPath, [join(packages, "platform/scan/scripts/fetch-gitleaks.ts")]);
  const env: Record<string, string> = {
    HOME: home,
    PATH: process.env.PATH ?? "",
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    FACTORY_HOST_ID: "mac-1",
    FACTORY_PROJECTS: PROJECT,
    TEMPORAL_ADDRESS: "127.0.0.1:1",
    FACTORY_ACCOUNT_FILE: file("account", `${ACCOUNT}\n`),
    FACTORY_CLAUDE_EFFORT: "low",
    FACTORY_CLAUDE_MODEL: "claude-haiku-5-5",
    FACTORY_CLAUDE_PROGRAM: program(home, says, leaks, version, loggedOut),
    FACTORY_DATA_ROOT: data,
    FACTORY_DOCKER_SOCKET: join(home, "no-docker"),
    FACTORY_MCP_URL: "http://127.0.0.1:1/mcp/v1",
    FACTORY_PROFILE_ID: "profile",
    FACTORY_RUNNER_KEY_FILE: file("key", KEY),
    FACTORY_RUNNER_URL: "http://127.0.0.1:1",
    FACTORY_SANDBOX_IMAGE: `sandbox-base@sha256:${"a".repeat(64)}`,
    FACTORY_TEST_STAND_INS: "allowed",
    FACTORY_SCANNER: scanner.toString().trim(),
  };
  return { home, data, env };
}

export async function runnerAnswers(
  t: TestContext,
  projects: string[],
  open: (id: string) => boolean,
  checked: NonNullable<HostQuestions["checked"]>,
  observations: Pick<HostQuestions, "activity" | "timing"> = {},
) {
  const unasked = async () => assert.fail("not asked at a start");
  const questions: HostQuestions = {
    ...observations,
    checked,
    binding: unasked,
    original: unasked,
    policy: unasked,
    turn: unasked,
    staged: unasked,
    used: unasked,
    ended: async () => [],
    open: async ({ projectId }) => open(projectId),
  };
  const server = await serveHostQuestions(new Map(projects.map((id) => [id, questions])), KEY);
  t.after(() => server.close());
  return server.url;
}
