import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { closeBundleWorker } from "./bundle.ts";
import { CHECK_RUN, CHECKS, type CheckId } from "./checks.ts";
import { FIXTURES_DIR, type FixtureMode, runFixtures } from "./fixtures.ts";
import { formatRun, runGate } from "./gate.ts";
import { writeGenerated } from "./generate.ts";
import { protectedSummary } from "./protected.ts";
import { scaffold } from "./scaffold.ts";
import { discover } from "./workspace.ts";

const USAGE = `Usage:
  boundaries check [--only <check>] [--json] [--root <dir>]
      Runs the boundary checks (${CHECKS.join(", ")}; C7 only when named) over the workspace. Exit 0 when all pass, 1 otherwise.
  boundaries bundle [--json] [--root <dir>]
      Runs C7: checks each workflow bundle against its allowlist and verifies the contracts runtime files.
  boundaries generate [--root <dir>]
      Writes the generated files from the charters. C2 fails when they are stale.
  boundaries fixtures [--isolated | --combined] [--dir <fixtures>]
      Proves every check still catches its fixtures. Both modes run unless one is named.
  boundaries protected --base <rev> [--root <dir>]
      Prints, as Markdown, every protected path changed from <rev> to HEAD and the generated diff.
  boundaries new <kind> <name> --purpose <text> [--entry <entry>]... [--root <dir>]
      Creates a unit's package with a charter skeleton, then regenerates. --entry picks a
      feature's zones (default: all four) or names each port of the ports unit.`;

/** The nearest folder at or above `from` that holds pnpm-workspace.yaml, else `from`. */
function workspaceRoot(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) return resolve(from);
  }
}

export async function execute(
  args: readonly string[],
  stdout: (text: string) => void,
  stderr: (text: string) => void,
  commands?: import("./gate.ts").Commands,
  temp?: string,
): Promise<number> {
  function usage(message: string): number {
    stderr(`boundaries: ${message}\n${USAGE}\n`);
    return 2;
  }

  async function main(argv: readonly string[]): Promise<number> {
    const [command, ...rest] = argv;
    if (command === "check" || command === "bundle") {
      const { values } = parseArgs({
        args: [...rest],
        options: { only: { type: "string", multiple: true }, json: { type: "boolean" }, root: { type: "string" } },
      });
      if (command === "bundle" && values.only !== undefined) return usage("bundle runs C7 only; it takes no --only");
      const only = command === "bundle" ? ["C7"] : (values.only ?? CHECK_RUN);
      const unknown = only.filter((id) => !CHECKS.some((check) => check === id));
      if (unknown.length > 0) return usage(`unknown check ${unknown.join(", ")}; available: ${CHECKS.join(", ")}`);
      const checks = CHECKS.filter((check: CheckId) => only.includes(check));
      const run = await runGate(
        values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root),
        checks,
        commands,
      );
      stdout(`${values.json === true ? JSON.stringify(run, null, 2) : formatRun(run)}\n`);
      return run.state === "passed" ? 0 : 1;
    }
    if (command === "generate") {
      const { values } = parseArgs({ args: [...rest], options: { root: { type: "string" } } });
      const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
      const units = discover(root);
      if (!units.ok) {
        stderr(`boundaries: ${units.error}\n`);
        return 1;
      }
      const changed = writeGenerated(root, units.value);
      for (const line of changed) stdout(`${line}\n`);
      stdout(`generated: ${changed.length === 0 ? "up to date" : `${changed.length} changed`}\n`);
      return 0;
    }
    if (command === "fixtures") {
      const { values } = parseArgs({
        args: [...rest],
        options: { isolated: { type: "boolean" }, combined: { type: "boolean" }, dir: { type: "string" } },
      });
      if (values.isolated === true && values.combined === true)
        return usage("name at most one of --isolated, --combined");
      const modes: FixtureMode[] =
        values.isolated === true ? ["isolated"] : values.combined === true ? ["combined"] : ["isolated", "combined"];
      const results = await runFixtures(
        values.dir === undefined ? FIXTURES_DIR : resolve(values.dir),
        modes,
        commands,
        temp,
      );
      for (const r of results) stdout(`${r.ok ? "ok  " : "FAIL"} ${r.name} [${r.mode}] ${r.detail}\n`);
      const failed = results.filter((r) => !r.ok).length;
      stdout(`fixtures ${failed === 0 ? "passed" : `failed: ${failed} of ${results.length}`}\n`);
      return failed === 0 ? 0 : 1;
    }
    if (command === "protected") {
      const { values } = parseArgs({
        args: [...rest],
        options: { base: { type: "string" }, root: { type: "string" } },
      });
      if (values.base === undefined || values.base.startsWith("-"))
        return usage("--base needs a revision, such as HEAD^1");
      const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
      stdout(`${protectedSummary(root, values.base, commands?.git)}\n`);
      return 0;
    }
    if (command === "new") {
      const { values, positionals } = parseArgs({
        args: [...rest],
        allowPositionals: true,
        options: { purpose: { type: "string" }, entry: { type: "string", multiple: true }, root: { type: "string" } },
      });
      const [kind, name, ...extra] = positionals;
      if (kind === undefined || name === undefined || extra.length > 0) return usage("new takes <kind> <name>");
      if (values.purpose === undefined) return usage("new needs --purpose <text>: one line on what the unit is for");
      const root = values.root === undefined ? workspaceRoot(process.cwd()) : resolve(values.root);
      const created = scaffold(root, { kind, name, purpose: values.purpose, entries: values.entry ?? [] });
      if (!created.ok) {
        stderr(`boundaries: ${created.error}\n`);
        return 1;
      }
      stdout(`created ${created.value}\n`);
      const units = discover(root);
      if (!units.ok) {
        stderr(`boundaries: ${units.error}; run boundaries generate once it is fixed\n`);
        return 1;
      }
      for (const line of writeGenerated(root, units.value)) stdout(`${line}\n`);
      stdout("Next: run pnpm install, then replace the charter's placeholder text with what the unit is.\n");
      return 0;
    }
    return usage(command === undefined ? "no command" : `unknown command ${command}`);
  }

  try {
    return await main(args);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof Error ? Reflect.get(error, "code") : undefined;
    if (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS")) return usage(message);
    else {
      stderr(`boundaries: ${message}\n`);
      return 1;
    }
  } finally {
    await closeBundleWorker();
  }
}
