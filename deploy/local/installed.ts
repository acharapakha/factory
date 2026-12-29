#!/usr/bin/env node

import { realpathSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

const local = dirname(realpathSync(import.meta.filename));
const terminal = join(local, "../../apps/cli/src/main.ts");
const launcherCommands = ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"];
const args = process.argv.slice(2);
const [command] = args;

if (!process.execve) throw new Error("The installed factory needs Node.js with process.execve support.");

// Replace this process so the chosen CLI keeps the working directory, streams and signal handling.
if (args.length === 0 || (args.length === 1 && command === "help")) {
  writeSync(1, `Local launcher commands: ${launcherCommands.join(", ")}\n\n`);
  process.execve(process.execPath, [process.execPath, terminal, "--help"]);
} else {
  const program = command !== undefined && launcherCommands.includes(command) ? join(local, "factory.ts") : terminal;
  process.execve(process.execPath, [process.execPath, program, ...args]);
}
