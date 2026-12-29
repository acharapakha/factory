import { realpathSync } from "node:fs";
import type {
  ICruiseOptions,
  ICruiseResult,
  IForbiddenRuleType,
  IRegularForbiddenRuleType,
  IViolation,
} from "dependency-cruiser";
import { type CharterFrontMatter, validCharters } from "./charter.ts";
import { type Finding, RULES } from "./checks.ts";
import { checkGraph, edgesOf, runtimeImported } from "./import-graph.ts";
import { type Compiler, checkSources } from "./import-sources.ts";
import { packagesOf, RUNTIME_CONDITIONS, TYPE_CONDITIONS, type Unit } from "./workspace.ts";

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
  "client-contracts-only":
    "A client app may import only the SDK, words and charter-declared HTTP operation metadata from the workspace",
  "connector-own-port-only": "A connector imports only the port it implements (implements_port)",
  "ports-no-runtime": "Ports have no runtime imports besides kernel; contracts and others type-only",
  "entry-points-only":
    "Import another unit only by its package name and an exported entry, after declaring it in the charter and package.json",
  "tests-through-entry-points": "Tests import their unit through its entry points like any caller",
  "cowrite-type-confined": "The co-write transaction type is imported only by the co-write activity's own file",
  "sql-tag-in-platform-db-only":
    "Only platform-db imports kysely at runtime (the sql tag). Use import type, or a platform-db function",
  "no-circular": "Break the cycle",
  "inline-type-import":
    "Write import type { … }: a declaration with no name, or only inline types, still loads its module",
  "import-matrix":
    "Each kind and feature zone imports only what the import matrix allows (see tooling-boundaries' charter). Move the code, or compose the units in a feature or app",
  "undeclared-import": "Declare it in the charter of the unit that imports it",
};

/** A unit's folder of each kind: one folder of the kind's package. */
const KERNEL = "packages/contracts/kernel";
const DOMAIN = "packages/domain/[^/]+";
const FEATURE = "packages/features/[^/]+";
const CONNECTOR = "packages/connectors/[^/]+";

/** Conformance suites inside the ports unit: a `conformance.ts` file or a `conformance/` folder. */
const CONFORMANCE = "^packages/ports/src/(|.*/)conformance(/|\\.ts$)";

/** The one proof that may import private files, and those files. The code they hold has no entry on purpose. */
const PRIVATE_PROOF = "^packages/platform-db/tests/postgres\\.ts$";
const PROVED = "^packages/platform-db/src/(admin|bindings|statements)\\.ts$";

/**
 * What a unit's own tests may import: its entries. An app exports nothing, so its tests take its bindings, where the
 * dependencies come in as parameters. Otherwise they could reach an app only as a started program.
 */
const openToTests = (unit: Unit): string[] => [
  ...targetFiles(unit),
  ...(unit.dir.startsWith("apps/") ? [`${under(unit.dir)}src/bindings/`] : []),
];

/** The `tests-through-entry-points` allowance, for the files a test reaches through helpers. */
function testMayImport(unit: Unit, test: string, target: string): boolean {
  if (new RegExp(PRIVATE_PROOF).test(test) && new RegExp(PROVED).test(target)) return true;
  return openToTests(unit).some((entry) => new RegExp(entry).test(target));
}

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

/**
 * The files a unit's `exports` subpaths resolve to. Rules exempt these, so a target no
 * resolver takes is left out, and `*` is a wildcard only where the subpath has one, as in Node.
 */
function targetFiles(unit: Unit, subpath?: (key: string) => boolean): string[] {
  const targets = unit.manifest.reachedTargets ?? {};
  return Object.entries(targets)
    .filter(([key]) => subpath === undefined || subpath(key))
    .flatMap(([key, files]) =>
      files
        .filter((target) => target.startsWith("./"))
        .map((target) => (key.includes("*") ? file(unit.dir, target).replaceAll("\\*", ".+") : file(unit.dir, target))),
    );
}

/** camelCase to kebab-case: `commitTurn` → `commit-turn`. */
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The units with a valid charter, each with it. */
interface Charted {
  readonly unit: Unit;
  readonly charter: CharterFrontMatter;
}

