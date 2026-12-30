// Decides about each tool call before it runs. Claude Code starts this file as a hook, with the tool's name, the
// digest of its arguments and a file that does not exist yet. An exact call takes the file and is allowed.
// For ticket creation, changed arguments take the same file with a refusal and end that attempt.

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";

/** The built-in tool that fetches a tool's description. It changes nothing, so it is not counted. */
export const LOADER = "ToolSearch";
const REFUSED = 2;
export const CREATE_REFUSED = "refused";

/** JSON with sorted keys, so that the order in which the model writes them does not matter. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null";
  const entries = Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`);
  return `{${entries.join(",")}}`;
}
export const digest = (args: unknown): string => createHash("sha256").update(canonical(args)).digest("hex");

const ALLOW = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } };

/** Returns the permission for the first call of the one tool with the exact arguments, and throws for any other. */
export function admit(hookInput: string, tool: string, expected: string, onceFile: string): string {
  const call: { tool_name?: unknown; tool_input?: unknown } = JSON.parse(hookInput);
  if (call.tool_name === LOADER) return "";
  if (call.tool_name !== tool || digest(call.tool_input) !== expected) {
    if (call.tool_name === tool && tool.endsWith("__CreateIssue"))
      writeFileSync(onceFile, CREATE_REFUSED, { flag: "wx" });
    throw new Error("this is not the given call");
  }
  writeFileSync(onceFile, "", { flag: "wx" });
  return JSON.stringify(ALLOW);
}

export async function gateCommand(
  argv: readonly string[],
  io: { read: () => Promise<string>; print: (value: string) => void; error: (value: string) => void },
): Promise<number> {
  try {
    const [tool = "", expected = "", onceFile = ""] = argv;
    io.print(admit(await io.read(), tool, expected, onceFile));
    return 0;
  } catch {
    io.error("Refused: only the one given call may run, once. Stop now.");
    return REFUSED;
  }
}

if (import.meta.main) {
  const code = await gateCommand(process.argv.slice(2), {
    read: () => text(process.stdin),
    print: (value) => process.stdout.write(value),
    error: (value) => process.stderr.write(value),
  });
  if (code !== 0) process.exitCode = code;
}
