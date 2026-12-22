import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { field, identifierName, PARSED, parse, patternNames, stringValue, typeOf, unwrap } from "./ast.ts";
import type { Finding, Rule } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C4: purity of kernel, domain and workflow source. The forbidden globals and imports live here
 * once; `boundaries generate` writes them as a Biome config the root `biome.json`
 * extends, so the `lint` job applies them to every file, and C4 runs Biome over the
 * zones so the fixtures prove the rules still bite.
 */

/** Where the purity config and its plugin are generated, from the workspace root. */
export const PURITY_CONFIG = "packages/tooling-boundaries/generated/biome.purity.json";
export const RANDOM_PLUGIN = "packages/tooling-boundaries/generated/no-math-random.grit";

type Zone = "domain" | "workflow";

const ZONE_GLOBS: Record<Zone, readonly string[]> = {
  domain: [
    "packages/domain-*/src/**",
    "packages/domain/*/src/**",
    "packages/kernel/src/**",
    "packages/contracts/kernel/src/**",
  ],
  workflow: ["packages/feature-*/src/workflows/**", "packages/features/*/src/workflows/**"],
};

const IO = "No I/O here: do it in an activity, through a port";
const TIMERS = "No timers or scheduling here";
const DYNAMIC = "No dynamic code or global object access";

/** Globals forbidden in both zones, each with how to do without it. */
const SHARED_GLOBALS: Readonly<Record<string, string>> = {
  process: "No process: take configuration as input",
  fetch: IO,
  XMLHttpRequest: IO,
  WebSocket: IO,
  require: "Use an import",
  module: "Use an import or export: zones are ES modules",
  exports: "Use an export: zones are ES modules",
  Buffer: "Use Uint8Array",
  crypto: "No crypto: take randomness through Random, other crypto through a port",
  performance: "No performance clock: take the time through Clock",
  setInterval: TIMERS,
  setImmediate: TIMERS,
  queueMicrotask: TIMERS,
  globalThis: DYNAMIC,
  global: DYNAMIC,
  self: DYNAMIC,
  window: DYNAMIC,
  eval: DYNAMIC,
  Function: DYNAMIC,
  WeakRef: "Not deterministic: depends on garbage collection",
  FinalizationRegistry: "Not deterministic: depends on garbage collection",
  SharedArrayBuffer: "No shared memory",
  Atomics: "No shared memory",
};

/**
 * Domains are pure: no clock, no randomness, no timers, no logging. Workflows may read
 * `Date`, `Math.random` and TC39 `Temporal`, which the workflow sandbox makes
 * replay-deterministic, but use `sleep` and the workflow logger.
 */
const GLOBALS: Record<Zone, Readonly<Record<string, string>>> = {
  domain: {
    ...SHARED_GLOBALS,
    setTimeout: TIMERS,
    console: "No logging: return what happened as data",
    Date: "Take the time through Clock",
    Temporal: "Take the time through Clock",
    Intl: "No Intl: it reads the clock and the host locale. Format in the app, or take a formatter through a port",
  },
  workflow: {
    ...SHARED_GLOBALS,
    process: "No process: take configuration as workflow input",
    fetch: "No I/O in a workflow: call an activity",
    XMLHttpRequest: "No I/O in a workflow: call an activity",
    WebSocket: "No I/O in a workflow: call an activity",
    setTimeout: "Use sleep from @temporalio/workflow",
    console: "Use log from @temporalio/workflow",
  },
};

const NO_IO_PACKAGES = {
  group: ["pg", "pg/**", "kysely", "kysely/**", "nats", "nats/**", "@nats-io/**", "@opentelemetry/**"],
};

