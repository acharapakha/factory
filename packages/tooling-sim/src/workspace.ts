// Where machine files, generated files and scenarios live in the workspace:
//   <unit>/machines/<name>.machine.json           a machine its unit owns (packages/*, packages/*/* with a charter, apps/*)
//   <unit>/src/machines/<name>.generated.ts       its generated table (only generated files live there)
//   packages/tooling-sim/machines/<owner>/<name>.machine.json   staged until the owner unit exists
//   packages/tooling-sim/scenarios/*.json         cross-machine scenarios

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { MACHINE_SUFFIX } from "./machine.ts";

export const SIM_DIR = "packages/tooling-sim";
const UNIT_AREAS = ["packages", "apps"] as const;
export const GENERATED_SUFFIX = ".generated.ts";

export interface MachineFile {
  /** `<name>` of `<name>.machine.json`. */
  readonly name: string;
  readonly path: string;
  /** Relative to the workspace root, with `/`. */
  readonly rel: string;
  /** The owning unit's folder, for an owned file; absent for a staged one. */
  readonly unitDir?: string;
  /** The owner folder name, for a staged file. */
  readonly owner?: string;
}

export interface Workspace {
  readonly root: string;
  readonly machines: readonly MachineFile[];
  /** Files in the staging folder that are not inside an owner folder. */
  readonly unplaced: readonly string[];
  readonly scenarios: readonly string[];
}

const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();
const sorted = (dir: string): string[] => (isDir(dir) ? readdirSync(dir).sort() : []);

/** Relative to `root`, native separators shown as `/`; a backslash inside a name stays as it is on POSIX. */
export function relPath(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function machinesIn(root: string, dir: string, extra: { unitDir?: string; owner?: string }): MachineFile[] {
  return sorted(dir)
    .filter((file) => file.endsWith(MACHINE_SUFFIX))
    .map((file) => {
      const path = join(dir, file);
      return { name: file.slice(0, -MACHINE_SUFFIX.length), path, rel: relPath(root, path), ...extra };
    });
}

/** Every unit folder (`packages/*`, `apps/*`, and each folder with a charter in a package) except tooling-sim itself. */
export function unitDirs(root: string): string[] {
  return UNIT_AREAS.flatMap((area) => sorted(join(root, area)).map((name) => join(root, area, name)))
    .filter(isDir)
    .flatMap((dir) => [
      dir,
      ...sorted(dir)
        .map((name) => join(dir, name))
        .filter((inner) => existsSync(join(inner, "CHARTER.md"))),
    ])
    .filter((dir) => relPath(root, dir) !== SIM_DIR);
}

/** The name charters give a unit folder: its own, with the kind in front inside a package (`features/ship` is `feature-ship`). */
export function unitName(root: string, dir: string): string {
  const [, folder = "", inner] = relPath(root, dir).split("/");
  return inner === undefined ? folder : folder === "packs" ? inner : `${folder.replace(/s$/, "")}-${inner}`;
}

export function discover(root: string): Workspace {
  const owned = unitDirs(root).flatMap((unitDir) => machinesIn(root, join(unitDir, "machines"), { unitDir }));
  const stagingDir = join(root, SIM_DIR, "machines");
  const staged: MachineFile[] = [];
  const unplaced: string[] = [];
  for (const entry of sorted(stagingDir)) {
    const path = join(stagingDir, entry);
    if (isDir(path)) staged.push(...machinesIn(root, path, { owner: entry }));
    else if (entry !== ".gitkeep") unplaced.push(relPath(root, path));
  }
  const scenarioDir = join(root, SIM_DIR, "scenarios");
  const scenarios = sorted(scenarioDir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => join(scenarioDir, file));
  return { root, machines: [...owned, ...staged], unplaced, scenarios };
}

/** Generated files that exist now under a unit's `src/machines/`. */
export function existingGenerated(unitDir: string): string[] {
  const dir = join(unitDir, "src", "machines");
  return sorted(dir)
    .filter((file) => file.endsWith(GENERATED_SUFFIX))
    .map((file) => join(dir, file));
}

export function generatedPath(file: MachineFile & { unitDir: string }): string {
  return join(file.unitDir, "src", "machines", `${file.name}${GENERATED_SUFFIX}`);
}
