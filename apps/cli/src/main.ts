#!/usr/bin/env node
import { commandVerb, createCommands, createRegistry, environmentBinding } from "./index.ts";

import { terminalVerbs } from "./terminal-commands.ts";

const registry = createRegistry();
const commands = createCommands(environmentBinding);
registry.add(commandVerb(commands));
for (const verb of terminalVerbs(commands)) registry.add(verb);

// A pager that is closed early ends the reading, not the program.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
});

process.exitCode = await registry.run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