/** Imports forbidden beyond Node built-ins (Biome `noNodejsModules`, bare and `node:` forms). */
const IMPORTS: Record<Zone, readonly { group: readonly string[]; message: string }[]> = {
  domain: [
    { group: ["@temporalio/**"], message: "domain: no Temporal SDK. Workflows live in features" },
    { ...NO_IO_PACKAGES, message: "domain: no I/O package. Reach I/O through a port, from an activity" },
  ],
  workflow: [
    {
      group: [
        "@temporalio/activity",
        "@temporalio/activity/**",
        "@temporalio/client",
        "@temporalio/client/**",
        "@temporalio/worker",
        "@temporalio/worker/**",
      ],
      message: "workflow: only @temporalio/workflow. Activity, client and worker SDKs run outside the sandbox",
    },
    { ...NO_IO_PACKAGES, message: "workflow: no I/O package. Call an activity" },
  ],
};

const RANDOM_MESSAGE = "domain: no Math.random. Take randomness through Random";

/** One Biome `overrides` entry: the rules for one zone's files. */
interface Override {
  readonly includes: readonly string[];
  readonly plugins?: readonly string[];
  readonly linter: { readonly rules: Readonly<Record<string, Readonly<Record<string, unknown>>>> };
}

function override(zone: Zone): Override {
  return {
    includes: ZONE_GLOBS[zone],
    ...(zone === "domain" ? { plugins: [`./${RANDOM_PLUGIN}`] } : {}),
    linter: {
      rules: {
        correctness: { noNodejsModules: "error" },
        style: {
          noRestrictedGlobals: { level: "error", options: { deniedGlobals: GLOBALS[zone] } },
          noRestrictedImports: { level: "error", options: { patterns: IMPORTS[zone] } },
        },
      },
    },
  };
}

/** The generated purity files, by path from the workspace root. They depend on no charter. */
export function renderPurity(): ReadonlyMap<string, string> {
  const config = {
    overrides: [override("domain"), override("workflow")],
  };
  // `deniedGlobals` matches bare names only, so `Math.random` needs a GritQL plugin. It also
  // catches computed access (`Math["random"]`) and destructuring (`const { random } = Math`).
  const plugin = [
    "// Generated by boundaries generate (check C4). Do not edit: change src/purity.ts",
    "language js",
    "",
    "or {",
    "  `Math.random`,",
    '  `Math[$key]` where { $key <: r"^.random.$" },',
    '  `$target = Math` where { $target <: contains r"random" }',
    `} as $m where { register_diagnostic(span=$m, message="${RANDOM_MESSAGE}", severity="error") }`,
    "",
  ].join("\n");
  return new Map([
    [PURITY_CONFIG, `${JSON.stringify(config, null, 2)}\n`],
    [RANDOM_PLUGIN, plugin],
  ]);
}

/** One Biome diagnostic, as its `rdjson` reporter writes it. */
interface Diagnostic {
  readonly category: string;
  readonly path: string;
  readonly line: number | undefined;
  readonly message: string;
}

function readDiagnostics(stdout: string): Diagnostic[] {
  const data: unknown = JSON.parse(stdout);
  const list: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "diagnostics") : undefined;
  if (!Array.isArray(list)) throw new Error("Biome printed no diagnostics list");
  return list.map((entry: unknown): Diagnostic => {
    const get = (value: unknown, key: string): unknown =>
      typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
    const category = get(get(entry, "code"), "value");
    const message = get(entry, "message");
    const path = get(get(entry, "location"), "path");
    const line = get(get(get(get(entry, "location"), "range"), "start"), "line");
    if (typeof category !== "string" || typeof message !== "string")
      throw new Error("Biome printed a diagnostic without a category or message");
    return {
      category,
      message,
      path: typeof path === "string" ? path : "",
      line: typeof line === "number" ? line : undefined,
    };
  });
}

const zoneOf = (path: string): Zone | undefined =>
  /^packages\/(?:domain[-/][^/]+|(?:contracts\/)?kernel)\/src\//.test(path)
    ? "domain"
    : /^packages\/features?[-/][^/]+\/src\/workflows\//.test(path)
      ? "workflow"
      : undefined;

export const BIOME_TIMEOUT_MS = 8_000;

