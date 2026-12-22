import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Finding, Rule } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C4: purity of domain and workflow zones. The forbidden globals and imports live here
 * once; `boundaries generate` writes them as a Biome config the root `biome.json`
 * extends, so the `lint` job applies them to every file, and C4 runs Biome over the
 * zones so the fixtures prove the rules still bite.
 */

/** Where the purity config and its plugin are generated, from the workspace root. */
export const PURITY_CONFIG = "packages/tooling-boundaries/generated/biome.purity.json";
export const RANDOM_PLUGIN = "packages/tooling-boundaries/generated/no-math-random.grit";

type Zone = "domain" | "workflow";

const ZONE_GLOBS: Record<Zone, string> = {
  domain: "packages/domain-*/src/**",
  workflow: "packages/feature-*/src/workflows/**",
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
  Buffer: "Use Uint8Array",
  crypto: "No crypto: take randomness through Random, other crypto through a port",
  performance: "No performance clock: take the time through Clock",
  setInterval: TIMERS,
  setImmediate: TIMERS,
  queueMicrotask: TIMERS,
  globalThis: DYNAMIC,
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

const NO_IO_PACKAGES = { group: ["pg", "pg/**", "kysely", "kysely/**", "nats", "nats/**", "@opentelemetry/**"] };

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
    includes: [ZONE_GLOBS[zone]],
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
  /^packages\/domain-[^/]+\/src\//.test(path)
    ? "domain"
    : /^packages\/feature-[^/]+\/src\/workflows\//.test(path)
      ? "workflow"
      : undefined;

/** Runs `biome lint` in `cwd` over `paths` and returns its diagnostics. */
function lint(cwd: string, paths: readonly string[]): Diagnostic[] {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  const run = spawnSync(
    process.execPath,
    [biome, "lint", "--reporter=rdjson", "--max-diagnostics=none", "--diagnostic-level=error", ...paths],
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error !== undefined) throw run.error;
  if (run.status !== 0 && run.status !== 1)
    throw new Error(`Biome exited with ${String(run.status)}: ${run.stderr.trim()}`);
  return readDiagnostics(run.stdout);
}

/** The C4 rule a diagnostic proves, or undefined for other lint rules. Throws on a diagnostic that is not a lint result. */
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
  // Other lint rules are the lint job's business; anything that is not a lint result means Biome could not check.
  if (rule === undefined && !d.category.startsWith("lint/"))
    throw new Error(`Biome could not check ${d.path || "the zones"}: ${d.category}: ${d.message}`);
  return rule;
}

/**
 * One forbidden use per line, each with the rule it must trip. Run with the root config, they
 * prove the purity rules are on for both zones: a missing `extends`, a later override that
 * turns a rule off, or an `includes` that skips a zone each leaves a line unflagged.
 */
const CANARIES: Readonly<Record<string, readonly (readonly [source: string, rule: Rule | undefined])[]>> = {
  "packages/domain-canary/src/canary.ts": [
    ["// C4 canary: every line below must be flagged.", undefined],
    ["export const now = Date.now();", "domain-global"],
    ["export const roll = Math.random();", "domain-random"],
    ['import "node:fs";', "domain-import"],
    ['import "pg";', "domain-import"],
    ['import "@temporalio/workflow";', "domain-import"],
  ],
  "packages/feature-canary/src/workflows/canary.ts": [
    ["// C4 canary: every line below must be flagged.", undefined],
    ["export const env = process.env;", "workflow-global"],
    ['import "node:fs";', "workflow-import"],
    ['import "@temporalio/client";', "workflow-import"],
  ],
};

/** The canary lines the root config leaves unflagged, as `<rule> (<file>:<line>)`. Empty when the rules are on. */
function unwired(root: string): string[] {
  if (!existsSync(join(root, "biome.json"))) return ["every rule (no biome.json)"];
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c4-"));
  try {
    cpSync(join(root, "biome.json"), join(dir, "biome.json"));
    // A config with VCS ignore files turned on needs the ignore file next to it.
    if (existsSync(join(root, ".gitignore"))) cpSync(join(root, ".gitignore"), join(dir, ".gitignore"));
    const generated = dirname(PURITY_CONFIG);
    if (existsSync(join(root, generated))) cpSync(join(root, generated), join(dir, generated), { recursive: true });
    for (const [file, lines] of Object.entries(CANARIES)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), `${lines.map(([source]) => source).join("\n")}\n`);
    }
    const seen = new Set(
      lint(dir, Object.keys(CANARIES)).flatMap((d) => {
        const rule = ruleOf(d);
        return rule === undefined ? [] : [`${rule} (${d.path}:${d.line ?? 0})`];
      }),
    );
    return Object.entries(CANARIES).flatMap(([file, lines]) =>
      lines.flatMap(([, rule], index) =>
        rule === undefined || seen.has(`${rule} (${file}:${index + 1})`) ? [] : [`${rule} (${file}:${index + 1})`],
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * C4: proves the root `biome.json` applies the purity rules to both zones (canary files in a
 * copy of the config), then runs Biome over every domain's `src` and every feature's `src/workflows`.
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
    return findings;
  }
  const zones = units.flatMap((unit) => {
    if (!unit.placement.ok) return [];
    const dir =
      unit.placement.kind === "domain"
        ? `${unit.dir}/src`
        : unit.placement.kind === "feature"
          ? `${unit.dir}/src/workflows`
          : undefined;
    return dir !== undefined && existsSync(join(root, dir)) ? [dir] : [];
  });
  if (zones.length === 0) return findings;

  for (const d of lint(root, zones)) {
    const rule = ruleOf(d);
    if (rule === undefined) continue;
    const zone = zoneOf(d.path);
    const name = /^Do not use the global variable (\S+)\.$/.exec(d.message)?.[1];
    const advice = zone === undefined || name === undefined ? undefined : GLOBALS[zone][name];
    const what =
      rule === "domain-random"
        ? "uses Math.random. Take randomness through Random"
        : name !== undefined && advice !== undefined
          ? `uses the global ${name}. ${advice}`
          : d.category === "lint/correctness/noNodejsModules"
            ? `imports a Node built-in. ${zone === "domain" ? "A domain is pure" : "Call an activity"}`
            : `has a forbidden import: ${d.message.replace(/^(domain|workflow): /, "")}`;
    findings.push({ check: "C4", rule, file: d.path, detail: `line ${d.line ?? "?"} ${what}` });
  }
  return findings;
}
