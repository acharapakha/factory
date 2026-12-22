#!/usr/bin/env node
import { commandVerb, createCommands, createRegistry, environmentBinding } from "./index.ts";

const registry = createRegistry();
registry.add(commandVerb(createCommands(environmentBinding)));

process.exitCode = await registry.run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
