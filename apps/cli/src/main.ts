#!/usr/bin/env node

import { environmentBinding } from "./index.ts";
import { factoryRegistry } from "./verbs.ts";

process.exitCode = await factoryRegistry(environmentBinding).run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
