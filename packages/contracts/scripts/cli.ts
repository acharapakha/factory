#!/usr/bin/env node
// contracts: the gate over this package's schemas, declarations and generated files.
// Exit codes: 0 no findings, 1 findings, 2 usage or input error.

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { CHECKS, formatFinding, runChecks } from "./checks.ts";

const USAGE = `Usage: contracts <command> [options]

  check     Run the gate; prints one line per finding: <check> <rule> <file>: <what>. <fix>
            [--only <check>]   one of: ${[...CHECKS.keys()].join(", ")}
            [--json]           print {"findings":[{check,rule,file,what,fix}]} instead
            [--root <dir>]     package to check (default: this package)
`;

function fail(message: string): never {
  process.stderr.write(`contracts: ${message}\n`);
  process.exit(2);
}

function main(argv: readonly string[]): void {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args: [...argv],
        options: {
          only: { type: "string" },
          json: { type: "boolean", default: false },
          root: { type: "string", default: resolve(import.meta.dirname, "..") },
          help: { type: "boolean", short: "h", default: false },
        },
        allowPositionals: true,
        strict: true,
      });
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  })();
  const [command, ...extra] = positionals;
  if (values.help || command === undefined) {
    process.stdout.write(USAGE);
    return;
  }
  if (command !== "check") fail(`unknown command "${command}"\n${USAGE}`);
  if (extra.length > 0) fail(`unexpected argument "${extra.join(" ")}"`);
  if (values.only !== undefined && !CHECKS.has(values.only)) {
    fail(`unknown check "${values.only}"; known: ${[...CHECKS.keys()].join(", ")}`);
  }

  let findings: ReturnType<typeof runChecks>;
  try {
    findings = runChecks(values.root, values.only);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
  if (values.json) {
    process.stdout.write(`${JSON.stringify({ findings })}\n`);
  } else {
    for (const f of findings) process.stdout.write(`${formatFinding(f)}\n`);
  }
  process.exitCode = findings.length > 0 ? 1 : 0;
}

main(process.argv.slice(2));
