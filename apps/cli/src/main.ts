#!/usr/bin/env node
import { createRegistry } from "./index.ts";

process.exitCode = await createRegistry().run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
