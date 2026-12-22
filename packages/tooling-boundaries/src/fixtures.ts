import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { closeBundleWorker } from "./bundle.ts";
import { CHECK_RUN, CHECKS, type CheckId, dependencySource, dependencyUnit, RULES, type Rule } from "./checks.ts";
import type { FixtureWorkerData, FixtureWorkerReply, FixtureWorkerRequest } from "./fixture-worker.ts";
import { type GateRun, runGate } from "./gate.ts";
import { render } from "./generate.ts";
import { canaryCacheEntries } from "./purity.ts";
import { DEPENDENCY_FIELDS, discover } from "./workspace.ts";

/** The fixtures shipped with this package. */
export const FIXTURES_DIR = fileURLToPath(new URL("../fixtures", import.meta.url));

export type FixtureMode = "isolated" | "combined";

export interface FixtureResult {
  /** `clean`, a fixture folder name, or `coverage`. */
  readonly name: string;
  readonly mode: FixtureMode | "clean" | "coverage";
  readonly ok: boolean;
  readonly detail: string;
}

export interface Fixture {
  readonly name: string;
  readonly check: CheckId;
  /** The rule an `fx-*` fixture must trip; none for an `ok-*` fixture, which must pass its check. */
  readonly rule: Rule | undefined;
  /** Paths deleted from the clean tree before the overlay is applied. */
  readonly remove: readonly string[];
}

function isCheck(value: unknown): value is CheckId {
  return CHECKS.some((check) => check === value);
}

function readFixture(dir: string, name: string): Fixture {
  const data: unknown = JSON.parse(readFileSync(join(dir, name, "fixture.json"), "utf8"));
  const field = (key: string): unknown =>
    typeof data === "object" && data !== null ? Reflect.get(data, key) : undefined;
  const check = field("check");
  const rule = field("rule");
  const remove = field("remove") ?? [];
  if (!isCheck(check)) throw new Error(`${name}/fixture.json: "check" must be one of ${CHECKS.join(", ")}`);
  const known: readonly Rule[] = RULES[check];
  const isRule = (value: unknown): value is Rule => known.some((r) => r === value);
  const passing = name.startsWith("ok-");
  if (passing && rule !== undefined) throw new Error(`${name}/fixture.json: an ok- fixture names no "rule"`);
  if (!passing && !isRule(rule))
    throw new Error(`${name}/fixture.json: "rule" must be one of ${check}'s rules: ${known.join(", ")}`);
  const isPaths = (value: unknown): value is readonly string[] =>
    Array.isArray(value) && value.every((p) => typeof p === "string");
  if (!isPaths(remove)) throw new Error(`${name}/fixture.json: "remove" must be a list of paths`);
  return { name, check, rule: isRule(rule) ? rule : undefined, remove };
}

/** The clean tree with the fixture's removals and its `tree/` overlay applied, in a temporary folder. */
function materialize(dir: string, fixture: Fixture, root: string): void {
  cpSync(join(dir, "clean"), root, { recursive: true });
  for (const path of fixture.remove) {
    const target = resolve(root, path);
    if (!target.startsWith(`${root}${sep}`))
      throw new Error(`${fixture.name}/fixture.json: remove path ${path} leaves the tree`);
    rmSync(target, { recursive: true });
  }
  const overlay = join(dir, fixture.name, "tree");
  if (fixture.name !== "clean") {
    if (existsSync(overlay)) cpSync(overlay, root, { recursive: true });
    regenerate(root, overlay, fixture.remove);
  }
  linkWorkspace(root);
}

/**
 * Rewrites the generated files the fixture does not bring itself, as a developer runs
 * `boundaries generate` after editing charters; so a fixture shows only its own fault.
 * A fixture that brings or removes a generated file (a stale one, say) keeps it so. Trees whose
 * charters cannot be generated from are left as they are; C2 reports them unavailable.
 */
