import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { parse } from "yaml";

/** The unit kinds a charter may declare. */
export const KINDS = [
  "kernel",
  "contracts",
  "domain",
  "ports",
  "connector",
  "platform",
  "feature",
  "pack",
  "app",
  "tooling",
  "testkit",
] as const;
export type Kind = (typeof KINDS)[number];

/** Kinds that exist only for development and must never ship as a runtime dependency (C9). */
export const DEV_ONLY_KINDS: ReadonlySet<Kind> = new Set<Kind>(["tooling", "testkit"]);

/** The kind and name a unit's folder implies, or why it implies none. */
export type Placement = { ok: true; kind: Kind; name: string } | { ok: false; reason: string };

export interface PackageManifest {
  readonly name?: string;
  readonly sourceOnlyFixture?: boolean;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  /** The subpaths of `exports` (`"."` for a string or conditions-only value); absent when there is no `exports`. */
  readonly exports?: readonly string[];
  /** Every file an `exports` subpath can resolve to, under any condition, by subpath. */
  readonly exportTargets?: Readonly<Record<string, readonly string[]>>;
  /** The files an `exports` subpath does resolve to, for Node or the type checker, by subpath. */
  readonly reachedTargets?: Readonly<Record<string, readonly string[]>>;
}

/**
 * The `exports` conditions Node 26 resolves an `import` with by default, in the order its
 * documentation lists them; and the ones the type checker uses. Which branch wins is decided
 * by the order of the keys in the `exports` map, so a missing condition (`module-sync`, say)
 * would let a branch Node takes go unchecked.
 */
export const RUNTIME_CONDITIONS = ["node-addons", "node", "import", "module-sync", "default"];
export const TYPE_CONDITIONS = ["types", "import", "node", "default"];

/** The target strings of one `exports` value: a string, or nested conditions (arrays included). */
function targetsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(targetsOf);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(targetsOf);
  return [];
}

/** What one `exports` value resolves to under `conditions`: the first key that matches wins, as in Node. */
function resolveTarget(value: unknown, conditions: readonly string[]): string | null | undefined {
  if (typeof value === "string" || value === null) return value;
  if (Array.isArray(value)) return value.map((v) => resolveTarget(v, conditions)).find((v) => typeof v === "string");
  if (typeof value !== "object") return undefined;
  for (const [condition, target] of Object.entries(value)) {
    if (!conditions.includes(condition)) continue;
    const resolved = resolveTarget(target, conditions);
    if (resolved !== undefined) return resolved;
  }
  return undefined;
}

/** The files one `exports` value resolves to for Node or for the type checker. */
const reachedOf = (value: unknown): string[] =>
  [RUNTIME_CONDITIONS, TYPE_CONDITIONS]
    .map((conditions) => resolveTarget(value, conditions))
    .filter((target) => typeof target === "string");

/** One workspace package. */
export interface Unit {
  /** Path from the workspace root, with `/` separators, e.g. `packages/domain-work`. */
  readonly dir: string;
  /** The last path segment. */
  readonly folder: string;
  readonly placement: Placement;
  readonly manifest: PackageManifest;
}

const BARE: ReadonlySet<string> = new Set(["kernel", "contracts", "ports", "testkit"]);
const PREFIXED: ReadonlySet<string> = new Set(["domain", "connector", "platform", "feature", "pack", "tooling"]);

/** `apps/<name>` is an app; `packages/<prefix>-<name>` or a bare `packages/<kind>` carries its kind. */
export function placementOf(dir: string): Placement {
  const [area, folder, ...rest] = dir.split("/");
  if (folder === undefined || rest.length > 0)
    return { ok: false, reason: `${dir} is not apps/<name> or packages/<name>` };
  if (area === "apps") return { ok: true, kind: "app", name: folder };
  if (area !== "packages") return { ok: false, reason: `${dir} is outside apps/ and packages/` };
  if (BARE.has(folder)) return { ok: true, kind: folder as Kind, name: folder };
  const dash = folder.indexOf("-");
  const prefix = folder.slice(0, dash);
  if (dash > 0 && dash < folder.length - 1 && PREFIXED.has(prefix)) {
    return { ok: true, kind: prefix as Kind, name: folder.slice(dash + 1) };
  }
  return {
    ok: false,
    reason: `folder "${folder}" has no kind: use a prefix (${[...PREFIXED].join("-, ")}-) or a bare name (${[...BARE].join(", ")})`,
  };
}

export const DEPENDENCY_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"] as const;