// The npm launcher spawns a second process. Run its native binary directly so spawnSync
// kills and reaps the linter before the canary directory is removed on timeout.
function biomeBinary(): string {
  const biome = createRequire(createRequire(import.meta.url).resolve("@biomejs/biome/package.json"));
  if (process.env.BIOME_BINARY) return biome.resolve(process.env.BIOME_BINARY);
  const { platform, arch } = process;
  const musl = platform === "linux" && !field(field(process.report.getReport(), "header"), "glibcVersionRuntime");
  const binary = platform === "win32" ? "biome.exe" : "biome";
  return biome.resolve(`@biomejs/cli-${platform}-${arch}${musl ? "-musl" : ""}/${binary}`);
}

/** Runs `biome lint` in `cwd` over `paths` and returns its exit status and diagnostics. */
function lint(cwd: string, paths: readonly string[]): { status: number; diagnostics: Diagnostic[] } {
  const run = spawnSync(
    biomeBinary(),
    ["lint", "--reporter=rdjson", "--max-diagnostics=none", "--diagnostic-level=error", ...paths],
    { cwd, timeout: BIOME_TIMEOUT_MS, killSignal: "SIGKILL", encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error !== undefined) throw run.error;
  if (run.status !== 0 && run.status !== 1)
    throw new Error(`Biome exited with ${String(run.status)}: ${run.stderr.trim()}`);
  return { status: run.status, diagnostics: readDiagnostics(run.stdout) };
}

/** The C4 rule a diagnostic proves, or undefined for other lint rules and for anything that is not a lint result. */
function ruleOf(d: Diagnostic): Rule | undefined {
  const zone = zoneOf(d.path);
  const rule: Rule | undefined =
    zone === undefined
      ? undefined
      : d.category === "lint/style/noRestrictedGlobals"
        ? `${zone}-global`
        : d.category === "lint/style/noRestrictedImports" || d.category === "lint/correctness/noNodejsModules"
          ? `${zone}-import`
          : d.category === "plugin" && d.message === RANDOM_MESSAGE
            ? "domain-random"
            : undefined;
  return rule;
}

/**
 * One forbidden use per line, each with the rule it must trip. Run with the root config, they
 * prove the purity rules apply to each source tree: a missing `extends`, a later override that
 * turns a rule off, or an `includes` that skips a tree each leaves a line unflagged.
 */
const DOMAIN_CANARY = [
  ["// C4 canary: every line below must be flagged.", undefined],
  ["export const now = Date.now();", "domain-global"],
  ["export const roll = Math.random();", "domain-random"],
  ['import "node:fs";', "domain-import"],
  ['import "pg";', "domain-import"],
  ['import "@temporalio/workflow";', "domain-import"],
] as const;
const KERNEL_CANARY = [
  ["export const now = Date.now();", "domain-global"],
  ["export const roll = Math.random();", "domain-random"],
  ["console.log(now, roll);", "domain-global"],
  ['import "node:fs";', "domain-import"],
] as const;
const WORKFLOW_CANARY = [
  ["// C4 canary: every line below must be flagged.", undefined],
  ["export const env = process.env;", "workflow-global"],
  ['import "node:fs";', "workflow-import"],
  ['import "@temporalio/client";', "workflow-import"],
] as const;
const CANARIES: Readonly<Record<string, readonly (readonly [source: string, rule: Rule | undefined])[]>> = {
  "packages/domain-canary/src/canary.ts": DOMAIN_CANARY,
  "packages/domain/canary/src/canary.ts": DOMAIN_CANARY,
  "packages/kernel/src/canary.ts": KERNEL_CANARY,
  "packages/contracts/kernel/src/canary.ts": KERNEL_CANARY,
  "packages/feature-canary/src/workflows/canary.ts": WORKFLOW_CANARY,
  "packages/features/canary/src/workflows/canary.ts": WORKFLOW_CANARY,
};

/** Canary outcomes by the content of the config files they read: fixture runs share one Biome run per config. */
const canaryCache = new Map<string, string[]>();

/** Snapshot of cached canary outcomes so fixture worker threads share the clean config's Biome run. */
export function canaryCacheEntries(): readonly (readonly [string, readonly string[]])[] {
  return [...canaryCache.entries()].map(([digest, missing]) => [digest, [...missing]] as const);
}

/** Seeds the canary cache from verified entries keyed by config-file SHA-256. */
export function seedCanaryCache(entries: readonly (readonly [string, readonly string[]])[]): void {
  for (const [digest, missing] of entries) canaryCache.set(digest, [...missing]);
}

/** The canary lines the root config leaves unflagged, as `<rule> (<file>:<line>)`. Empty when the rules are on. */
function unwired(root: string): string[] {
  if (!existsSync(join(root, "biome.json"))) return ["every rule (no biome.json)"];
  const generated = dirname(PURITY_CONFIG);
  const inputs = [
    join(root, "biome.json"),
    join(root, ".gitignore"),
    join(root, PURITY_CONFIG),
    join(root, RANDOM_PLUGIN),
  ];
  const key = createHash("sha256");
  for (const input of inputs)
    key.update(`${input.slice(root.length)}\0${existsSync(input) ? readFileSync(input, "utf8") : ""}\0`);
  const digest = key.digest("hex");
  const cached = canaryCache.get(digest);
  if (cached !== undefined) return cached;
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c4-"));
  try {
    cpSync(join(root, "biome.json"), join(dir, "biome.json"));
    // A config with VCS ignore files turned on needs the ignore file next to it.
    if (existsSync(join(root, ".gitignore"))) cpSync(join(root, ".gitignore"), join(dir, ".gitignore"));
    if (existsSync(join(root, generated))) cpSync(join(root, generated), join(dir, generated), { recursive: true });
    for (const [file, lines] of Object.entries(CANARIES)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), `${lines.map(([source]) => source).join("\n")}\n`);
    }
    const run = lint(dir, Object.keys(CANARIES));
    const seen = new Set(
      run.diagnostics.flatMap((d) => {
        const rule = ruleOf(d);
        return rule === undefined ? [] : [`${rule} (${d.path}:${d.line ?? 0})`];
      }),
    );
    // Anything that is not a lint result, or a failing exit with no diagnostic, means Biome did not check the canaries.
    const unchecked = run.diagnostics
      .filter((d) => !d.category.startsWith("lint/") && d.category !== "plugin")
      .map((d) => `Biome could not check ${d.path || "the canaries"} (${d.category}: ${d.message})`);
    if (run.status !== 0 && run.diagnostics.length === 0) unchecked.push("Biome failed without a diagnostic");
    const missing = [
      ...unchecked,
      ...Object.entries(CANARIES).flatMap(([file, lines]) =>
        lines.flatMap(([, rule], index) =>
          rule === undefined || seen.has(`${rule} (${file}:${index + 1})`) ? [] : [`${rule} (${file}:${index + 1})`],
        ),
      ),
    ];
    canaryCache.set(digest, missing);
    return missing;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Names a computed access may never be rooted in, even when the file binds them: the global objects and built-ins. */
const BUILTIN_ROOTS = new Set([
  "Math",
  "Date",
  "globalThis",
  "global",
  "self",
  "window",
  "process",
  "Reflect",
  "Function",
  "Object",
  "Symbol",
  "Proxy",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Promise",
  "JSON",
  "Intl",
  "Error",
  "RegExp",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Temporal",
  "Atomics",
  "SharedArrayBuffer",
  "module",
  "exports",
  "require",
  "eval",
  "console",
]);

/** Every name the file binds: variables, parameters, functions, classes, imports and catch parameters. */
function localBindings(body: readonly unknown[]): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type = typeOf(node);
    if (type === "VariableDeclarator") for (const n of patternNames(field(node, "id"))) names.add(n);
    if (type === "CatchClause") for (const n of patternNames(field(node, "param"))) names.add(n);
    if (type === "FunctionDeclaration" || type === "FunctionExpression" || type === "ArrowFunctionExpression") {
      const params = field(node, "params");
      if (Array.isArray(params)) for (const n of params.flatMap(patternNames)) names.add(n);
    }
    if (type === "ClassMethod" || type === "Constructor") {
      const fn = field(node, "function");
      const params = field(fn ?? node, "params");
      if (Array.isArray(params))
        for (const n of params.flatMap((p) => patternNames(field(p, "param") ?? p))) names.add(n);
    }
    if (type === "FunctionDeclaration" || type === "ClassDeclaration") {
      const name = identifierName(field(node, "identifier"));
      if (name !== undefined) names.add(name);
    }
    if (type === "ImportSpecifier" || type === "ImportDefaultSpecifier" || type === "ImportNamespaceSpecifier") {
      const name = identifierName(field(node, "local"));
      if (name !== undefined) names.add(name);
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(body);
  for (const name of BUILTIN_ROOTS) names.delete(name);
  return names;
}

/** True when a member chain is rooted in a name the file binds itself (not a global, call result or literal). */
function rootedInLocal(object: unknown, locals: ReadonlySet<string>): boolean {
  let current = unwrap(object);
  while (typeOf(current) === "MemberExpression") current = unwrap(field(current, "object"));
  const name = identifierName(current);
  return name !== undefined && locals.has(name);
}

/** Methods that read the host locale or time zone. */
const LOCALE_METHODS = ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"];

/** Keys that reach Function or a shared prototype. */
const UNSAFE_KEYS = ["constructor", "prototype", "__proto__"];
/** Objects that must only be used through their members, and the methods that hand them on. */
const REBOUND_OBJECTS = ["Math", "Date", "globalThis", "global", "self", "window"];
const REBINDERS = ["valueOf", "call", "bind", "apply"];

/** Alternative names for the global object; each is forbidden in both zones. */
const GLOBAL_OBJECTS = ["globalThis", "global", "self", "window"] as const;
/** Packages a zone may not import, beyond Node built-ins. A name ending in `/` forbids its whole scope. */
const FORBIDDEN_PACKAGES: Record<Zone, readonly string[]> = {
  domain: ["@temporalio/", "pg", "kysely", "nats", "@nats-io/", "@opentelemetry/"],
  workflow: [
    "@temporalio/activity",
    "@temporalio/client",
    "@temporalio/worker",
    "pg",
    "kysely",
    "nats",
    "@nats-io/",
    "@opentelemetry/",
  ],
};
/** TypeScript nodes that hold run-time code; every other `Ts*` node is a type and erased. */
const RUNTIME_TS = new Set([
  "TsAsExpression",
  "TsSatisfiesExpression",
  "TsNonNullExpression",
  "TsTypeAssertion",
  "TsConstAssertion",
  "TsInstantiation",
  "TsEnumDeclaration",
  "TsEnumMember",
  "TsModuleDeclaration",
  "TsModuleBlock",
  "TsNamespaceDeclaration",
  "TsParameterProperty",
  "TsExportAssignment",
  "TsImportEqualsDeclaration",
  "TsExternalModuleReference",
]);
/** Fields that only ever hold types. */
const TYPE_FIELDS = new Set([
  "typeAnnotation",
  "typeParameters",
  "typeArguments",
  "returnType",
  "superTypeParams",
  "implements",
]);
/** Nodes whose `key` is a property name, not a reference (unless computed). */
const KEYED = new Set([
  "KeyValueProperty",
  "MethodProperty",
  "GetterProperty",
  "SetterProperty",
  "ClassProperty",
  "ClassMethod",
  "PrivateProperty",
  "PrivateMethod",
  "KeyValuePatternProperty",
  "TsEnumMember",
]);
const BENIGN = [".json", ".md"];

/** The package an import specifier names, or undefined for a relative or absolute path. */
function packageName(specifier: string): string | undefined {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return undefined;
  const [first, second] = specifier.split("/");
  return first?.startsWith("@") === true && second !== undefined ? `${first}/${second}` : first;
}

/** Why a zone may not import `specifier`, or undefined when it may. Aliases resolve through the unit's manifest. */
function forbiddenImport(zone: Zone, specifier: string, unit: Unit): string | undefined {
  // A URL module (data:, blob:, http:, file:) carries or fetches code C4 never reads.
  if (/^[a-z][a-z0-9+.-]*:/i.test(specifier) && !specifier.startsWith("node:"))
    return `imports the URL ${specifier.slice(0, 40)}, whose code C4 cannot read. Import a module by path or package name`;
  if (specifier.startsWith("#"))
    return `imports ${specifier}, a subpath import C4 cannot follow. Import the module by path`;
  const bare = specifier.startsWith("node:") ? specifier.slice("node:".length) : specifier;
  if (
    specifier.startsWith("node:") ||
    builtinModules.includes(bare) ||
    builtinModules.includes(bare.split("/")[0] ?? "")
  )
    return `imports the Node built-in ${specifier}. ${zone === "domain" ? "A domain is pure" : "Call an activity"}`;
  const name = packageName(specifier);
  if (name === undefined) return undefined;
  const specs = [
    unit.manifest.dependencies,
    unit.manifest.devDependencies,
    unit.manifest.peerDependencies,
    unit.manifest.optionalDependencies,
  ];
  const spec = specs.map((deps) => deps?.[name]).find((value) => value !== undefined);
  const target =
    spec?.startsWith("npm:") === true ? (packageName(spec.slice("npm:".length).replace(/@[^@/]*$/, "")) ?? name) : name;
  const hit = FORBIDDEN_PACKAGES[zone].find((p) => (p.endsWith("/") ? target.startsWith(p) : target === p));
  if (hit === undefined) return undefined;
  const via = target === name ? "" : ` (through the alias ${name})`;
  return `imports ${target}${via}. ${zone === "domain" ? "Reach I/O through a port, from an activity" : "Call an activity"}`;
}

/** The C4 findings for one parsed zone file. */
function analyse(zone: Zone, file: string, body: readonly unknown[], unit: Unit): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: Rule, detail: string): void => {
    if (!findings.some((f) => f.rule === rule && f.detail === detail))
      findings.push({ check: "C4", rule, file, detail });
  };
  const globals = GLOBALS[zone];
  const locals = localBindings(body);
  const forbidden = (name: string): string | undefined =>
    Object.hasOwn(globals, name) ? globals[name] : GLOBAL_OBJECTS.some((g) => g === name) ? DYNAMIC : undefined;
  const reference = (name: string, declares: boolean): void => {
    const advice = forbidden(name);
    if (advice !== undefined)
      add(
        `${zone}-global`,
        declares
          ? `declares ${name}, which shadows a forbidden global. Rename it`
          : `uses the global ${name}. ${advice}`,
      );
    if (zone === "domain" && name === "Math")
      add(
        "domain-random",
        "uses Math other than as Math.<member> (an alias, destructuring or computed access may reach Math.random). Take randomness through Random",
      );
  };
  const importOf = (specifier: unknown, what: string): void => {
    const value = stringValue(specifier);
    if (value === undefined) {
      add(
        `${zone}-import`,
        `has a ${what} whose module is not a literal string, so C4 cannot check it. Import a literal module`,
      );
      return;
    }
    const why = forbiddenImport(zone, value, unit);
    if (why !== undefined) add(`${zone}-import`, why);
  };
  const property = (node: unknown, member: boolean): void => {
    // A non-computed property name is not a reference; `constructor`, `prototype` and
    // `__proto__` reach Function or a shared prototype. A computed member access needs a
    // literal key: one C4 cannot read may spell any of them, or `random`.
    const key = typeOf(node) === "Computed" ? unwrap(field(node, "expression")) : node;
    const name =
      typeOf(node) === "Computed"
        ? (stringValue(key) ?? (typeOf(key) === "NumericLiteral" ? String(field(key, "value")) : undefined))
        : identifierName(node);
    if (name !== undefined && UNSAFE_KEYS.includes(name))
      add(`${zone}-global`, `reaches .${name}, which leads to code built at run time. Remove it`);
    if (typeOf(node) !== "Computed") return;
    if (member && name === undefined)
      add(
        `${zone}-global`,
        "has a computed member access with a non-literal key on something other than a local binding. Use a literal key, or index a local",
      );
    visit(field(node, "expression"));
  };
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type = typeOf(node);
    if (typeof type === "string" && type.startsWith("Ts") && !RUNTIME_TS.has(type)) return;
    switch (type) {
      case "Identifier": {
        const name = identifierName(node);
        if (name !== undefined) reference(name, false);
        return;
      }
      case "MemberExpression":
      case "SuperPropExpression": {
        const object = unwrap(field(node, "object"));
        const prop = field(node, "property");
        const base = identifierName(object);
        const method = identifierName(prop);
        // toLocale*String reads the host locale and time zone, and a Date's the clock.
        if (zone === "domain" && method !== undefined && LOCALE_METHODS.includes(method))
          add(
            "domain-global",
            `calls ${method}, which reads the host locale and time zone. Format in the app, or through a port`,
          );
        // valueOf, call, bind and apply on Math, Date or a global object hand it on unchecked.
        if (base !== undefined && REBOUND_OBJECTS.includes(base) && method !== undefined && REBINDERS.includes(method))
          add(
            zone === "domain" && base === "Math" ? "domain-random" : `${zone}-global`,
            `uses ${base}.${method}, which hands ${base} on where C4 cannot follow it. Use its members directly`,
          );
        // Math.<member> other than random is the one allowed use of Math in a domain.
        if (zone === "domain" && base === "Math") {
          const name = method;
          if (name === undefined || name === "random")
            add(
              "domain-random",
              name === "random"
                ? "uses Math.random. Take randomness through Random"
                : "uses a computed member of Math, which may be Math.random. Take randomness through Random",
            );
        } else visit(field(node, "object"));
        // A computed member of Math in a domain is already a domain-random finding; a non-literal
        // key is fine on a chain rooted in a local binding (`items[i]`, `byId[key]`).
        property(prop, !(zone === "domain" && base === "Math") && !rootedInLocal(field(node, "object"), locals));
        return;
      }
      case "ImportDeclaration":
      case "ExportAllDeclaration":
        importOf(field(node, "source"), "import");
        visit(field(node, "specifiers"));
        return;
      case "ExportNamedDeclaration": {
        const source = field(node, "source");
        if (source !== null && source !== undefined) {
          importOf(source, "re-export");
          return;
        }
        // `export { a as b }`: `a` is a local reference, `b` only a name.
        const specifiers = field(node, "specifiers");
        if (Array.isArray(specifiers)) for (const specifier of specifiers) visit(field(specifier, "orig"));
        visit(field(node, "declaration"));
        return;
      }
      case "TsImportEqualsDeclaration": {
        const target = field(node, "moduleRef");
        if (typeOf(target) === "TsExternalModuleReference") importOf(field(target, "expression"), "require import");
        else visit(target);
        const id = identifierName(field(node, "id"));
        if (id !== undefined) reference(id, true);
        return;
      }
      case "CallExpression":
        if (typeOf(field(node, "callee")) === "Import") {
          const args = field(node, "arguments");
          importOf(Array.isArray(args) ? field(args[0], "expression") : undefined, "dynamic import");
          if (Array.isArray(args)) for (const arg of args.slice(1)) visit(arg);
          return;
        }
        break;
      case "ImportSpecifier":
      case "ImportDefaultSpecifier":
      case "ImportNamespaceSpecifier": {
        const local = identifierName(field(node, "local"));
        if (local !== undefined) reference(local, true);
        return;
      }
      case "AssignmentPatternProperty": {
        const key = identifierName(field(node, "key"));
        if (key !== undefined) reference(key, true);
        visit(field(node, "value"));
        return;
      }
      case "LabeledStatement":
        visit(field(node, "body"));
        return;
      case "BreakStatement":
      case "ContinueStatement":
      case "MetaProperty":
        return;
    }
    if (typeof type === "string" && KEYED.has(type)) {
      const key = field(node, "key");
      if (typeOf(key) === "Computed") property(key, false);
      for (const [name, value] of Object.entries(node))
        if (name !== "key" && name !== "span" && name !== "ctxt" && !TYPE_FIELDS.has(name)) visit(value);
      return;
    }
    // A declared name (a parameter, variable, function or class) is a binding, checked like a reference.
    for (const [name, value] of Object.entries(node)) {
      if (name === "span" || name === "ctxt" || TYPE_FIELDS.has(name)) continue;
      visit(value);
    }
  };
  // Types are erased and skipped above, but `import("…")` in a type still names a module.
  const types = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) types(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    if (typeOf(node) === "TsImportType") importOf(field(node, "argument"), "type import");
    for (const value of Object.values(node)) types(value);
  };
  types(body);
  visit(body);
  return findings;
}