/** The units a zone's charter list names. */
function zoneImports(zone: CharterFrontMatter["workflow"]): readonly string[] {
  return zone === undefined || zone === "none" ? [] : (zone.imports ?? []);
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
const FIXTURE_TREES = "^packages/tooling/boundaries/fixtures/";

/** The dependency-cruiser options every C3 run uses. Nothing is excluded; `node_modules` is only not followed. */
const OPTIONS: ICruiseOptions = {
  tsPreCompilationDeps: true,
  // Whole path segments only: `node_modules_helper.ts` is code, and followed.
  doNotFollow: { path: ["(^|/)node_modules/", FIXTURE_TREES] },
  enhancedResolveOptions: {
    exportsFields: ["exports"],
    // What Node loads. The type checker's view (`types` first) is cruised as well, by checkImports.
    conditionNames: RUNTIME_CONDITIONS,
    extensions: [".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".json"],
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

  // An unresolved import of a workspace package or a path belongs to entry-points-only; the
  // allowlist rules below leave it out, so each such import breaks one rule.
  const names = packagesOf(units).flatMap(({ manifest }) => (manifest.name === undefined ? [] : [manifest.name]));
  const workspaceSpecifier = names.length === 0 ? [] : [`^(${names.map(esc).join("|")})(/|$)`];
  const pathSpecifier = "^(\\.|/)";
  const notOwnedByEntryRule = [pathSpecifier, ...workspaceSpecifier];

  add(
    "no-domain-to-domain",
    { path: `^(${DOMAIN})/` },
    { path: `^${DOMAIN}/`, pathNot: "^$1/", dependencyTypesNot: ["local"] },
  );
  add(
    "no-feature-to-feature",
    { path: `^(${FEATURE})/` },
    { path: `^${FEATURE}/`, pathNot: "^$1/", dependencyTypesNot: ["local"] },
  );
  add("no-feature-to-connector", { path: `^${FEATURE}/` }, { path: `^${CONNECTOR}/`, dependencyTypesNot: ["local"] });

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
          `^${KERNEL}/`,
          // contracts: `./temporal` at run time, `.` type-only (the rule above).
          ...contractsTemporal,
          ...contractsRoot,
          ...ofKind("domain")
            .filter((domain) => zoneImports(charter.workflow).includes(domain.unit.folder))
            .map((domain) => under(domain.unit.dir)),
          `${own}src/workflows/`,
          ...pkg("@temporalio/workflow"),
          // Reported by their own rules.
          `${own}src/activities/`,
          `^(?!${esc(unit.dir)}/)${FEATURE}/`,
          `^${CONNECTOR}/`,
          ...notOwnedByEntryRule,
        ],
      },
    );
  }
  add("workflow-not-own-activities", { path: `^(${FEATURE})/src/workflows/` }, { path: "^$1/src/activities/" });
  // Direct imports here; the files of the feature a zone reaches are held to the same rule
  // by the graph walk (import-graph.ts).
  add(
    "host-zone-no-db",
    { path: `^${FEATURE}/src/activities/host/` },
    { path: ["^packages/platform-db/", ...pkg("pg"), ...pkg("kysely")] },
  );
  add(
    "api-zone-no-temporal",
    { path: `^${FEATURE}/src/api/` },
    {
      path: [
        "^packages/platform/temporal/",
        "^node_modules/@temporalio/",
        "^node_modules/\\.pnpm/[^/]+/node_modules/@temporalio/",
        "^@temporalio/",
      ],
    },
  );

  const apps = ofKind("app");
  const servers = apps.filter(({ charter }) => charter.bin === undefined).map(({ unit }) => under(unit.dir));
  if (servers.length > 0) {
    add("app-not-to-domain", { path: servers }, { path: `^${DOMAIN}/`, dependencyTypesNot: ["local"] });
    add(
      "app-ports-type-only",
      { path: servers },
      { path: "^packages/ports/", dependencyTypesNot: ["type-only", "local"] },
    );
  }
  const contracts = ofKind("contracts");
  for (const { unit, charter } of apps.filter(({ charter }) => charter.bin !== undefined)) {
    const allowsOperations = charter.imports?.includes("contracts/operations") ?? false;
    const entries = contracts.flatMap(({ unit }) =>
      targetFiles(unit, (key) => key === "./sdk" || key === "./words" || (key === "./operations" && allowsOperations)),
    );
    const client = under(unit.dir);
    const tests = [
      `${client}(tests?|__tests__)/`,
      `${client}.*/(tests?|__tests__)/`,
      `${client}.*\\.(test|spec)\\.[cm]?[jt]sx?$`,
    ];
    const targets = [client, ...entries, INSTALLED, ...notOwnedByEntryRule];
    const testkits = ofKind("testkit").map(({ unit }) => under(unit.dir));
    add(
      `client-contracts-only:${unit.folder}:production`,
      { path: client, pathNot: tests },
      { pathNot: targets, dependencyTypesNot: ["core"] },
    );
    add(
      `client-contracts-only:${unit.folder}:tests`,
      { path: tests },
      { pathNot: [...targets, ...testkits], dependencyTypesNot: ["core"] },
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
      { pathNot: [`^${KERNEL}/`, "^packages/ports/", ...notOwnedByEntryRule], dependencyTypesNot: ["type-only"] },
    );
    // A port never ships code through a conformance file.
    add("ports-no-runtime:conformance", { path: "^packages/ports/src/", pathNot: CONFORMANCE }, { path: CONFORMANCE });
  }

  // By package here; the graph walk holds the units of one package to the same rule.
  const unitPath = "^((packages|apps)/[^/]+)/";
  // Every import must resolve, third-party subpaths included: one that does not is a deep
  // import past `exports`, an undeclared package, or an alias only the type checker follows.
  add("entry-points-only:unresolved", { path: unitPath }, { couldNotResolve: true });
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

  for (const { unit } of charted) {
    const entries = openToTests(unit);
    add(
      `tests-through-entry-points:${unit.folder}`,
      // A tests folder, or a test file anywhere in the unit.
      {
        path: [
          `${under(unit.dir)}(|.*/)(tests?|__tests__)/`,
          `${under(unit.dir)}(|.*/)[^/]+\\.(test|spec)\\.[cm]?[jt]s$`,
        ],
        pathNot: PRIVATE_PROOF,
      },
      entries.length === 0 ? { path: `${under(unit.dir)}src/` } : { path: `${under(unit.dir)}src/`, pathNot: entries },
    );
  }

  const platformDb = charted.find(({ unit }) => unit.dir === "packages/platform-db");
  if (platformDb)
    add(
      "tests-through-entry-points:private-proof",
      { path: PRIVATE_PROOF },
      { path: "^packages/platform-db/src/", pathNot: [...targetFiles(platformDb.unit), PROVED] },
    );

  for (const { charter } of ofKind("feature")) {
    const coWrite = charter.tables?.co_writes;
    if (coWrite === undefined || coWrite === "none") continue;
    const [feature, method] = coWrite.activity.split(".");
    if (feature === undefined || method === undefined) continue;
    const dir = units.find((unit) => unit.folder === `feature-${feature}`)?.dir;
    if (dir === undefined) continue;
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
        `^${FEATURE}/src/(workflows|activities/host)/`,
        `^packages/ports/src/(?!(|.*/)conformance(/|\\.ts$))`,
      ],
    },
    { path: pkg("kysely"), dependencyTypesNot: ["type-only"] },
  );
  // no-circular, the matrix cells without a rule of their own, and the zones carried through
  // a feature's files are checked over the graph (import-graph.ts); loaders, re-exports and
  // path mappings over the source (import-sources.ts).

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