/** Keeps the manifest fields the checks read, each checked for its shape. */
function readManifest(data: unknown): Result<PackageManifest, string> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return err("not a JSON object");
  const name: unknown = Reflect.get(data, "name");
  if (name !== undefined && typeof name !== "string") return err('"name" is not a string');
  const manifest: { -readonly [K in keyof PackageManifest]: PackageManifest[K] } = {};
  if (name !== undefined) manifest.name = name;
  if (Reflect.get(data, "sourceOnlyFixture") === true) manifest.sourceOnlyFixture = true;
  for (const field of [...DEPENDENCY_FIELDS, "devDependencies"] as const) {
    const value: unknown = Reflect.get(data, field);
    if (value === undefined) continue;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return err(`"${field}" is not an object`);
    const entries = Object.entries(value);
    if (!entries.every((pair): pair is [string, string] => typeof pair[1] === "string")) {
      return err(`"${field}" has a version that is not a string`);
    }
    manifest[field] = Object.fromEntries(entries);
  }
  const exports: unknown = Reflect.get(data, "exports");
  if (exports !== undefined) {
    if (typeof exports === "string") {
      manifest.exports = ["."];
      manifest.exportTargets = { ".": [exports] };
      manifest.reachedTargets = manifest.exportTargets;
    } else if (typeof exports === "object" && exports !== null && !Array.isArray(exports)) {
      // A null target excludes a subpath; it exports nothing.
      const keys = Object.entries(exports)
        .filter(([, target]) => target !== null)
        .map(([key]) => key);
      // Keys that are not subpaths are conditions ("import", "default"): the whole value is ".".
      // Subpath keys start with "."; otherwise the keys are conditions of the root export.
      if (Object.keys(exports).some((key) => key.startsWith("."))) {
        manifest.exports = keys;
        manifest.exportTargets = Object.fromEntries(keys.map((key) => [key, targetsOf(Reflect.get(exports, key))]));
        manifest.reachedTargets = Object.fromEntries(keys.map((key) => [key, reachedOf(Reflect.get(exports, key))]));
      } else {
        manifest.exports = keys.length > 0 ? ["."] : [];
        if (keys.length > 0) {
          manifest.exportTargets = { ".": targetsOf(exports) };
          manifest.reachedTargets = { ".": reachedOf(exports) };
        }
      }
    } else return err('"exports" is not a string or an object');
  }
  return ok(manifest);
}

/** The folders units live in (see `placementOf`). Dropping one from the workspace would hide its units from every check. */
const AREAS = ["apps", "packages"];

/** The `<dir>` of each `<dir>/*` pattern in pnpm-workspace.yaml. Any other form, or a missing area, is refused. */
export function workspaceAreas(root: string): Result<readonly string[], string> {
  const file = join(root, "pnpm-workspace.yaml");
  if (!existsSync(file)) return err(`no pnpm-workspace.yaml in ${root}`);
  const config: unknown = parse(readFileSync(file, "utf8"));
  const patterns: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "packages") : undefined;
  if (!Array.isArray(patterns)) return err("pnpm-workspace.yaml has no packages list");
  const areas: string[] = [];
  for (const pattern of patterns) {
    const area = typeof pattern === "string" ? /^([a-z0-9][a-z0-9_-]*)\/\*$/.exec(pattern)?.[1] : undefined;
    if (area === undefined)
      return err(`unsupported workspace pattern ${JSON.stringify(pattern)}: only <dir>/* is read`);
    areas.push(area);
  }
  const missing = AREAS.find((area) => !areas.includes(area));
  if (missing !== undefined)
    return err(`pnpm-workspace.yaml has no ${missing}/* pattern, so no check would see the units there. Add it`);
  return ok(areas);
}

/**
 * Lists the workspace packages the way pnpm does for `<dir>/*` patterns. Any other
 * pattern form is refused rather than guessed, so the checks never silently skip a package.
 */
export function discover(root: string): Result<readonly Unit[], string> {
  const areas = workspaceAreas(root);
  if (!areas.ok) return areas;

  const units: Unit[] = [];
  for (const area of areas.value) {
    const areaPath = join(root, area);
    if (!existsSync(areaPath)) continue;
    for (const entry of readdirSync(areaPath, { withFileTypes: true })) {
      const manifestPath = join(areaPath, entry.name, "package.json");
      const dir = `${area}/${entry.name}`;
      // Skipped as no folder, a linked unit would be seen by no check.
      if (entry.isSymbolicLink()) return err(`${dir} is a symlink; a unit is a real folder. Move the unit there`);
      if (!entry.isDirectory()) continue;
      if (!existsSync(manifestPath)) {
        // Left by another branch, an install or a build, a folder is no unit; one with a charter is.
        if (existsSync(join(areaPath, entry.name, "CHARTER.md")))
          return err(
            `${dir} has a CHARTER.md but no package.json, so no check would see it. Restore it, or remove both`,
          );
        continue;
      }
      const manifest = readManifest(JSON.parse(readFileSync(manifestPath, "utf8")));
      if (!manifest.ok) return err(`${dir}/package.json: ${manifest.error}`);
      units.push({ dir, folder: entry.name, placement: placementOf(dir), manifest: manifest.value });
    }
  }
  // Ordinal, not locale order, so output is the same on every machine.
  units.sort((a, b) => (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
  return ok(units);
}
