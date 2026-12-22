import { type CharterFrontMatter, contractId, declaredUnits, validCharters } from "./charter.ts";
import { dependencyResolver, dependencySource, devOnlyKind, type Finding, type Rule } from "./checks.ts";
import { staleFiles } from "./generate.ts";
import { PLATFORM, REGISTRY, readRegistry, registryRights } from "./registry.ts";
import { DEPENDENCY_FIELDS, type Kind, packagesOf, type Unit } from "./workspace.ts";

export { REGISTRY };

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));
const list = (items: Iterable<string>): string => [...items].sort().join(", ");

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
 * C2: generated files are fresh; each package.json matches the charters of the units it holds
 * (workspace dependencies = declared units, third-party = `external`, each unit's `exports` =
 * `entries`); `tables` match the registry; at most one charter declares `co_writes`, and it
 * matches the registry.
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
  const packages = packagesOf(units);
  const packageFor = dependencyResolver(root, packages);

  for (const pkg of packages) {
    const members = pkg.units.flatMap((unit) => {
      const charter = charters.get(unit.dir);
      return charter === undefined ? [] : [{ unit, charter }];
    });
    const [first] = members;
    if (first === undefined) continue;
    const kind = first.charter.kind;
    const manifest = `${pkg.dir}/package.json`;

    // Workspace dependencies against the declared units; third-party against `external`.
    const declared = new Set(members.flatMap(({ charter }) => declaredUnits(charter)));
    const externals = members.flatMap(({ charter }) => charter.external ?? []);
    const runtimeExternal = new Set(externals.filter((e) => e.dev !== true).map((e) => e.name));
    const devExternal = new Set(externals.filter((e) => e.dev === true).map((e) => e.name));
    const usedPackages = new Set<string>([pkg.dir]);
    const usedRuntime = new Set<string>();
    const usedDev = new Set<string>();
    for (const field of [...DEPENDENCY_FIELDS, "devDependencies"] as const) {
      const dev = field === "devDependencies";
      for (const [dependency, spec] of Object.entries(pkg.manifest[field] ?? {})) {
        // Resolve the spec first: the key alone never says what is installed.
        const source = dependencySource(dependency, spec);
        const local = packageFor(source, pkg.dir);
        const label = `${dependency}${spec === "workspace:*" ? "" : ` (${spec})`}`;
        if (!dev && NO_RUNTIME_DEPENDENCIES.has(kind)) {
          add(
            "undeclared-dep",
            manifest,
            `${field} lists ${label}, but a ${kind} unit has no runtime dependencies. Remove it`,
          );
          // Reported here, not again as a missing dependency.
          if (local === undefined && source.from === "registry") usedRuntime.add(source.name);
          continue;
        }
        if (local !== undefined) {
          // Dev-only units (testkit, tooling) serve tests and tools; C3 rules their imports.
          if (dev && devOnlyKind(local) !== undefined) continue;
          // Only a runtime dependency satisfies a runtime import.
          if (!dev) usedPackages.add(local.dir);
          if (!local.units.some((unit) => declared.has(unit.folder)))
            add(
              "undeclared-dep",
              manifest,
              `${field} lists ${label}, which resolves to ${local.units.length === 1 ? local.units[0]?.folder : local.dir}, a unit the charter does not import. Declare it in the charter's imports or remove it`,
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

    const claimed = new Set<string>();
    for (const { unit, charter } of members) {
      const charterFile = `${unit.dir}/CHARTER.md`;
      const inner = unit.dir.slice(pkg.dir.length + 1);
      for (const folder of declaredUnits(charter)) {
        const target = byFolder.get(folder);
        if (folder === unit.folder || (target !== undefined && usedPackages.has(target.pkg.dir))) continue;
        add(
          "missing-dep",
          charterFile,
          target === undefined
            ? `imports ${folder}, which is no workspace unit. Create the unit or drop the import`
            : `imports ${folder}, but package.json does not depend on ${target.pkg.manifest.name ?? folder}. Add it as "workspace:*" or drop the import`,
        );
      }
      for (const { name, dev } of charter.external ?? []) {
        if (dev !== true && !usedRuntime.has(name))
          add(
            "missing-dep",
            charterFile,
            `external lists ${name}, but package.json does not depend on it. Add it or drop it`,
          );
        // Another unit of the package may need at run time what this one needs only in tests.
        if (dev === true && !usedDev.has(name) && !(pkg.units.length > 1 && usedRuntime.has(name)))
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
        claimed.add(inner === "" ? path : path === "." ? `./${inner}` : `./${inner}${path.slice(1)}`);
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
    for (const path of pkg.manifest.exports ?? [])
      if (!claimed.has(path))
        add("extra-export", manifest, `exports "${path}", which names no unit of the package. Remove it`);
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

  const registry = readRegistry(root, findings);
  if (registry === "missing") {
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
  if (!registry) return findings;
  const rights = registryRights(registry, charters, findings);

  for (const { file, charter } of all) {
    const tables = charter.tables;
    if (charter.kind !== "feature" && tables !== undefined)
      add(
        "tables-drift",
        file,
        `a ${charter.kind} unit declares tables. Declare rights in the feature and delegate connector operations in the registry`,
      );
    if (charter.kind === "feature") {
      const allowed = rights.get(charter.name);
      const registered = allowed?.owns ?? [];
      const owns = tables?.owns ?? [];
      if (!sameSet(owns, registered))
        add(
          "tables-drift",
          file,
          `owns [${list(owns)}], but ${REGISTRY} gives ${charter.name} [${list(registered)}]. Make tables.owns match the registry`,
        );
      for (const right of ["reads", "appends"] as const) {
        const denied = (tables?.[right] ?? []).filter((name) => !allowed?.[right].has(name));
        if (denied.length > 0)
          add(
            "tables-drift",
            file,
            `${right} [${list(denied)}] without permission. Request only rights granted by ${REGISTRY}`,
          );
      }
    }
  }

  const expected = registry.co_writes;
  const [only] = coWriters;
  if (coWriters.length === 1 && only !== undefined) {
    const { activity, tables, owner } = only.coWrite;
    const feature = activity.split(".")[0];
    const foreign = tables.filter((t) => registry.tables[t]?.owner !== owner || registry.tables[t]?.scope !== "tenant");
    const implemented = [only.charter.activities, only.charter.host_activities]
      .flatMap((zone) => (zone === "none" ? [] : (zone?.implements ?? [])))
      .map(contractId);
    const contract = `${activity}.v1`;
    if (foreign.length > 0)
      add(
        "cowrite-table-drift",
        only.file,
        `co_writes [${list(foreign)}] for ${owner}, but ${REGISTRY} does not register them as tenant tables of ${owner}. Co-write only tenant tables the named owner owns`,
      );
    else if (implemented.some((id) => id.startsWith(`${activity}.`) && id !== contract))
      add(
        "cowrite-table-drift",
        only.file,
        `declares another version of ${activity}. Only ${contract} can receive the co-write`,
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
  if (coWriters.length === 0 && expected !== undefined)
    add(
      "cowrite-table-drift",
      REGISTRY,
      `records ${expected.activity} without its feature declaration. Declare the co-write in that feature's charter`,
    );
  return findings;
}
