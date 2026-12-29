#!/usr/bin/env node

import { main } from "./bindings/start.ts";

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), process.env, {
    input: process.stdin,
    out: process.stdout,
    err: process.stderr,
  });
}
