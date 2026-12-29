import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute, parseMachine } from "@acharapakha/factory-tooling/sim";
import { simulate } from "@acharapakha/statechart/dist/simulate.js";
import { validate } from "@acharapakha/statechart/dist/validate.js";
export const FIXTURES = join(import.meta.dirname, "fixtures");
export async function sim(...args: string[]) {
  let stdout = "",
    stderr = "";
  const status = await execute(
    args,
    (line) => {
      stdout += line;
    },
    (line) => {
      stderr += line;
    },
    async ([command, file, event, ...flags]) => {
      if (!file) throw new Error("Missing machine");
      const parsed = parseMachine(JSON.parse(readFileSync(file, "utf8")));
      if (!parsed.ok) return { code: 1, out: parsed.error };
      if (command === "validate") {
        const { errors } = validate(parsed.value);
        return { code: errors.length ? 1 : 0, out: errors.join("\n") };
      }
      const guards = new Map<string, boolean>();
      for (const arg of flags) {
        const [key, value] = arg.split("=");
        if (key && value) guards.set(key, value === "true");
      }
      const result = simulate(parsed.value, flags[1] ?? parsed.value.initial, [event ?? ""], guards);
      if (!result.ok) return { code: 1, out: `statechart: ${result.error}` };
      return { code: flags.includes("--expect") && result.end !== flags[3] ? 1 : 0, out: `end: ${result.end}` };
    },
  );
  return { status, stdout, stderr };
}
/** An empty pnpm workspace root (an ES module package, as the repo is), removed after the body, however it ends. */
export async function withWorkspace(body: (root: string) => void | Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "sim-"));
  writeFileSync(join(root, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  try {
    await body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
