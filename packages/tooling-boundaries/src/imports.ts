import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  cruise,
  type ICruiseOptions,
  type ICruiseResult,
  type IForbiddenRuleType,
  type IReachabilityForbiddenRuleType,
  type IRegularForbiddenRuleType,
  type IViolation,
} from "dependency-cruiser";
import { type CharterFrontMatter, validCharters } from "./charter.ts";
import { dependencySource, type Finding, RULES } from "./checks.ts";
import { DEPENDENCY_FIELDS, type Unit } from "./workspace.ts";

/**
 * Check C3: the import rules of the matrix, generated from the charters and run by
 * dependency-cruiser. Each generated rule is named `<rule>` or `<rule>:<variant>`; a
 * finding carries the part before the colon. Rules match on paths only: workspace edges
 * resolve through symlinks to `packages/...`, third-party ones to `node_modules/...`, and an
 * import that cannot be resolved keeps its specifier as its path.
 */

type ImportRule = (typeof RULES.C3)[number];

/** What each rule's finding says after the import itself: why it is wrong and how to fix it. */
const FIX: Record<ImportRule, string> = {
  "no-domain-to-domain": "A domain never imports another domain, type-only included. Compose them in a feature",
  "no-feature-to-feature":
    "A feature never imports another feature, type-only included. Coordinate through a declared contract",
  "no-feature-to-connector":
    "A feature never imports a connector. Take the port from the ConnectorResolver its app passes",
  "workflow-zone-pure":
    "A workflow zone imports only kernel, contracts, the domains its charter's workflow.imports lists, and @temporalio/workflow. Move the code to an activity",
  "workflow-not-own-activities": "A workflow never imports activities. Call them through the generated calls",
  "host-zone-no-db":
    "Host activities never reach the database (platform-db, kysely, pg). Do the write in a control activity",
  "api-zone-no-temporal":
    "An api zone never drives Temporal (platform-temporal, @temporalio/*). Record a receipt and dispatch through the outbox",
  "app-not-to-domain": "A server app never imports a domain. Register the feature entry points that use it",
  "app-ports-type-only": "A server app imports ports type-only. Use import type",
  "client-contracts-only": "A client app imports only the contracts SDK entry and UI libraries",
  "connector-own-port-only": "A connector imports only the port it implements (implements_port)",
  "ports-no-runtime": "Ports have no runtime imports besides kernel; contracts and others type-only",
  "entry-points-only":
    "Import another unit only by its package name and an exported entry, after declaring it in the charter and package.json",
  "tests-through-entry-points": "Tests import their unit through its entry points like any caller",
  "cowrite-type-confined": "The co-write transaction type is imported only by the co-write activity's own file",
  "sql-tag-in-platform-db-only":
    "Only platform-db imports kysely at runtime (the sql tag). Use import type, or a platform-db function",
  "no-circular": "Break the cycle",
};

/** Conformance suites inside the ports unit: a `conformance.ts` file or a `conformance/` folder. */
const CONFORMANCE = "^packages/ports/src/(|.*/)conformance(/|\\.ts$)";

const isImportRule = (value: string): value is ImportRule => RULES.C3.some((rule) => rule === value);

/** Escapes text for a regular expression. Folder and package names come from the file system and package.json. */
const esc = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where installed packages resolve: the root `node_modules`, or pnpm's store inside it. */
const INSTALLED = "^node_modules/";

/**
 * A third-party package, resolved (in the root `node_modules` or pnpm's store there) or not
 * (the bare specifier). Separate patterns: dependency-cruiser refuses nested quantifiers.
 */
const pkg = (name: string): string[] => [
  `^node_modules/${esc(name)}(/|$)`,
  `^node_modules/\\.pnpm/[^/]+/node_modules/${esc(name)}(/|$)`,
  `^${esc(name)}(/|$)`,
];

/** A unit's folder, as a path prefix. */
const under = (dir: string): string => `^${esc(dir)}/`;

