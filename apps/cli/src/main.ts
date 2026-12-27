#!/usr/bin/env node

import { admissionVerb } from "./admission.ts";
import { commandVerb, createCommands, createRegistry, environmentBinding } from "./index.ts";
import { queueVerb } from "./queue.ts";
import { terminalVerbs } from "./terminal-commands.ts";

const registry = createRegistry();
const commands = createCommands(environmentBinding);
registry.add(commandVerb(commands));
registry.add(admissionVerb(commands));
registry.add(queueVerb(commands));
for (const verb of terminalVerbs(commands)) registry.add(verb);

process.exitCode = await registry.run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
