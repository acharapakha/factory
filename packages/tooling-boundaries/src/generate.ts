import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { renderAllowlists } from "./bundle.ts";
import { callsDirs, renderCalls } from "./calls.ts";
import { validCharters } from "./charter.ts";
import { depcruiseConfig } from "./imports.ts";
import { renderPurity } from "./purity.ts";
import type { Unit } from "./workspace.ts";

/** Where every generated file lives, from the workspace root. Nothing else is written there. */
export const GENERATED_DIR = "packages/tooling-boundaries/generated";

/**
 * The generated files, by path from the workspace root, rendered from the charters.
 * Only fields that later rules read go in, so a charter edit changes the output only
 * when the generated rules must change too.
 */
export function render(root: string, units: readonly Unit[]): ReadonlyMap<string, string> {
  const charters = validCharters(root, units);
  // A unit without a valid charter would silently drop out of every generated rule.
  const invalid = units.filter((unit) => !charters.has(unit.dir)).map((unit) => unit.dir);
  if (invalid.length > 0)
    throw new Error(`no valid charter in ${invalid.join(", ")}; fix it first (check C1 names the problem)`);
  const index = units.flatMap((unit) => {
    const charter = charters.get(unit.dir);
    if (charter === undefined) return [];
    return [{ dir: unit.dir, kind: charter.kind, name: charter.name, package: unit.manifest.name ?? null }];
  });
  const document = {
    generatedBy: "boundaries generate, from every CHARTER.md. Do not edit: run boundaries generate",
    units: index,
  };
  const depcruise = {
    generatedBy: document.generatedBy,
    ...depcruiseConfig(units, charters),
  };
  return new Map([
    [`${GENERATED_DIR}/units.json`, `${JSON.stringify(document, null, 2)}\n`],
    [`${GENERATED_DIR}/depcruise.json`, `${JSON.stringify(depcruise, null, 2)}\n`],
    ...renderPurity(),
    ...renderAllowlists(units, charters),
    ...renderCalls(units, charters),
  ]);
}

/** Every path from the root down to `dir` that exists must be a real folder, not a symlink. */
export function refuseSymlinks(root: string, dir: string): Result<void, string> {
  const parts = dir.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join("/");
    // A dangling symlink counts too: lstat, not exists.
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (stat === undefined) return ok(undefined);
    if (stat.isSymbolicLink()) return err(`${path} is a symlink; files are written only through real folders`);
  }
  return ok(undefined);
}

/** Throws unless the nearest existing folder at or above `path` is inside the workspace, symlinks resolved. */
export function insideWorkspace(root: string, path: string): void {
  let existing = path;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  const real = realpathSync(existing);
  const top = realpathSync(root);
  if (real !== top && !real.startsWith(`${top}${sep}`))
    throw new Error(`${relative(root, path).split(sep).join("/")} leaves the workspace`);
}

/** The folders the generator owns, from the workspace root: its own, and each feature's `src/workflows/generated`. */
const generatedDirs = (units: readonly Unit[]): string[] => [GENERATED_DIR, ...callsDirs(units)];

/** Files under the generated folders, by path from the workspace root. Symlinks are refused. */
function present(root: string, units: readonly Unit[]): string[] {
  const files: string[] = [];
  for (const generated of generatedDirs(units)) {
    // A symlinked folder on the way would make the walk read, and a write land, outside the unit.
    const real = refuseSymlinks(root, generated);
    if (!real.ok) throw new Error(real.error);
    const dir = join(root, generated);
    if (!existsSync(dir)) continue;
    insideWorkspace(root, dir);
    const walk = (path: string): void => {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) throw new Error(`generated files may not be symlinks: ${relative(root, path)}`);
      if (stat.isDirectory()) for (const entry of readdirSync(path)) walk(join(path, entry));
      else files.push(relative(root, path).split(sep).join("/"));
    };
    walk(dir);
  }
  return files.sort();
}

/** Generated paths that differ from what the charters give now: changed, missing or not generated at all. */
export function staleFiles(root: string, units: readonly Unit[]): { path: string; why: string }[] {
  const expected = render(root, units);
  // Refuse symlinks before reading anything in the generated folder.
  const files = present(root, units);
  const stale: { path: string; why: string }[] = [];
  for (const [path, content] of expected) {
    const file = join(root, path);
    if (!existsSync(file)) stale.push({ path, why: "is missing" });
    else if (readFileSync(file, "utf8") !== content) stale.push({ path, why: "differs from what the charters give" });
  }
  for (const path of files) if (!expected.has(path)) stale.push({ path, why: "is not a generated file" });
  return stale;
}

/** Writes the generated files and removes any other file in the generated folder. Returns what changed. */
export function writeGenerated(root: string, units: readonly Unit[]): string[] {
  const expected = render(root, units);
  // A symlinked ancestor would move the removals below into another folder (present refuses one).
  const changed: string[] = [];
  for (const path of present(root, units)) {
    if (expected.has(path)) continue;
    rmSync(join(root, path));
    changed.push(`removed ${path}`);
  }
  for (const [path, content] of expected) {
    const file = join(root, path);
    if (existsSync(file) && readFileSync(file, "utf8") === content) continue;
    const real = refuseSymlinks(root, dirname(path));
    if (!real.ok) throw new Error(real.error);
    insideWorkspace(root, file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    changed.push(`wrote ${path}`);
  }
  return changed;
}