/** An exported file of a unit, as an exact path. */
const file = (dir: string, target: string): string => `^${esc(`${dir}/${target.replace(/^\.\//, "")}`)}$`;

/** The files a unit's `exports` subpaths point at. `*` patterns match within the pattern. */
function targetFiles(unit: Unit, subpath?: (key: string) => boolean): string[] {
  const targets = unit.manifest.exportTargets ?? {};
  return Object.entries(targets)
    .filter(([key]) => subpath === undefined || subpath(key))
    .flatMap(([, files]) => files)
    .filter((target) => target.startsWith("./"))
    .map((target) => file(unit.dir, target).replaceAll("\\*", ".+"));
}

/** camelCase to kebab-case: `commitTurn` → `commit-turn`. */
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The units with a valid charter, each with it. */
interface Charted {
  readonly unit: Unit;
  readonly charter: CharterFrontMatter;
}

/** The domains a zone's charter list names (`domain-*` entries). */
function zoneDomains(zone: CharterFrontMatter["workflow"]): string[] {
  if (zone === undefined || zone === "none") return [];
  return (zone.imports ?? []).filter((ref) => ref.startsWith("domain-"));
}

/** The generated dependency-cruiser configuration: options and one forbidden rule per rule or variant. */
export interface DepcruiseConfig {
  readonly options: ICruiseOptions;
  readonly forbidden: readonly IForbiddenRuleType[];
}

/**
 * Fixture trees hold deliberate violations; the fixture runner checks them, never as code.
 * They are not followed rather than excluded, so an import into them still shows (and fails).
 */
const FIXTURE_TREES = "^packages/tooling-boundaries/fixtures/";

/** The dependency-cruiser options every C3 run uses. Nothing is excluded; `node_modules` is only not followed. */
const OPTIONS: ICruiseOptions = {
  tsPreCompilationDeps: true,
  doNotFollow: { path: ["node_modules", FIXTURE_TREES] },
  enhancedResolveOptions: {
    exportsFields: ["exports"],
    conditionNames: ["import", "types", "node", "default"],
    extensions: [".ts", ".mts", ".js", ".mjs", ".json"],
  },
};

/** The rules for the workspace, from its units' charters and manifests. */
export function depcruiseConfig(
  units: readonly Unit[],
  charters: ReadonlyMap<string, CharterFrontMatter>,
): DepcruiseConfig {
  const charted: Charted[] = units.flatMap((unit) => {
    const charter = charters.get(unit.dir);
    return charter === undefined ? [] : [{ unit, charter }];
  });
  const ofKind = (kind: CharterFrontMatter["kind"]): Charted[] => charted.filter((c) => c.charter.kind === kind);
  const rules: IForbiddenRuleType[] = [];
  const add = (name: string, from: IRegularForbiddenRuleType["from"], to: IRegularForbiddenRuleType["to"]): void => {
    rules.push({ name, severity: "error", from, to });
  };
  const reach = (
    name: string,
    from: IReachabilityForbiddenRuleType["from"],
    to: IReachabilityForbiddenRuleType["to"],
  ): void => {
    rules.push({ name, severity: "error", from, to });
  };

  // An unresolved import of a workspace package or a path belongs to entry-points-only; the
  // allowlist rules below leave it out, so each such import breaks one rule.
  const names = charted.flatMap(({ unit }) => (unit.manifest.name === undefined ? [] : [unit.manifest.name]));
  const workspaceSpecifier = names.length === 0 ? [] : [`^(${names.map(esc).join("|")})(/|$)`];
  const pathSpecifier = "^(\\.|/)";
  const notOwnedByEntryRule = [pathSpecifier, ...workspaceSpecifier];

  add(
    "no-domain-to-domain",
    { path: "^packages/(domain-[^/]+)/" },
    { path: "^packages/domain-[^/]+/", pathNot: "^packages/$1/", dependencyTypesNot: ["local"] },
  );
  add(
    "no-feature-to-feature",
    { path: "^packages/(feature-[^/]+)/" },
    { path: "^packages/feature-[^/]+/", pathNot: "^packages/$1/", dependencyTypesNot: ["local"] },
  );
  add(
    "no-feature-to-connector",
    { path: "^packages/feature-[^/]+/" },
    { path: "^packages/connector-[^/]+/", dependencyTypesNot: ["local"] },
  );

  const contractsUnits = ofKind("contracts");
  const contractsTemporal = contractsUnits.flatMap(({ unit }) => targetFiles(unit, (key) => key === "./temporal"));
  const contractsRoot = contractsUnits.flatMap(({ unit }) => targetFiles(unit, (key) => key === "."));
  for (const { unit, charter } of ofKind("feature")) {
    const own = under(unit.dir);
    if (contractsRoot.length > 0)
      add(
        `workflow-zone-pure:${unit.folder}:contracts-types`,
        { path: `${own}src/workflows/` },
        { path: contractsRoot, dependencyTypesNot: ["type-only"] },
      );
    add(
      `workflow-zone-pure:${unit.folder}`,
      { path: `${own}src/workflows/` },
      {
        pathNot: [
          "^packages/kernel/",
          // contracts: `./temporal` at run time, `.` type-only (the rule above).
          ...contractsTemporal,
          ...contractsRoot,
          ...zoneDomains(charter.workflow).map((domain) => `^packages/${esc(domain)}/`),
          `${own}src/workflows/`,
          ...pkg("@temporalio/workflow"),
          // Reported by their own rules.
          `${own}src/activities/`,
          `^packages/feature-(?!${esc(unit.folder.slice("feature-".length))}/)[^/]+/`,
          "^packages/connector-[^/]+/",
          ...notOwnedByEntryRule,
        ],
      },
    );
  }
  add(
    "workflow-not-own-activities",
    { path: "^packages/(feature-[^/]+)/src/workflows/" },
    { path: "^packages/$1/src/activities/" },
  );
  // Reachability, not direct imports only: a zone may not get there through its unit's
  // other files (host code importing the control activities, which use the database).
  reach(
    "host-zone-no-db",
    { path: "^packages/feature-[^/]+/src/activities/host/" },
    { path: ["^packages/platform-db/", ...pkg("pg"), ...pkg("kysely")], reachable: true },
  );
  reach(
    "api-zone-no-temporal",
    { path: "^packages/feature-[^/]+/src/api/" },
    {
      path: [
        "^packages/platform-temporal/",
        "^node_modules/@temporalio/",
        "^node_modules/\\.pnpm/[^/]+/node_modules/@temporalio/",
        "^@temporalio/",
      ],
      reachable: true,
    },
  );

  const apps = ofKind("app");
  const servers = apps.filter(({ charter }) => charter.bin === undefined).map(({ unit }) => under(unit.dir));
  if (servers.length > 0) {
    add("app-not-to-domain", { path: servers }, { path: "^packages/domain-[^/]+/", dependencyTypesNot: ["local"] });
    add(
      "app-ports-type-only",
      { path: servers },
      { path: "^packages/ports/", dependencyTypesNot: ["type-only", "local"] },
    );
  }
  const contracts = ofKind("contracts").flatMap(({ unit }) => targetFiles(unit, (key) => key === "./sdk"));
  for (const { unit } of apps.filter(({ charter }) => charter.bin !== undefined)) {
    add(
      `client-contracts-only:${unit.folder}`,
      { path: under(unit.dir) },
      {
        pathNot: [under(unit.dir), ...contracts, INSTALLED, ...notOwnedByEntryRule],
        dependencyTypesNot: ["core"],
      },
    );
  }

  const ports = ofKind("ports");
  for (const { unit, charter } of ofKind("connector")) {
    const port = (charter.implements_port ?? "").replace(/^ports\//, "");
    const own = ports.flatMap((p) => targetFiles(p.unit, (key) => key === `./${port}` || key.startsWith(`./${port}/`)));
    add(
      `connector-own-port-only:${unit.folder}`,
      { path: under(unit.dir) },
      own.length === 0 ? { path: "^packages/ports/" } : { path: "^packages/ports/", pathNot: own },
    );
  }
  if (ports.length > 0) {
    add(
      "ports-no-runtime",
      // Conformance suites are dev-only test code.
      { path: "^packages/ports/src/", pathNot: CONFORMANCE },
      { pathNot: ["^packages/kernel/", "^packages/ports/", ...notOwnedByEntryRule], dependencyTypesNot: ["type-only"] },
    );
    // A port never ships code through a conformance file.
    add("ports-no-runtime:conformance", { path: "^packages/ports/src/", pathNot: CONFORMANCE }, { path: CONFORMANCE });
  }

  const unitPath = "^((packages|apps)/[^/]+)/";
  // Every import a unit makes must resolve, except of the third-party packages it declares
  // (installed in the repo, not in fixture trees). An alias, a `#` import or a TypeScript
  // path mapping that only the type checker follows is reported here too.
  for (const { unit } of charted) {
    const declared = [...DEPENDENCY_FIELDS, "devDependencies" as const].flatMap((field) =>
      Object.entries(unit.manifest[field] ?? {}).flatMap(([key, spec]) =>
        dependencySource(key, spec).from === "registry" ? [`^${esc(key)}(/|$)`] : [],
      ),
    );
    add(
      `entry-points-only:unresolved:${unit.folder}`,
      { path: under(unit.dir) },
      declared.length === 0 ? { couldNotResolve: true } : { couldNotResolve: true, pathNot: declared },
    );
  }
  add(
    "entry-points-only:relative",
    { path: unitPath },
    { path: "^(packages|apps)/", pathNot: "^$1/", dependencyTypes: ["local"] },
  );
  // Code outside every unit (a shared folder at the root, a path outside the workspace)
  // would carry imports past every rule; so would a package folder inside a unit.
  add(
    "entry-points-only:outside",
    { path: unitPath },
    {
      pathNot: ["^(packages|apps)/[^/]+/", INSTALLED],
      couldNotResolve: false,
      dependencyTypesNot: ["core"],
    },
  );
  add("entry-points-only:nested-modules", { path: unitPath }, { path: "^(packages|apps)/[^/]+/(|.*/)node_modules/" });
  add("entry-points-only:fixtures", { path: unitPath, pathNot: FIXTURE_TREES }, { path: FIXTURE_TREES });
  // createRequire loads modules by a string the import graph never sees.
  add(
    "entry-points-only:create-require",
    { path: ["^packages/(domain|feature|connector|platform)-[^/]+/", "^apps/"] },
    { path: "^(node:)?module$" },
  );

  for (const { unit } of charted) {
    const entries = targetFiles(unit);
    add(
      `tests-through-entry-points:${unit.folder}`,
      // A tests folder, or a test file anywhere in the unit.
      {
        path: [
          `${under(unit.dir)}(|.*/)(tests?|__tests__)/`,
          `${under(unit.dir)}(|.*/)[^/]+\\.(test|spec)\\.[cm]?[jt]s$`,
        ],
      },
      entries.length === 0 ? { path: `${under(unit.dir)}src/` } : { path: `${under(unit.dir)}src/`, pathNot: entries },
    );
  }

  for (const { charter } of ofKind("feature")) {
    const coWrite = charter.tables?.co_writes;
    if (coWrite === undefined || coWrite === "none") continue;
    const [feature, method] = coWrite.activity.split(".");
    if (feature === undefined || method === undefined) continue;
    const dir = `packages/feature-${feature}`;
    add(
      "cowrite-type-confined",
      { pathNot: file(dir, `src/activities/${kebab(method)}.ts`) },
      { path: file(dir, `src/generated/${kebab(method)}-tx.ts`) },
    );
  }

  add(
    "sql-tag-in-platform-db-only",
    // Workflow, host and ports code is held to stricter rules above.
    {
      pathNot: [
        "^packages/platform-db/",
        "^packages/feature-[^/]+/src/(workflows|activities/host)/",
        `^packages/ports/src/(?!(|.*/)conformance(/|\\.ts$))`,
      ],
    },
    { path: pkg("kysely"), dependencyTypesNot: ["type-only"] },
  );
  // A cycle with a type-only step changes nothing at run time; one of runtime imports does.
  add(
    "no-circular",
    { path: unitPath },
    { circular: true, dependencyTypesNot: ["type-only"], viaOnly: { dependencyTypesNot: ["type-only"] } },
  );

  return { options: OPTIONS, forbidden: rules };
}

/** `imports <to>` for one violation, or the cycle for a circular one. */
function describe(violation: IViolation): string {
  const cycle = violation.cycle?.map((step) => step.name);
  return cycle !== undefined && cycle.length > 0
    ? `is in an import cycle: ${[violation.from, ...cycle].join(" → ")}`
    : violation.via !== undefined && violation.via.length > 0
      ? `reaches ${violation.to} through ${violation.via.map((step) => step.name).join(" → ")}`
      : `imports ${violation.to}`;
}

/** The folder each feature zone's files live in: the zone rules match these paths. */
const ZONE_FOLDERS: Readonly<Record<string, string>> = {
  "./workflows": "./src/workflows/",
  "./activities": "./src/activities/",
  "./activities/host": "./src/activities/host/",
  "./api": "./src/api/",
};

/**
 * The checks dependency-cruiser cannot make: a feature's zone entries point into their
 * zone's folder (or a zone rule would never see the code), and the co-write activity's file
 * does not pass its transaction type on (or any file could reach it through that one).
 */
function checkSources(
  root: string,
  units: readonly Unit[],
  charters: ReadonlyMap<string, CharterFrontMatter>,
): Finding[] {
  const findings: Finding[] = [];
  for (const unit of units) {
    if (charters.get(unit.dir)?.kind !== "feature") continue;
    for (const [key, targets] of Object.entries(unit.manifest.exportTargets ?? {})) {
      const folder = ZONE_FOLDERS[key];
      const outside = targets.filter((t) => folder === undefined || !t.startsWith(folder) || t.includes(".."));
      for (const target of outside)
        findings.push({
          check: "C3",
          rule: "entry-points-only",
          file: `${unit.dir}/package.json`,
          detail: `exports "${key}" as ${target}, outside ${folder ?? "any zone folder"}. Point each zone entry into its zone's folder, so the zone rules see its code`,
        });
    }
  }
  for (const charter of charters.values()) {
    const coWrite = charter.kind === "feature" ? charter.tables?.co_writes : undefined;
    if (coWrite === undefined || coWrite === "none") continue;
    const [feature, method] = coWrite.activity.split(".");
    if (feature === undefined || method === undefined) continue;
    const path = `packages/feature-${feature}/src/activities/${kebab(method)}.ts`;
    if (!existsSync(join(root, path))) continue;
    // Only plain declarations may be exported: no types, no re-exports, no export lists.
    if (/^\s*export\s+(type\b|interface\b|\*|\{|default\s+\w+\s*;)/m.test(readFileSync(join(root, path), "utf8")))
      findings.push({
        check: "C3",
        rule: "cowrite-type-confined",
        file: path,
        detail: `exports a type, a list or a re-export, which could pass the co-write transaction type on. ${FIX["cowrite-type-confined"]}; export only the activity`,
      });
  }
  return findings;
}

/** C3: cruises every unit folder with the rules the charters give. Zero modules cruised means it could not run. */
export async function checkImports(root: string, units: readonly Unit[]): Promise<Finding[]> {
  const charters = validCharters(root, units);
  const config = depcruiseConfig(units, charters);
  // Module paths are reported relative to the base folder, with symlinks resolved.
  const base = realpathSync(root);
  const result = await cruise(
    units.map((unit) => unit.dir),
    {
      ...config.options,
      baseDir: base,
      validate: true,
      ruleSet: { forbidden: [...config.forbidden] },
      outputType: "json",
    },
  );
  const output: unknown = typeof result.output === "string" ? JSON.parse(result.output) : result.output;
  if (!isCruiseResult(output)) throw new Error("dependency-cruiser returned no result");
  if (output.summary.totalCruised === 0) throw new Error("dependency-cruiser cruised 0 modules");
  const imports = output.summary.violations.map((violation): Finding => {
    const name = violation.rule.name.split(":")[0] ?? "";
    if (!isImportRule(name)) throw new Error(`dependency-cruiser reported an unknown rule ${violation.rule.name}`);
    return { check: "C3", rule: name, file: violation.from, detail: `${describe(violation)}. ${FIX[name]}` };
  });
  return [...imports, ...checkSources(root, units, charters)];
}

function isCruiseResult(value: unknown): value is ICruiseResult {
  if (typeof value !== "object" || value === null) return false;
  const summary: unknown = Reflect.get(value, "summary");
  return (
    typeof summary === "object" &&
    summary !== null &&
    Array.isArray(Reflect.get(summary, "violations")) &&
    typeof Reflect.get(summary, "totalCruised") === "number"
  );
}
