import { afterEach, mock } from "bun:test";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as hostProgram from "@acharapakha/factory-platform/host-program";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { machineFiles } from "./machine-programs.ts";

export { ACCOUNT, KEY, MAIN, PROJECT } from "./machine-programs.ts";

export const versionReads: string[] = [];
let beforeVersion: (() => void) | undefined;

export function onVersion(callback: () => void) {
  beforeVersion = callback;
}

function readVersion(path: string) {
  beforeVersion?.();
  versionReads.push(basename(path));
}

// The short-command boundary sends requests to testkit without a gate or OS process group.
function runCommand({ path, args, cwd, env, input }: hostProgram.Command) {
  const { status, stdout } = spawnSync(path, args, { cwd, env, input, encoding: "utf8" });
  return { code: status, stdout };
}
const runBounded: typeof hostProgram.runBounded = async (command) => runCommand(command);
const runBriefly: typeof hostProgram.runBriefly = async (command, _timeout, signal) => {
  if (signal?.aborted) return undefined;
  const { code, stdout } = runCommand(command);
  return code === 0 ? stdout : undefined;
};
const program = { ...hostProgram };
mock.module("@acharapakha/factory-platform/host-program", () => ({ ...program, runBounded, runBriefly }));

afterEach(() => {
  versionReads.length = 0;
  beforeVersion = undefined;
});

export function installCodex(home: string) {
  const path = join(home, "codex");
  writeFileSync(path, "Codex stand-in", { mode: 0o700 });
  standInFor({
    [path]: ({ args }) => {
      if (args[0] === "--version") {
        readVersion(path);
        return { stdout: "codex-cli 0.179.0\n" };
      }
      if (args.join(" ") === "debug models --bundled") {
        return {
          stdout: JSON.stringify({
            models: [
              {
                slug: "gpt-6-luna",
                base_instructions: "Use the tools.",
                supported_reasoning_levels: [{ effort: "low" }],
                tool_mode: "code_mode_only",
                apply_patch_tool_type: "freeform",
                experimental_supported_tools: [],
              },
            ],
          }),
        };
      }
      throw new Error(`Unexpected Codex arguments: ${args.join(" ")}`);
    },
  });
  return path;
}

export function machine({ version = "2.1.356" } = {}) {
  const machine = machineFiles();
  const path = join(machine.home, "claude");
  standInFor({
    [path]: ({ args }) => {
      if (args[0] === "--version") {
        readVersion(path);
        return version === "none" ? { status: 1 } : { stdout: `${version} (Claude Code)\n` };
      }
      if (!args.includes("--mcp-config") && args.includes("--input-format")) return { stdout: "" };
      if (args.join(" ") === "auth status") return { stdout: '{"loggedIn":true}' };
      throw new Error(`Unexpected Claude arguments: ${args.join(" ")}`);
    },
  });
  return machine;
}
