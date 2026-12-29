#!/usr/bin/env node

import { realpathSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

const launcherCommands = ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"];
export function invocation(args: readonly string[], entry = import.meta.filename) {
  const local = dirname(realpathSync(entry));
  const terminal = join(local, "../../apps/cli/src/main.ts");
  const [command] = args;
  const help = !args.length || (args.length === 1 && command === "help");
  const program = command !== undefined && launcherCommands.includes(command) ? join(local, "factory.ts") : terminal;
  return { help, program, args: help ? ["--help"] : [...args] };
}

export function runInstalled<Result>(
  argv: readonly string[],
  replace: (file: string, args: string[]) => Result,
  write: (text: string) => void,
) {
  const [file = process.execPath, entry, ...args] = argv;
  const call = invocation(args, entry);
  if (call.help) write(`Local launcher commands: ${launcherCommands.join(", ")}\n\n`);
  return replace(file, [file, call.program, ...call.args]);
}

if (import.meta.main) {
  if (!process.execve) throw new Error("The installed factory needs Node.js with process.execve support.");
  // Replace this process so the chosen CLI keeps the working directory, streams and signal handling.
  runInstalled(process.argv, process.execve, (text) => {
    writeSync(1, text);
  });
}