/** Every file of a zone folder, symlinks included (they are reported), by path from the root. */
function zoneFiles(root: string, dir: string): string[] {
  const files: string[] = [];
  const walk = (rel: string): void => {
    const stat = lstatSync(join(root, rel));
    if (stat.isDirectory()) for (const entry of readdirSync(join(root, rel)).sort()) walk(`${rel}/${entry}`);
    else files.push(rel);
  };
  walk(dir);
  return files;
}

/**
 * C4: proves the root `biome.json` applies the purity rules (canary files in a copy of the
 * config), then reads every file in kernel's and each domain's `src` and every feature's
 * `src/workflows` itself, so a folder Biome skips is still checked. It fails closed: a file
 * it cannot parse, a symlink, an unknown file type, a suppression comment, a computed use of
 * Math, a global object, `.constructor` or a non-literal dynamic import is a finding.
 */
export function checkPurity(root: string, units: readonly Unit[]): Finding[] {
  const findings: Finding[] = [];
  const missing = unwired(root);
  if (missing.length > 0) {
    findings.push({
      check: "C4",
      rule: "purity-not-wired",
      file: "biome.json",
      detail: `the purity rules do not apply: unflagged ${missing.join(", ")}. Extend ${PURITY_CONFIG} and do not override or exclude the zones`,
    });
  }
  for (const unit of units) {
    if (!unit.placement.ok) continue;
    const zone: Zone | undefined =
      unit.placement.kind === "domain" || unit.placement.kind === "kernel"
        ? "domain"
        : unit.placement.kind === "feature"
          ? "workflow"
          : undefined;
    if (zone === undefined) continue;
    const dir = zone === "domain" ? `${unit.dir}/src` : `${unit.dir}/src/workflows`;
    if (!existsSync(join(root, dir))) continue;
    for (const file of zoneFiles(root, dir)) {
      const unanalysable = (why: string): void => {
        findings.push({
          check: "C4",
          rule: "zone-unanalysable",
          file,
          detail: `${why}, so C4 cannot check it. ${zone === "domain" ? "Keep only TypeScript or JavaScript sources in a domain" : "Keep only TypeScript or JavaScript sources in a workflow zone"}`,
        });
      };
      if (lstatSync(join(root, file)).isSymbolicLink()) {
        unanalysable("is a symlink");
        continue;
      }
      const extension = extname(file);
      if (BENIGN.includes(extension)) continue;
      if (!PARSED.some((e) => e === extension)) {
        unanalysable(`has the file type "${extension || "none"}"`);
        continue;
      }
      const text = readFileSync(join(root, file), "utf8");
      if (/biome-ignore/.test(text))
        findings.push({
          check: "C4",
          rule: "purity-suppressed",
          file,
          detail: "has a biome-ignore comment, which could switch a purity rule off in the lint job. Remove it",
        });
      let body: readonly unknown[];
      try {
        body = parse(file, text);
      } catch (error) {
        unanalysable(`does not parse (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
        continue;
      }
      findings.push(...analyse(zone, file, body, unit));
    }
  }
  return findings;
}
