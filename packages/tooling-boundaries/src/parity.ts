import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { type CharterFrontMatter, type CoWrite, validCharters } from "./charter.ts";
import { dependencySource, dependencyUnit, type Finding, type Rule } from "./checks.ts";
import { staleFiles } from "./generate.ts";
import { DEPENDENCY_FIELDS, DEV_ONLY_KINDS, type Kind, type Unit } from "./workspace.ts";

/** The persistence registry, from the workspace root. `platform-db` owns it; C2 only reads it. */
export const REGISTRY = "packages/platform-db/schema/tables.yaml";

/** The owner the registry gives platform-appended tables. */
const PLATFORM = "platform";

interface Registry {
  /** Table name to its owning feature, or `platform`. */
  readonly owners: ReadonlyMap<string, string>;
  readonly coWrite?: Omit<CoWrite, "reason">;
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** Reads the fields C2 compares: `tables.<name>.owner` and the one `co_writes` entry. Any other shape throws. */
function readRegistry(path: string): Registry {
  const data: unknown = parse(readFileSync(path, "utf8"));
  const get = (from: unknown, key: string): unknown =>
    typeof from === "object" && from !== null ? Reflect.get(from, key) : undefined;
  const tables = get(data, "tables");
  if (typeof tables !== "object" || tables === null || Array.isArray(tables))
    throw new Error(`${REGISTRY}: "tables" must map each table to { owner }`);
  const owners = new Map<string, string>();
  for (const [table, entry] of Object.entries(tables)) {
    const owner = get(entry, "owner");
    if (typeof owner !== "string") throw new Error(`${REGISTRY}: table ${table} has no owner`);
    owners.set(table, owner);
  }
  const coWrite = get(data, "co_writes");
  if (coWrite === undefined) return { owners };
  const activity = get(coWrite, "activity");
  const coTables = get(coWrite, "tables");
  const owner = get(coWrite, "owner");
  if (typeof activity !== "string" || !isStrings(coTables) || typeof owner !== "string")
    throw new Error(`${REGISTRY}: "co_writes" must have activity, tables and owner`);
  return { owners, coWrite: { activity, tables: coTables, owner } };
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));
const list = (items: Iterable<string>): string => [...items].sort().join(", ");

/** Every workspace unit the charter names: `imports`, `domains`, `ports` and each zone's `imports`. */
function declaredUnits(charter: CharterFrontMatter): string[] {
  const zones = [charter.workflow, charter.activities, charter.host_activities, charter.api];
  const refs = [
    ...(charter.imports ?? []),
    ...(charter.domains ?? []),
    ...(charter.ports ?? []),
    ...zones.flatMap((zone) => (zone === undefined || zone === "none" ? [] : (zone.imports ?? []))),
  ];
  // `ports/worker-runtime` is an entry of the `ports` unit.
  return [...new Set(refs.map((ref) => ref.split("/")[0] ?? ref))];
}

/** The entries a charter without `entries` has: `"."` for the kinds whose package exports one root module. */
const DEFAULT_ENTRIES: Readonly<Record<Kind, readonly string[]>> = {
  kernel: ["."],
  domain: ["."],
  platform: ["."],
  connector: ["."],
  tooling: ["."],
  testkit: ["."],
  contracts: [],
  ports: [],
  feature: [],
  pack: [],
  app: [],
};

/** Kinds whose package has no runtime dependencies at all: ports are interfaces, packs are data. */
const NO_RUNTIME_DEPENDENCIES: ReadonlySet<Kind> = new Set<Kind>(["ports", "pack"]);

/** `"workflows"` and `"./workflows"` name the same entry. */
const entryPath = (entry: string): string => (entry === "." || entry.startsWith("./") ? entry : `./${entry}`);

/**
 * C2: generated files are fresh; each unit's package.json matches its charter (workspace
 * dependencies = declared units, third-party = `external`, `exports` = `entries`); `tables`
 * match the registry; at most one charter declares `co_writes`, and it matches the registry.
 */
