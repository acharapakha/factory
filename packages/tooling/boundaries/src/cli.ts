#!/usr/bin/env node
import { execute } from "./command.ts";

process.exitCode = await execute(
  process.argv.slice(2),
  (text) => process.stdout.write(text),
  (text) => process.stderr.write(text),
);
