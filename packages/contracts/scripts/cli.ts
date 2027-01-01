#!/usr/bin/env node
// contracts: the gate over this package's schemas, declarations and generated files, and the generator.
// Exit codes: 0 no findings, 1 findings, 2 usage or input error.

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { writeBaselines } from "./baseline.ts";
import { CHECKS, DOCUMENT_SOURCES, type Finding, formatFinding, runChecks } from "./checks.ts";
import { compatCheck } from "./compat.ts";
import { writeDocuments } from "./documents.ts";
import { writeGenerated } from "./generate.ts";
import { checkPack } from "./packs.ts";
import { workStates } from "./work-states.ts";

const USAGE = `Usage: contracts <command> [options]

  check-pack [--mode authoring|activate] <dir>  Validate a pack (default: authoring)
  generate  Derive work states from machine files, then rewrite generated/ from schemas/
            (types, validators) and documents/ from the catalogues
            [--root <dir>]     package to generate (default: this package)
  check     Run the gate; prints one line per finding: <check> <rule> <file>: <what>. <fix>
            [--only <check>]   one of: ${[...CHECKS.keys()].join(", ")}
            [--json]           print {"findings":[{check,rule,file,what,fix}]} instead
            [--root <dir>]     package to check (default: this package)
  compat    Check compatibility against the base branch's published/ baseline (read via git)
            [--base <ref>]     git ref to compare against (default: merge base with origin/main)
            [--oasdiff <bin>]  path to the oasdiff binary (default: OASDIFF_BIN or oasdiff)
            [--allow-missing-oasdiff]  report and skip oasdiff comparisons when the binary is missing
            [--json]           print {"findings":[{check,rule,file,what,fix}]} instead
            [--root <dir>]     package to check (default: this package)
  baseline  Append newly published contracts (leaves frozen published/bootstrap/ untouched)
            [--root <dir>]     package to baseline (default: this package)
`;

interface Output {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export async function main(
  argv: readonly string[],
  { stdout, stderr }: Output,
  { baseline = writeBaselines, check = runChecks }: { baseline?: typeof writeBaselines; check?: typeof runChecks } = {},
): Promise<number> {
  const fail = (message: string): 2 => {
    stderr(`contracts: ${message}\n`);
    return 2;
  };

  const parse = () =>
    parseArgs({
      args: [...argv],
      options: {
        mode: { type: "string" },
        only: { type: "string" },
        base: { type: "string" },
        oasdiff: { type: "string" },
        "allow-missing-oasdiff": { type: "boolean" },
        json: { type: "boolean", default: false },
        root: { type: "string", default: resolve(import.meta.dirname, "..") },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: true,
      strict: true,
    });
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse();
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  const { values, positionals } = parsed;
  const [command, ...extra] = positionals;
  if (values.help || command === undefined) {
    stdout(USAGE);
    return 0;
  }
  if (values["allow-missing-oasdiff"] && command !== "compat") return fail("--allow-missing-oasdiff requires compat");
  if (command === "check-pack") {
    const [dir] = extra;
    const mode = values.mode ?? "authoring";
    if (
      !dir ||
      extra.length !== 1 ||
      values.only !== undefined ||
      values.base !== undefined ||
      values.oasdiff !== undefined ||
      values.json ||
      (mode !== "authoring" && mode !== "activate")
    )
      return fail("expected check-pack [--mode authoring|activate] <dir>");
    try {
      const { summary, findings } = checkPack(values.root, dir, mode);
      if (summary) stdout(`${summary}\n`);
      for (const f of findings) stdout(`${formatFinding(f)}\n`);
      return findings.length ? 1 : 0;
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }
  if (values.mode !== undefined) return fail("--mode requires check-pack");
  if (command !== "check" && command !== "generate" && command !== "compat" && command !== "baseline") {
    return fail(`unknown command "${command}"\n${USAGE}`);
  }
  if (extra.length > 0) return fail(`unexpected argument "${extra.join(" ")}"`);
  if (command === "generate") {
    if (values.only !== undefined || values.base !== undefined || values.oasdiff !== undefined || values.json) {
      return fail("generate takes only --root");
    }
    try {
      workStates(values.root, true);
      const count = await writeGenerated(values.root);
      stdout(`contracts: wrote ${count} file(s) to generated/\n`);
      const documents = writeDocuments(values.root, DOCUMENT_SOURCES);
      stdout(`contracts: wrote ${documents.length} file(s) to documents/\n`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    return 0;
  }
  if (command === "baseline") {
    if (values.only !== undefined || values.base !== undefined || values.oasdiff !== undefined || values.json) {
      return fail("baseline takes only --root");
    }
    try {
      const written = baseline(values.root);
      stdout(`contracts: wrote ${written.length} file(s) to published/\n`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    return 0;
  }
  if (command === "compat") {
    if (values.only !== undefined) return fail("compat does not take --only");
    let findings: readonly Finding[];
    try {
      findings = compatCheck(
        values.root,
        {
          ...(values.oasdiff !== undefined ? { oasdiffBin: values.oasdiff } : {}),
          ...(values["allow-missing-oasdiff"] ? { allowMissingOasdiff: true } : {}),
          ...(values.base !== undefined ? { baseRef: values.base } : {}),
        },
        (line) => (values.json ? stderr : stdout)(`${line}\n`),
      );
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    if (values.json) {
      stdout(`${JSON.stringify({ findings })}\n`);
    } else {
      for (const f of findings) stdout(`${formatFinding(f)}\n`);
    }
    return findings.length > 0 ? 1 : 0;
  }
  if (values.oasdiff !== undefined || values.base !== undefined) return fail("check does not take --oasdiff or --base");
  if (values.only !== undefined && !CHECKS.has(values.only)) {
    return fail(`unknown check "${values.only}"; known: ${[...CHECKS.keys()].join(", ")}`);
  }

  let findings: readonly Finding[];
  try {
    findings = await check(values.root, values.only, (line) => (values.json ? stderr : stdout)(`${line}\n`));
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  if (values.json) {
    stdout(`${JSON.stringify({ findings })}\n`);
  } else {
    for (const f of findings) stdout(`${formatFinding(f)}\n`);
  }
  return findings.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