function regenerate(root: string, overlay: string, removed: readonly string[]): void {
  const units = discover(root);
  if (!units.ok) return;
  let files: ReadonlyMap<string, string>;
  try {
    files = render(root, units.value);
  } catch {
    return;
  }
  for (const [path, content] of files) {
    if (existsSync(join(overlay, path)) || removed.some((r) => path === r || path.startsWith(`${r}/`))) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** An npm package name; anything else (a path, `..`) is never used as a link path. */
const PACKAGE_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/**
 * The workflow SDK as this tool installs it. Its stub re-exports the real one, entry by entry, so
 * a fixture's workflow zone bundles (C7) against the SDK while C3 still sees a declared package.
 */
const SDK = "@temporalio/workflow";
const require = createRequire(import.meta.url);

/** The SDK's exported entries other than patterns, each with the real file it resolves to. */
function sdkEntries(): { key: string; file: string }[] {
  const manifest: unknown = JSON.parse(readFileSync(require.resolve(`${SDK}/package.json`), "utf8"));
  const exports = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "exports") : undefined;
  if (typeof exports !== "object" || exports === null) return [];
  return Object.keys(exports)
    .filter((key) => !key.includes("*") && !key.endsWith(".json"))
    .map((key) => ({ key, file: require.resolve(key === "." ? SDK : `${SDK}/${key.slice(2)}`) }));
}

/**
 * A registry package as a stub in pnpm's store layout (`node_modules/.pnpm/<name>@stub/...`):
 * only its root entry, so an import of it resolves and an import of a subpath does not.
 */
function stubPackage(root: string, name: string): string {
  const dir = `node_modules/.pnpm/${name.replace("/", "+")}@stub/node_modules/${name}`;
  const path = join(root, dir);
  if (existsSync(path)) return dir;
  mkdirSync(path, { recursive: true });
  const entries = name === SDK ? sdkEntries() : [{ key: ".", file: "" }];
  const exports: Record<string, { types: string; default: string }> = {};
  for (const [index, { key, file }] of entries.entries()) {
    const base = index === 0 ? "index" : `entry${index}`;
    exports[key] = { types: `./${base}.d.ts`, default: `./${base}.js` };
    const body = file === "" ? "export {};\n" : `export * from ${JSON.stringify(file)};\n`;
    writeFileSync(join(path, `${base}.js`), body);
    writeFileSync(join(path, `${base}.d.ts`), body);
  }
  const manifest = { name, version: "0.0.0", type: "module", exports };
  writeFileSync(join(path, "package.json"), `${JSON.stringify(manifest)}\n`);
  return dir;
}

/**
 * Links each unit's dependencies into its `node_modules`, as `pnpm install` does, so
 * imports in a fixture tree resolve the way they do in the repo: through `exports`, and
 * only for declared dependencies. Workspace ones link to their unit, registry ones to a
 * stub. The links are made here, inside the temporary tree; fixture sources may hold none.
 */
export function linkWorkspace(root: string): void {
  const units = discover(root);
  if (!units.ok) return;
  const byName = new Map(
    units.value.flatMap((u) => (u.manifest.name === undefined ? [] : [[u.manifest.name, u] as const])),
  );
  const byPath = new Map(units.value.map((u) => [resolve(root, u.dir), u] as const));
  for (const unit of units.value) {
    for (const field of [...DEPENDENCY_FIELDS, "devDependencies"] as const) {
      for (const [key, spec] of Object.entries(unit.manifest[field] ?? {})) {
        const from = resolve(root, unit.dir);
        if (!PACKAGE_NAME.test(key)) continue;
        const source = dependencySource(key, spec);
        const link = join(from, "node_modules", key);
        if (existsSync(link)) continue;
        const target =
          source.from === "registry" ? stubPackage(root, key) : dependencyUnit(source, from, byName, byPath)?.dir;
        if (target === undefined) continue;
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(relative(dirname(link), resolve(root, target)), link, "dir");
      }
    }
  }
}

/** Fixture trees come from pull requests: a symlink could make a removal or copy reach outside the temporary tree. */
function refuseSymlinks(path: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error(`fixtures may not contain symlinks: ${path}`);
  if (stat.isDirectory()) for (const entry of readdirSync(path)) refuseSymlinks(join(path, entry));
}

const rulesOf = (findings: readonly { rule: string }[]): string => [...new Set(findings.map((f) => f.rule))].join(", ");

/** Materializes one fixture tree and evaluates its requested modes in a single gate run. */
export async function runFixture(
  dir: string,
  fixture: Fixture,
  modes: readonly FixtureMode[],
): Promise<FixtureResult[]> {
  const wantIsolated = modes.includes("isolated");
  const wantCombined = modes.includes("combined");
  if (fixture.rule === undefined && !wantIsolated) return [];
  if (!wantIsolated && !wantCombined) return [];

  const root = mkdtempSync(join(tmpdir(), `boundaries-${fixture.name}-`));
  try {
    materialize(dir, fixture, root);
    if (fixture.rule === undefined) {
      const outcome = (await runGate(root, [fixture.check])).outcomes[0];
      const got =
        outcome?.kind === "failed" ? `failed with ${rulesOf(outcome.findings)}` : (outcome?.kind ?? "no outcome");
      const ok = outcome?.kind === "passed";
      return [{ name: fixture.name, mode: "isolated", ok, detail: `${fixture.check} alone: ${got}` }];
    }
    // Each check in runGate is read-only and independent, so one gate run proves both the
    // fixture's own check alone (isolated) and the whole gate (combined) without running
    // the fixture's own check twice over the same tree.
    const checks = wantCombined
      ? CHECK_RUN.includes(fixture.check)
        ? CHECK_RUN
        : [...CHECK_RUN, fixture.check]
      : [fixture.check];
    const run = await runGate(root, checks);
    const out: FixtureResult[] = [];
    if (wantIsolated) {
      const outcome = run.outcomes.find((o) => o.check === fixture.check);
      const ok =
        outcome?.kind === "failed" &&
        outcome.findings.every((f) => f.rule === fixture.rule) &&
        outcome.findings.length > 0;
      const got =
        outcome?.kind === "failed" ? `failed with ${rulesOf(outcome.findings)}` : (outcome?.kind ?? "no outcome");
      out.push({ name: fixture.name, mode: "isolated", ok, detail: `${fixture.check} alone: ${got}` });
    }
    if (wantCombined) {
      const findings = run.outcomes.flatMap((o) => (o.kind === "failed" ? o.findings : []));
      const ok = run.state === "failed" && findings.some((f) => f.rule === fixture.rule);
      out.push({
        name: fixture.name,
        mode: "combined",
        ok,
        detail: `whole gate: ${run.state}${findings.length > 0 ? ` with ${rulesOf(findings)}` : ""}`,
      });
    }
    return out;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const FIXTURE_WORKER = new URL("./fixture-worker.ts", import.meta.url);
/** Cap worker count to keep memory bounded (each worker that handles C7 spawns one webpack child). */
const MAX_FIXTURE_WORKERS = 8;

/** Scheduling priority: heaviest checks first (LPT) so workers finish together without a tail. */
function scheduleWeight(check: CheckId): number {
  if (check === "C7") return 0;
  if (check === "C3") return 1;
  return 2;
}

/** Runs fixtures across a worker-thread pool, preserving original order and clean temp-dir teardown on error. */
async function runFixturesParallel(
  dir: string,
  fixtures: readonly Fixture[],
  modes: readonly FixtureMode[],
): Promise<FixtureResult[]> {
  const concurrency = Math.min(availableParallelism(), MAX_FIXTURE_WORKERS, fixtures.length);
  if (concurrency <= 1 || fixtures.length <= 2) {
    const out: FixtureResult[] = [];
    for (const fixture of fixtures) out.push(...(await runFixture(dir, fixture, modes)));
    return out;
  }

  const queue = fixtures
    .map((fixture, index) => ({ fixture, index }))
    .sort((a, b) => scheduleWeight(a.fixture.check) - scheduleWeight(b.fixture.check) || a.index - b.index);
  const byIndex: (readonly FixtureResult[])[] = new Array(fixtures.length);
  const workerData: FixtureWorkerData = { dir, modes, canaryCache: canaryCacheEntries() };

  let next = 0;
  let firstError: Error | undefined;

  const spawnOne = (): Promise<void> =>
    new Promise<void>((resolveWorker, rejectWorker) => {
      const worker = new Worker(FIXTURE_WORKER, { workerData });
      const dispatch = (): void => {
        if (firstError !== undefined || next >= queue.length) {
          const close: FixtureWorkerRequest = { kind: "close" };
          worker.postMessage(close);
          return;
        }
        const item = queue[next++];
        if (item === undefined) return;
        const req: FixtureWorkerRequest = { kind: "run", index: item.index, fixture: item.fixture };
        worker.postMessage(req);
      };
      worker.on("message", (reply: FixtureWorkerReply) => {
        if (reply.kind === "ok") {
          byIndex[reply.index] = reply.results;
        } else if (firstError === undefined) {
          firstError = new Error(reply.message);
        }
        dispatch();
      });
      worker.once("error", (error: unknown) => {
        const err = error instanceof Error ? error : new Error(String(error));
        if (firstError === undefined) firstError = err;
        rejectWorker(err);
      });
      worker.once("exit", (code) => {
        if (code !== 0 && firstError === undefined) {
          firstError = new Error(`fixture worker exited with code ${String(code)}`);
        }
        resolveWorker();
      });
      dispatch();
    });

  await Promise.allSettled(Array.from({ length: concurrency }, spawnOne));
  if (firstError !== undefined) throw firstError;
  return byIndex.flatMap((list) => list ?? []);
}

/**
 * Proves the checks bite (C11, for the checks that exist). The clean tree passes every
 * check. Each `fx-*` fixture fails its own check alone with only its rule (isolated) and
 * fails the gate with its rule among the findings (combined: the checks `check` runs, plus its own). Each `ok-*` fixture passes
 * its own check alone; other checks may fail it on purpose, so it has no combined run. Every
 * rule has a fixture.
 */
export async function runFixtures(dir: string, modes: readonly FixtureMode[]): Promise<FixtureResult[]> {
  refuseSymlinks(dir);
  try {
    const results: FixtureResult[] = [];
    const cleanRoot = mkdtempSync(join(tmpdir(), "boundaries-clean-"));
    let clean: GateRun;
    try {
      materialize(dir, { name: "clean", check: "C1", rule: "charter-missing", remove: [] }, cleanRoot);
      clean = await runGate(cleanRoot, CHECKS);
    } finally {
      rmSync(cleanRoot, { recursive: true, force: true });
    }
    results.push({
      name: "clean",
      mode: "clean",
      ok: clean.state === "passed",
      detail: clean.state === "passed" ? "passes every check" : "the clean tree must pass every check",
    });

    const fixtures = readdirSync(dir)
      .filter((name) => name.startsWith("fx-") || name.startsWith("ok-"))
      .sort()
      .map((name) => readFixture(dir, name));

    results.push(...(await runFixturesParallel(dir, fixtures, modes)));

    const proved = new Set(fixtures.flatMap((f) => (f.rule === undefined ? [] : [`${f.check} ${f.rule}`])));
    for (const check of CHECKS) {
      for (const rule of RULES[check]) {
        if (!proved.has(`${check} ${rule}`)) {
          results.push({ name: "coverage", mode: "coverage", ok: false, detail: `${check} ${rule} has no fixture` });
        }
      }
    }
    return results;
  } finally {
    closeBundleWorker();
  }
}
