// Runs the statechart tool's CLI, the validator and simulator the machines were designed with.
// It is called as a process because the CLI is its public interface. Calls run concurrently,
// a few per CPU, so a whole scenario set stays fast.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { isRecord } from "./machine.ts";

export interface ToolRun {
  readonly code: number;
  /** stdout then stderr, as one text. */
  readonly out: string;
}

function cliPath(): string {
  const manifest = createRequire(import.meta.url).resolve("@acharapakha/statechart/package.json");
  const pkg: unknown = JSON.parse(readFileSync(manifest, "utf8"));
  const bin = isRecord(pkg) && isRecord(pkg.bin) ? pkg.bin.statechart : undefined;
  if (typeof bin !== "string") throw new Error("@acharapakha/statechart has no statechart bin");
  return join(dirname(manifest), bin);
}

/** Resolved on first use, so importing the package never needs the tool. */
let cli: string | undefined;
const LIMIT = Math.max(2, availableParallelism() * 2);
let running = 0;
const waiting: (() => void)[] = [];

async function slot(): Promise<void> {
  if (running < LIMIT) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
}

function release(): void {
  const next = waiting.shift();
  if (next === undefined) running--;
  else next();
}

/** `statechart <args...>`; never throws for a non-zero exit, only when the process cannot start. */
export async function statechart(args: readonly string[]): Promise<ToolRun> {
  await slot();
  try {
    return await new Promise<ToolRun>((resolve, reject) => {
      cli ??= cliPath();
      execFile(process.execPath, [cli, ...args], { encoding: "utf8" }, (error, stdout, stderr) => {
        if (error !== null && typeof error.code !== "number") reject(error);
        else resolve({ code: error === null ? 0 : Number(error.code), out: stdout + stderr });
      });
    });
  } finally {
    release();
  }
}
