import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECK_RUN, CHECKS, type CheckId, RULES, type Rule } from "./checks.ts";
import { runGate } from "./gate.ts";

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

interface Fixture {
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
  if (existsSync(overlay)) cpSync(overlay, root, { recursive: true });
}

/** Fixture trees come from pull requests: a symlink could make a removal or copy reach outside the temporary tree. */
function refuseSymlinks(path: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error(`fixtures may not contain symlinks: ${path}`);
  if (stat.isDirectory()) for (const entry of readdirSync(path)) refuseSymlinks(join(path, entry));
}

const rulesOf = (findings: readonly { rule: string }[]): string => [...new Set(findings.map((f) => f.rule))].join(", ");

/**
 * Proves the checks bite (C11, for the checks that exist). The clean tree passes every
 * check. Each `fx-*` fixture fails its own check alone with only its rule (isolated) and
 * fails the gate with its rule among the findings (combined: the checks `check` runs, plus its own). Each `ok-*` fixture passes
 * its own check alone; other checks may fail it on purpose, so it has no combined run. Every
 * rule has a fixture.
 */
export function runFixtures(dir: string, modes: readonly FixtureMode[]): FixtureResult[] {
  refuseSymlinks(dir);
  const results: FixtureResult[] = [];
  const clean = runGate(join(dir, "clean"), CHECKS);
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

  for (const fixture of fixtures) {
    const root = mkdtempSync(join(tmpdir(), `boundaries-${fixture.name}-`));
    try {
      materialize(dir, fixture, root);
      if (fixture.rule === undefined) {
        if (!modes.includes("isolated")) continue;
        const outcome = runGate(root, [fixture.check]).outcomes[0];
        const got =
          outcome?.kind === "failed" ? `failed with ${rulesOf(outcome.findings)}` : (outcome?.kind ?? "no outcome");
        const ok = outcome?.kind === "passed";
        results.push({ name: fixture.name, mode: "isolated", ok, detail: `${fixture.check} alone: ${got}` });
        continue;
      }
      if (modes.includes("isolated")) {
        const outcome = runGate(root, [fixture.check]).outcomes[0];
        const ok =
          outcome?.kind === "failed" &&
          outcome.findings.every((f) => f.rule === fixture.rule) &&
          outcome.findings.length > 0;
        const got =
          outcome?.kind === "failed" ? `failed with ${rulesOf(outcome.findings)}` : (outcome?.kind ?? "no outcome");
        results.push({ name: fixture.name, mode: "isolated", ok, detail: `${fixture.check} alone: ${got}` });
      }
      if (modes.includes("combined")) {
        // The gate as `check` runs it, plus the fixture's own check when that runs apart (C7):
        // bundling every fixture tree would prove nothing more and cost a bundle per fixture.
        const run = runGate(root, CHECK_RUN.includes(fixture.check) ? CHECK_RUN : [...CHECK_RUN, fixture.check]);
        const findings = run.outcomes.flatMap((o) => (o.kind === "failed" ? o.findings : []));
        const ok = run.state === "failed" && findings.some((f) => f.rule === fixture.rule);
        results.push({
          name: fixture.name,
          mode: "combined",
          ok,
          detail: `whole gate: ${run.state}${findings.length > 0 ? ` with ${rulesOf(findings)}` : ""}`,
        });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  const proved = new Set(fixtures.flatMap((f) => (f.rule === undefined ? [] : [`${f.check} ${f.rule}`])));
  for (const check of CHECKS) {
    for (const rule of RULES[check]) {
      if (!proved.has(`${check} ${rule}`)) {
        results.push({ name: "coverage", mode: "coverage", ok: false, detail: `${check} ${rule} has no fixture` });
      }
    }
  }
  return results;
}
