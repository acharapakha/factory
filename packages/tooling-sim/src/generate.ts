// `sim gen`: one generated table per owned machine file. Staged files are not generated: their
// owner unit does not exist yet.

import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { MACHINE_NAME, parseMachine } from "./machine.ts";
import { renderMachine } from "./render.ts";
import {
  discover,
  existingGenerated,
  generatedPath,
  type MachineFile,
  relPath,
  unitDirs,
  type Workspace,
} from "./workspace.ts";

export interface Finding {
  readonly file: string;
  readonly rule: string;
  readonly detail: string;
}

export function formatFinding(f: Finding): string {
  return `${f.file}: ${f.rule}: ${f.detail}`;
}

/** Reads and shape-checks one machine file; a failure is a `machine-file` finding. */
export function readMachine(file: MachineFile): ReturnType<typeof parseMachine> {
  if (!MACHINE_NAME.test(file.name)) {
    return { ok: false, error: `the name "${file.name}" is not snake_case (letters a-z, digits, _)` };
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file.path, "utf8"));
  } catch (error) {
    return { ok: false, error: `not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  return parseMachine(json);
}

interface Plan {
  /** Generated path → expected content. */
  readonly outputs: Map<string, string>;
  /** Generated files with no machine file behind them. */
  readonly orphans: readonly string[];
  readonly findings: readonly Finding[];
}

function plan(ws: Workspace): Plan {
  const outputs = new Map<string, string>();
  const findings: Finding[] = [];
  /** Every generated path a machine file stands behind, readable or not. */
  const known = new Set<string>();
  const badUnits = new Set<string>();
  for (const file of ws.machines) {
    const { unitDir } = file;
    if (unitDir === undefined) continue;
    // A backslash reads as a separator on some systems, so such a name cannot be checked for links.
    if (basename(unitDir).includes("\\")) {
      if (!badUnits.has(unitDir)) {
        findings.push({
          file: relPath(ws.root, unitDir),
          rule: "unit-name",
          detail: "a unit folder name may not hold a backslash",
        });
      }
      badUnits.add(unitDir);
      continue;
    }
    const out = generatedPath({ ...file, unitDir });
    known.add(out);
    const machine = readMachine(file);
    if (!machine.ok) {
      findings.push({ file: file.rel, rule: "machine-file", detail: machine.error });
      continue;
    }
    outputs.set(out, renderMachine(file.name, relPath(unitDir, file.path), machine.value));
  }
  const orphans: string[] = [];
  for (const unitDir of unitDirs(ws.root)) {
    for (const path of existingGenerated(unitDir)) if (!known.has(path)) orphans.push(path);
  }
  return { outputs, orphans, findings };
}

/** Freshness findings: a generated file missing, different from the machine file, or orphaned. */
export function staleness(ws: Workspace): Finding[] {
  const { outputs, orphans, findings } = plan(ws);
  const out = [...findings];
  for (const [path, content] of outputs) {
    const rel = relPath(ws.root, path);
    if (!existsSync(path)) out.push({ file: rel, rule: "fresh", detail: "missing; run `sim gen`" });
    else if (readFileSync(path, "utf8") !== content) {
      out.push({ file: rel, rule: "fresh", detail: "differs from its machine file; run `sim gen`" });
    }
  }
  for (const path of orphans) {
    out.push({ file: relPath(ws.root, path), rule: "fresh", detail: "no machine file generates it; run `sim gen`" });
  }
  return out;
}

/**
 * Every path from the root down to `path` that exists must be a real folder or file, not a
 * symlink: a symlinked unit, `src` or `src/machines` would carry writes and removals elsewhere.
 */
function symlinkOnPath(root: string, path: string): Finding | null {
  let current = root;
  for (const part of relative(root, path).split(sep)) {
    current = join(current, part);
    // A dangling symlink counts too: lstat, not exists.
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat === undefined) return null;
    if (stat.isSymbolicLink()) {
      return {
        file: relPath(root, current),
        rule: "symlink",
        detail: "generated files are written only through real folders",
      };
    }
  }
  return null;
}

/**
 * Writes every generated file and removes orphans. Writes nothing while any machine file is
 * unreadable or any target path passes through a symlink.
 */
export function generate(root: string): { written: string[]; removed: string[]; findings: Finding[] } {
  const ws = discover(root);
  const planned = plan(ws);
  const { outputs, orphans } = planned;
  const findings = [...planned.findings];
  const links = new Map<string, Finding>();
  for (const path of [...outputs.keys(), ...orphans]) {
    const found = symlinkOnPath(root, path);
    if (found !== null) links.set(found.file, found);
  }
  findings.push(...links.values());
  if (findings.length > 0) return { written: [], removed: [], findings };
  const written: string[] = [];
  for (const [path, content] of outputs) {
    if (existsSync(path) && readFileSync(path, "utf8") === content) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    written.push(relPath(root, path));
  }
  for (const path of orphans) rmSync(path);
  return { written, removed: orphans.map((path) => relPath(root, path)), findings: [] };
}