/** C3: cruises every unit folder with the rules the charters give. Zero modules cruised means it could not run. */
export interface ImportCommands {
  compiler(root: string): Compiler;
  cruise?(
    root: string,
    units: readonly Unit[],
    config: DepcruiseConfig,
    conditions: readonly string[],
  ): Promise<unknown>;
}
export async function checkImports(
  root: string,
  units: readonly Unit[],
  commands?: ImportCommands,
): Promise<Finding[]> {
  const charters = validCharters(root, units);
  const config = depcruiseConfig(units, charters);
  // Module paths are reported relative to the base folder, with symlinks resolved.
  const base = realpathSync(root);
  // Twice: an `exports` map can send the type checker and Node to different files, and
  // either one may break a rule. Database entries also check aliases under both conditions.
  const run = async (conditionNames: readonly string[]): Promise<ICruiseResult> => {
    if (commands?.cruise) {
      const result = await commands.cruise(base, units, config, conditionNames);
      if (!isCruiseResult(result)) throw new Error("dependency-cruiser returned no result");
      if (!result.summary.totalCruised) throw new Error("dependency-cruiser cruised 0 modules");
      return result;
    }
    const { cruise } = await import("dependency-cruiser");
    const result = await cruise(
      units.map((unit) => unit.dir),
      {
        ...config.options,
        enhancedResolveOptions: { ...config.options.enhancedResolveOptions, conditionNames: [...conditionNames] },
        baseDir: base,
        validate: true,
        ruleSet: { forbidden: [...config.forbidden] },
        outputType: "json",
      },
    );
    const output: unknown = typeof result.output === "string" ? JSON.parse(result.output) : result.output;
    if (!isCruiseResult(output)) throw new Error("dependency-cruiser returned no result");
    if (output.summary.totalCruised === 0) throw new Error("dependency-cruiser cruised 0 modules");
    return output;
  };
  const output = await run(RUNTIME_CONDITIONS);
  const types = await run(TYPE_CONDITIONS);
  const violations = new Map(
    [...output.summary.violations, ...types.summary.violations].map((v) => [`${v.rule.name}\0${v.from}\0${v.to}`, v]),
  );
  const imports = [...violations.values()].map((violation): Finding => {
    const name = violation.rule.name.split(":")[0] ?? "";
    if (!isImportRule(name)) throw new Error(`dependency-cruiser reported an unknown rule ${violation.rule.name}`);
    return { check: "C3", rule: name, file: violation.from, detail: `${describe(violation)}. ${FIX[name]}` };
  });
  const reported = new Set([...violations.values()].map((v) => `${v.from}\0${v.to}`));
  const graph = checkGraph({ units, charters, edges: edgesOf(output), typeEdges: edgesOf(types), reported });
  const files = output.modules.map((module) => module.source);
  return [
    ...imports,
    ...graph,
    ...checkSources(
      {
        root,
        units,
        charters,
        files,
        imported: runtimeImported(edgesOf(output), units),
        edges: [...edgesOf(output), ...edgesOf(types)],
        reported,
        testMayImport,
      },
      commands?.compiler,
    ),
  ];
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
