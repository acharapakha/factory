import "@acharapakha/factory-testkit-processes";
import { spyOn } from "bun:test";
import * as childProcess from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let cleanups = new AsyncDisposableStack();

export function closeMachineFiles() {
  const pending = cleanups.move();
  cleanups = new AsyncDisposableStack();
  return pending.disposeAsync();
}

export const PROJECT = "11111111-aaaa-4111-8111-111111111111";
export const ACCOUNT = "owner@example.invalid";
export const KEY = "k".repeat(43);
export const MAIN = {
  profile: { provider: "claude", model: "claude-haiku-5-5", effort: "low", modelClass: "coding" },
};

export function machineFiles(cleanup = cleanups) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "runner-")));
  cleanup.defer(() => rmSync(home, { recursive: true, force: true }));
  const data = join(home, "data");
  mkdirSync(join(data, "artifacts"), { recursive: true, mode: 0o700 });
  const file = (name: string, value: string, mode = 0o600) => {
    const path = join(home, name);
    writeFileSync(path, value, { mode });
    return path;
  };
  const env: Record<string, string> = {
    HOME: home,
    PATH: home,
    TMPDIR: tmpdir(),
    FACTORY_HOST_ID: "mac-1",
    FACTORY_PROJECTS: PROJECT,
    TEMPORAL_ADDRESS: "127.0.0.1:1",
    FACTORY_ACCOUNT_FILE: file("account", `claude: ${ACCOUNT}\n`),
    FACTORY_CLAUDE_PROGRAM: file("claude", "Claude stand-in", 0o700),
    FACTORY_DATA_ROOT: data,
    FACTORY_DOCKER_SOCKET: join(home, "no-docker"),
    FACTORY_MCP_URL: "http://127.0.0.1:1/mcp/v1",
    FACTORY_PROFILES: JSON.stringify(MAIN),
    FACTORY_RUNNER_KEY_FILE: file("key", KEY),
    FACTORY_RUNNER_URL: "http://127.0.0.1:1",
    FACTORY_SANDBOX_IMAGE: `sandbox-base@sha256:${"a".repeat(64)}`,
    FACTORY_TEST_STAND_INS: "allowed",
    FACTORY_SCANNER: join(home, "scanner"),
  };
  return { home, data, env };
}

export type RunnerChild = ReturnType<typeof childProcess.spawn>;

// Testkit supplies the child. The caller can attach the extra pipe used by the runner's gate.
export function observeSpawn(observe: (child: RunnerChild, args: readonly string[]) => void) {
  const spawn = childProcess.spawn;
  const processModule: { spawn: (...params: Parameters<typeof spawn>) => RunnerChild } = childProcess;
  return spyOn(processModule, "spawn").mockImplementation((...params) => {
    const child = spawn(...params);
    observe(child, params[1]);
    return child;
  });
}
