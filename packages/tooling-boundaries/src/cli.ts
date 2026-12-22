#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CHECKS, type CheckId } from "./checks.ts";
import { FIXTURES_DIR, type FixtureMode, runFixtures } from "./fixtures.ts";
import { formatRun, runGate } from "./gate.ts";
import { writeGenerated } from "./generate.ts";
import { protectedSummary } from "./protected.ts";
import { discover } from "./workspace.ts";

const USAGE = `Usage:
  boundaries check [--only <check>] [--json] [--root <dir>]
      Runs the boundary checks (${CHECKS.join(", ")}) over the workspace. Exit 0 when all pass, 1 otherwise.
  boundaries generate [--root <dir>]
      Writes the generated files from the charters. C2 fails when they are stale.
  boundaries fixtures [--isolated | --combined] [--dir <fixtures>]
      Proves every check still catches its fixtures. Both modes run unless one is named.
  boundaries protected --base <rev> [--root <dir>]
      Prints, as Markdown, every protected path changed from <rev> to HEAD and the generated diff.`;

/** The nearest folder at or above `from` that holds pnpm-workspace.yaml, else `from`. */
function workspaceRoot(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) return resolve(from);
  }
}

function usage(message: string): number {
  process.stderr.write(`boundaries: ${message}\n${USAGE}\n`);
  return 2;
}

function main(argv: readonly string[]): number {
  const [command, ...rest] = argv;
  if (command === "check") {
    const { values } = parseArgs({
      args: [...rest],
      options: { only: { type: "string", multiple: true }, json: { type: "boolean" }, root: { type: "string" } },
    });
    const only = values.only ?? [...CHECKS];
    const unknown = only.filter((id) => !CHECKS.some((check) => check === id));
    if (unknown.length > 0) return usage(`unknown check ${unknown.join(", ")}; available: ${CHECKS.join(", ")}`);
    const checks = CHECKS.filter((check: CheckId) => only.includes(check));
    const run = runGate(values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root), checks);
    process.stdout.write(`${values.json === true ? JSON.stringify(run, null, 2) : formatRun(run)}\n`);
    return run.state === "passed" ? 0 : 1;
  }
  if (command === "generate") {
    const { values } = parseArgs({ args: [...rest], options: { root: { type: "string" } } });
    const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
    const units = discover(root);
    if (!units.ok) {
      process.stderr.write(`boundaries: ${units.error}\n`);
      return 1;
    }
    const changed = writeGenerated(root, units.value);
    for (const line of changed) process.stdout.write(`${line}\n`);
    process.stdout.write(`generated: ${changed.length === 0 ? "up to date" : `${changed.length} changed`}\n`);
    return 0;
  }
  if (command === "fixtures") {
    const { values } = parseArgs({
      args: [...rest],
      options: { isolated: { type: "boolean" }, combined: { type: "boolean" }, dir: { type: "string" } },
    });
    if (values.isolated === true && values.combined === true)
      return usage("name at most one of --isolated, --combined");
    const modes: FixtureMode[] =
      values.isolated === true ? ["isolated"] : values.combined === true ? ["combined"] : ["isolated", "combined"];
    const results = runFixtures(values.dir === undefined ? FIXTURES_DIR : resolve(values.dir), modes);
    for (const r of results) process.stdout.write(`${r.ok ? "ok  " : "FAIL"} ${r.name} [${r.mode}] ${r.detail}\n`);
    const failed = results.filter((r) => !r.ok).length;
    process.stdout.write(`fixtures ${failed === 0 ? "passed" : `failed: ${failed} of ${results.length}`}\n`);
    return failed === 0 ? 0 : 1;
  }
  if (command === "protected") {
    const { values } = parseArgs({
      args: [...rest],
      options: { base: { type: "string" }, root: { type: "string" } },
    });
    if (values.base === undefined || values.base.startsWith("-"))
      return usage("--base needs a revision, such as HEAD^1");
    const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
    process.stdout.write(`${protectedSummary(root, values.base)}\n`);
    return 0;
  }
  return usage(command === undefined ? "no command" : `unknown command ${command}`);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error instanceof Error ? Reflect.get(error, "code") : undefined;
  if (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS")) process.exitCode = usage(message);
  else {
    process.stderr.write(`boundaries: ${message}\n`);
    process.exitCode = 1;
  }
}