export function checkParity(root: string, units: readonly Unit[]): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: Rule, file: string, detail: string): void => {
    findings.push({ check: "C2", rule, file, detail });
  };

  for (const { path, why } of staleFiles(root, units)) {
    add("generated-stale", path, `${why}; generated files are never edited by hand. Run boundaries generate`);
  }

  const charters = validCharters(root, units);
  const byFolder = new Map(units.map((u) => [u.folder, u]));
  const byName = new Map(units.flatMap((u) => (u.manifest.name === undefined ? [] : [[u.manifest.name, u] as const])));
  const byPath = new Map(units.map((u) => [resolve(root, u.dir), u] as const));

  for (const unit of units) {
    const charter = charters.get(unit.dir);
    if (charter === undefined) continue;
    const manifest = `${unit.dir}/package.json`;
    const charterFile = `${unit.dir}/CHARTER.md`;

    // Workspace dependencies against the declared units; third-party against `external`.
    const declared = declaredUnits(charter);
    const external = charter.external ?? [];
    const runtimeExternal = new Set(external.filter((e) => e.dev !== true).map((e) => e.name));
    const devExternal = new Set(external.filter((e) => e.dev === true).map((e) => e.name));
    const usedUnits = new Set<string>();
    const usedRuntime = new Set<string>();
    const usedDev = new Set<string>();
    for (const field of [...DEPENDENCY_FIELDS, "devDependencies"] as const) {
      const dev = field === "devDependencies";
      for (const [dependency, spec] of Object.entries(unit.manifest[field] ?? {})) {
        // Resolve the spec first: the key alone never says what is installed.
        const source = dependencySource(dependency, spec);
        const local = dependencyUnit(source, resolve(root, unit.dir), byName, byPath);
        const label = `${dependency}${spec === "workspace:*" ? "" : ` (${spec})`}`;
        if (!dev && NO_RUNTIME_DEPENDENCIES.has(charter.kind)) {
          add(
            "undeclared-dep",
            manifest,
            `${field} lists ${label}, but a ${charter.kind} unit has no runtime dependencies. Remove it`,
          );
          // Reported here, not again as a missing dependency.
          if (local === undefined && source.from === "registry") usedRuntime.add(source.name);
          continue;
        }
        if (local !== undefined) {
          // Dev-only units (testkit, tooling) serve tests and tools; C3 rules their imports.
          if (dev && local.placement.ok && DEV_ONLY_KINDS.has(local.placement.kind)) continue;
          // Only a runtime dependency satisfies a runtime import.
          if (!dev) usedUnits.add(local.folder);
          if (!declared.includes(local.folder))
            add(
              "undeclared-dep",
              manifest,
              `${field} lists ${label}, which resolves to ${local.folder}, a unit the charter does not import. Declare it in the charter's imports or remove it`,
            );
          continue;
        }
        if (source.from !== "registry") {
          add(
            "undeclared-dep",
            manifest,
            source.from === "other"
              ? `${field} lists ${label}, which is not a registry package, so no external verdict can name it. Depend on a registry version`
              : `${field} lists ${label}, which is no workspace unit. Remove it`,
          );
          continue;
        }
        const name = source.name;
        (dev ? usedDev : usedRuntime).add(name);
        if (!(dev ? devExternal : runtimeExternal).has(name))
          add(
            "undeclared-dep",
            manifest,
            `${field} lists ${name === dependency ? name : `${label}, which installs ${name},`} which the charter's external does not list${dev ? " with dev: true" : " as a runtime package"}. Declare it with a verdict and reason, or remove it`,
          );
      }
    }
    for (const folder of declared) {
      if (folder === unit.folder || usedUnits.has(folder)) continue;
      const target = byFolder.get(folder);
      add(
        "missing-dep",
        charterFile,
        target === undefined
          ? `imports ${folder}, which is no workspace unit. Create the unit or drop the import`
          : `imports ${folder}, but package.json does not depend on ${target.manifest.name ?? folder}. Add it as "workspace:*" or drop the import`,
      );
    }
    for (const name of runtimeExternal) {
      if (!usedRuntime.has(name))
        add(
          "missing-dep",
          charterFile,
          `external lists ${name}, but package.json does not depend on it. Add it or drop it`,
        );
    }
    for (const name of devExternal) {
      if (!usedDev.has(name))
        add(
          "missing-dep",
          charterFile,
          `external lists ${name} (dev), but devDependencies does not. Add it or drop it`,
        );
    }

    // `exports` against `entries`.
    const entries = (charter.entries ?? DEFAULT_ENTRIES[charter.kind]).map(entryPath);
    const exported = unit.manifest.exports ?? [];
    for (const path of exported) {
      if (!entries.includes(path))
        add(
          "extra-export",
          manifest,
          `exports "${path}", which is not among the charter's entries. Remove it, or add it to entries`,
        );
    }
    for (const path of entries) {
      if (!exported.includes(path))
        add(
          "missing-export",
          charterFile,
          `entries lists "${path}", which package.json does not export. Export it or drop it`,
        );
    }
  }

  findings.push(...checkTables(root, units, charters));
  return findings;
}

