#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { check } from "./check.ts";
import { formatFinding, generate, staleness } from "./generate.ts";
import { runScenarios } from "./scenarios.ts";
import { discover } from "./workspace.ts";

const USAGE = `Usage:
  sim gen [--check] [--root <dir>]
      Writes <unit>/src/machines/<name>.generated.ts for every <unit>/machines/<name>.machine.json
      and removes generated files with no machine file. --check writes nothing and exits 1 when any is stale.
  sim check [--root <dir>]
      Validates every machine file with the statechart tool, checks generated files are fresh, staged
      files wait only for owners that do not exist yet, names are unique and text is public-safe.
  sim scenarios [--root <dir>]
      Runs every scenario in packages/tooling-sim/scenarios and fires every declared transition once;
      prints the traces as Markdown.
Exit 0 when it passes, 1 when it fails, 2 on bad usage.`;

const isWorkspace = (dir: string): boolean => existsSync(join(dir, "pnpm-workspace.yaml"));

/** The nearest folder at or above `from` that holds pnpm-workspace.yaml, if any. */
function workspaceRoot(from: string): string | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (isWorkspace(dir)) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

function usage(message: string): number {
  process.stderr.write(`sim: ${message}\n${USAGE}\n`);
  return 2;
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (command !== "gen" && command !== "check" && command !== "scenarios") {
    return usage(command === undefined ? "no command" : `unknown command "${command}"`);
  }
  let values: { root?: string | undefined; check?: boolean | undefined };
  try {
    ({ values } =
      command === "gen"
        ? parseArgs({ args: [...rest], options: { root: { type: "string" }, check: { type: "boolean" } } })
        : parseArgs({ args: [...rest], options: { root: { type: "string" } } }));
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error));
  }
  const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
  if (root === undefined) return usage("no pnpm-workspace.yaml at or above this folder; pass --root");
  if (!isWorkspace(root)) return usage(`${root} holds no pnpm-workspace.yaml`);

  if (command === "gen") {
    if (values.check === true) {
      const findings = staleness(discover(root));
      for (const f of findings) process.stdout.write(`${formatFinding(f)}\n`);
      process.stdout.write(findings.length === 0 ? "sim gen: fresh\n" : `sim gen: ${findings.length} stale\n`);
      return findings.length === 0 ? 0 : 1;
    }
    const run = generate(root);
    for (const f of run.findings) process.stdout.write(`${formatFinding(f)}\n`);
    if (run.findings.length > 0) {
      process.stdout.write("sim gen: nothing written\n");
      return 1;
    }
    for (const path of run.written) process.stdout.write(`wrote ${path}\n`);
    for (const path of run.removed) process.stdout.write(`removed ${path}\n`);
    return 0;
  }

  if (command === "check") {
    const run = await check(root);
    for (const f of run.findings) process.stdout.write(`${formatFinding(f)}\n`);
    const counts = `${run.machines} machine files, ${run.scenarios} scenarios`;
    process.stdout.write(
      run.findings.length === 0
        ? `sim check passed: ${counts}\n`
        : `sim check failed: ${run.findings.length} finding(s) in ${counts}\n`,
    );
    return run.findings.length === 0 ? 0 : 1;
  }

  const run = await runScenarios(root);
  process.stdout.write(`${run.report}\n${run.verdict}\n`);
  return run.passed ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
