import { realpathSync } from "node:fs";
import {
  cruise,
  type ICruiseOptions,
  type ICruiseResult,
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

const isImportRule = (value: string): value is ImportRule => RULES.C3.some((rule) => rule === value);

/** Escapes text for a regular expression. Folder and package names come from the file system and package.json. */
const esc = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A third-party package, resolved (`…node_modules/<name>/…`) or not (the bare specifier). */
const pkg = (name: string): string => `(^|node_modules/)${esc(name)}(/|$)`;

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
  readonly forbidden: readonly IRegularForbiddenRuleType[];
}

/** Fixture trees hold deliberate violations; they are checked by the fixture runner, never as code. */
const EXCLUDE = "^packages/tooling-boundaries/fixtures/";

/** The dependency-cruiser options every C3 run uses. `node_modules` is never excluded, only not followed. */
const OPTIONS: ICruiseOptions = {
  tsPreCompilationDeps: true,
  doNotFollow: { path: "node_modules" },
  exclude: { path: EXCLUDE },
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
  const rules: IRegularForbiddenRuleType[] = [];
  const add = (name: string, from: IRegularForbiddenRuleType["from"], to: IRegularForbiddenRuleType["to"]): void => {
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
    { path: "^packages/domain-[^/]+/", pathNot: "^packages/$1/" },
  );
  add(
    "no-feature-to-feature",
    { path: "^packages/(feature-[^/]+)/" },
    { path: "^packages/feature-[^/]+/", pathNot: "^packages/$1/" },
  );
  add("no-feature-to-connector", { path: "^packages/feature-[^/]+/" }, { path: "^packages/connector-[^/]+/" });

  for (const { unit, charter } of ofKind("feature")) {
    const own = under(unit.dir);
    add(
      `workflow-zone-pure:${unit.folder}`,
      { path: `${own}src/workflows/` },
      {
        pathNot: [
          "^packages/kernel/",
          "^packages/contracts/",
          ...zoneDomains(charter.workflow).map((domain) => `^packages/${esc(domain)}/`),
          `${own}src/workflows/`,
          pkg("@temporalio/workflow"),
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
  add(
    "host-zone-no-db",
    { path: "^packages/feature-[^/]+/src/activities/host/" },
    { path: ["^packages/platform-db/", pkg("pg"), pkg("kysely")] },
  );
  add(
    "api-zone-no-temporal",
    { path: "^packages/feature-[^/]+/src/api/" },
    { path: ["^packages/platform-temporal/", "(^|node_modules/)@temporalio/"] },
  );

  const apps = ofKind("app");
  const servers = apps.filter(({ charter }) => charter.bin === undefined).map(({ unit }) => under(unit.dir));
  if (servers.length > 0) {
    add("app-not-to-domain", { path: servers }, { path: "^packages/domain-[^/]+/" });
    add("app-ports-type-only", { path: servers }, { path: "^packages/ports/", dependencyTypesNot: ["type-only"] });
  }
  const contracts = ofKind("contracts").flatMap(({ unit }) => targetFiles(unit, (key) => key === "./sdk"));
  for (const { unit } of apps.filter(({ charter }) => charter.bin !== undefined)) {
    add(
      `client-contracts-only:${unit.folder}`,
      { path: under(unit.dir) },
      {
        pathNot: [under(unit.dir), ...contracts, "(^|/)node_modules/", ...notOwnedByEntryRule],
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
      { path: "^packages/ports/src/", pathNot: "(^|/)conformance(/|\\.ts$)" },
      { pathNot: ["^packages/kernel/", "^packages/ports/", ...notOwnedByEntryRule], dependencyTypesNot: ["type-only"] },
    );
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
  add("entry-points-only:outside", { path: unitPath }, { path: "^\\.\\./" });

  for (const { unit } of charted) {
    const entries = targetFiles(unit);
    add(
      `tests-through-entry-points:${unit.folder}`,
      { path: `${under(unit.dir)}tests/` },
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
        "^packages/ports/src/",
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
    : `imports ${violation.to}`;
}

/** C3: cruises every unit folder with the rules the charters give. Zero modules cruised means it could not run. */
export async function checkImports(root: string, units: readonly Unit[]): Promise<Finding[]> {
  const config = depcruiseConfig(units, validCharters(root, units));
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
  return output.summary.violations.map((violation): Finding => {
    const name = violation.rule.name.split(":")[0] ?? "";
    if (!isImportRule(name)) throw new Error(`dependency-cruiser reported an unknown rule ${violation.rule.name}`);
    return { check: "C3", rule: name, file: violation.from, detail: `${describe(violation)}. ${FIX[name]}` };
  });
}

function isCruiseResult(value: unknown): value is ICruiseResult {
  if (typeof value !== "object" || value === null) return false;
  const summary: unknown = Reflect.get(value, "summary");
  return typeof summary === "object" && summary !== null && Array.isArray(Reflect.get(summary, "violations"));
}