/** `tables` against the registry, and the single co-write. */
function checkTables(
  root: string,
  units: readonly Unit[],
  charters: ReadonlyMap<string, CharterFrontMatter>,
): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: Rule, file: string, detail: string): void => {
    findings.push({ check: "C2", rule, file, detail });
  };
  const all = units.flatMap((unit) => {
    const charter = charters.get(unit.dir);
    return charter === undefined ? [] : [{ file: `${unit.dir}/CHARTER.md`, charter }];
  });

  const coWriters = all.flatMap(({ file, charter }) => {
    const coWrite = charter.tables?.co_writes;
    return coWrite === undefined || coWrite === "none" ? [] : [{ file, charter, coWrite }];
  });
  if (coWriters.length > 1) {
    for (const { file } of coWriters)
      add(
        "second-cowrite",
        file,
        `declares co_writes, as do ${coWriters.length - 1} other charters (${list(coWriters.map((c) => c.file).filter((f) => f !== file))}); only one co-write exists. Remove all but the registry's exception`,
      );
  }

  // Checked before any early return: the name is reserved whether or not the registry exists yet.
  for (const { file, charter } of all) {
    if (charter.kind === "feature" && charter.name === PLATFORM)
      add(
        "tables-drift",
        file,
        `a feature may not be named ${PLATFORM}: the registry uses it for platform-appended tables. Rename the feature`,
      );
  }

  const path = join(root, REGISTRY);
  if (!existsSync(path)) {
    for (const { file, charter } of all) {
      if (charter.tables !== undefined)
        add(
          "registry-missing",
          file,
          `declares tables, but there is no ${REGISTRY} to check them against. Add the registry first`,
        );
    }
    return findings;
  }
  const registry = readRegistry(path);

  for (const { file, charter } of all) {
    const tables = charter.tables;
    if (charter.kind !== "feature" && (tables?.owns !== undefined || coWriters.some((c) => c.file === file)))
      add(
        "tables-drift",
        file,
        `a ${charter.kind} unit declares owns or co_writes, but only features own or co-write tables. Move them to the owning feature`,
      );
    if (charter.kind === "feature") {
      const registered = [...registry.owners].filter(([, owner]) => owner === charter.name).map(([t]) => t);
      const owns = tables?.owns ?? [];
      if (!sameSet(owns, registered))
        add(
          "tables-drift",
          file,
          `owns [${list(owns)}], but ${REGISTRY} gives ${charter.name} [${list(registered)}]. Make tables.owns match the registry`,
        );
    }
    const notPlatform = (tables?.appends ?? []).filter((t) => registry.owners.get(t) !== PLATFORM);
    if (notPlatform.length > 0)
      add(
        "tables-drift",
        file,
        `appends [${list(notPlatform)}], which ${REGISTRY} does not list as platform-appended. Append only to platform tables`,
      );
    const unknown = (tables?.reads ?? []).filter((t) => !registry.owners.has(t));
    if (unknown.length > 0)
      add(
        "tables-drift",
        file,
        `reads [${list(unknown)}], which ${REGISTRY} does not list. Read only registered tables`,
      );
  }

  const expected = registry.coWrite;
  const [only] = coWriters;
  if (coWriters.length === 1 && only !== undefined) {
    const { activity, tables, owner } = only.coWrite;
    const feature = activity.split(".")[0];
    const foreign = tables.filter((t) => registry.owners.get(t) !== owner);
    if (foreign.length > 0)
      add(
        "cowrite-table-drift",
        only.file,
        `co_writes [${list(foreign)}] for ${owner}, but ${REGISTRY} does not register them as owned by ${owner}. Co-write only tables the named owner owns`,
      );
    else if (feature !== only.charter.name)
      add(
        "cowrite-table-drift",
        only.file,
        `declares co_writes for ${activity}, an activity of ${feature}, not of ${only.charter.name}. Only the activity's own feature declares its co-write`,
      );
    else if (
      expected === undefined ||
      expected.activity !== activity ||
      expected.owner !== owner ||
      !sameSet(expected.tables, tables)
    )
      add(
        "cowrite-table-drift",
        only.file,
        expected === undefined
          ? `declares co_writes, but ${REGISTRY} records no co-write exception. Remove it`
          : `co_writes is ${activity} on [${list(tables)}] for ${owner}, but ${REGISTRY} records ${expected.activity} on [${list(expected.tables)}] for ${expected.owner}. Make them match`,
      );
  }
  // The registry's exception must be declared once its feature exists.
  const holder = expected?.activity.split(".")[0];
  if (coWriters.length === 0 && holder !== undefined) {
    const declaring = all.find(({ charter }) => charter.kind === "feature" && charter.name === holder);
    if (declaring !== undefined)
      add(
        "cowrite-table-drift",
        declaring.file,
        `${REGISTRY} records the co-write ${expected?.activity ?? ""}, but this charter does not declare it. Add tables.co_writes as the registry records it`,
      );
  }
  return findings;
}
