// Black-box tests of `sim gen` and `sim check`, run as a developer runs them: a process over a
// temporary workspace, judged by its exit code, its output, and what the compiler says about the
// files it wrote.

import { describe, expect, it } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES, sim, withWorkspace } from "./harness.ts";
import { typecheck } from "./typecheck.ts";

const UNIT = "packages/domain/runs";
const MACHINES = `${UNIT}/machines`;
const STAGED = "packages/tooling/sim/machines/domain-runs";

/** Writes `<dir>/<name>.machine.json`: the fixture of that name, or `body`. */
function placeMachine(root: string, folder: string, name: string, body?: unknown): void {
  const dir = join(root, folder);
  mkdirSync(dir, { recursive: true });
  // A folder inside a package is a unit by its charter.
  if (folder.endsWith("/machines")) writeFileSync(join(dirname(dir), "CHARTER.md"), "");
  const target = join(dir, `${name}.machine.json`);
  if (body === undefined) cpSync(join(FIXTURES, "machines", `${name}.machine.json`), target);
  else writeFileSync(target, `${JSON.stringify(body, null, 2)}\n`);
}

function tsc(root: string, files: readonly string[]): { status: number | null; out: string } {
  const base = join(import.meta.dirname, "../../../../tsconfig.base.json");
  const config = join(root, "tsconfig.json");
  writeFileSync(
    config,
    JSON.stringify({
      extends: base,
      compilerOptions: { noEmit: true, types: [] },
      files: files.map((f) => join(root, f)),
    }),
  );
  const generated = readdirSync(join(root, UNIT, "src/machines")).map((file) => join(root, UNIT, "src/machines", file));
  return typecheck(config, [...files.map((file) => join(root, file)), ...generated], base);
}

describe("gen", () => {
  // Why: the generated table is what every domain builds its transition function on; if it does not
  // compile under the repo's strict settings, or its types do not narrow ids to their states, no
  // domain can use it. The consumer file is the shape a domain writes.
  it("sim gen turns a unit's machine files into tables that typecheck and narrow", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      placeMachine(root, MACHINES, "run");
      const run = await sim("gen", "--root", root);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout).toMatch(/wrote packages\/domain\/runs\/src\/machines\/logical_turn\.generated\.ts/);
      expect(run.stdout).toMatch(/wrote packages\/domain\/runs\/src\/machines\/run\.generated\.ts/);
      writeFileSync(
        join(root, UNIT, "src/use.ts"),
        [
          'import { LOGICAL_TURN_INITIAL, type LogicalTurnTransitionId, type ToOf, type FromOf, type EventOf } from "./machines/logical_turn.generated.ts";',
          'import { type RunGuard, runStep } from "./machines/run.generated.ts";',
          'export const start: "reserved" = LOGICAL_TURN_INITIAL;',
          'export const to: ToOf<"reserved.commit.committed"> = "committed";',
          'export const from: FromOf<"reserved.commit.committed"> = "reserved";',
          'export const event: EventOf<"reserved.commit.committed"> = "commit";',
          "// @ts-expect-error not a transition of the file",
          'export const bad: LogicalTurnTransitionId = "committed.commit.reserved";',
          'export const guard: RunGuard = "provider_eligible";',
          'export const hit = runStep("idle", "admit_requested", (g: RunGuard) => g === "input_available_not_paused");',
          "",
        ].join("\n"),
      );
      const typed = tsc(root, [`${UNIT}/src/use.ts`]);
      expect(typed.status, typed.out).toBe(0);
    });
  });

  // Why: the step function must pick transitions exactly as the validated file does (file order,
  // first true guard, unguarded fires, unaccepted is null), or the code and the model diverge.
  it("the generated step function follows the file's order and guards", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      placeMachine(root, MACHINES, "pair", {
        initial: "open",
        states: ["open", "shut"],
        final: ["shut"],
        events: ["close"],
        transitions: [
          { from: "open", event: "close", to: "shut", guard: "forced" },
          { from: "open", event: "close", to: "shut", guard: "asked" },
        ],
      });
      if ((await sim("gen", "--root", root)).status !== 0) expect.unreachable();
      const url = (name: string): string => pathToFileURL(join(root, UNIT, `src/machines/${name}.generated.ts`)).href;
      const lt: unknown = await import(url("logical_turn"));
      const pair: unknown = await import(url("pair"));
      type StepFn = (tag: string, type: string, guard: (g: string) => boolean) => { id: string; to: string } | null;
      const step = (mod: unknown, name: string): StepFn => {
        if (!(typeof mod === "object" && mod !== null && name in mod)) expect.unreachable();
        const fn: unknown = Reflect.get(mod, name);
        if (!(typeof fn === "function")) expect.unreachable();
        return (tag, type, guard) => Reflect.apply(fn, undefined, [tag, type, guard]);
      };
      const ltStep = step(lt, "logicalTurnStep");
      expect(ltStep("reserved", "commit", () => true)).toStrictEqual({
        id: "reserved.commit.committed",
        to: "committed",
      });
      expect(ltStep("reserved", "commit", () => false)).toStrictEqual({
        id: "reserved.commit.reserved",
        to: "reserved",
      });
      expect(ltStep("committed", "commit", () => true)).toBe(null);
      const pairStep = step(pair, "pairStep");
      expect(pairStep("open", "close", (g) => g === "asked")).toStrictEqual({
        id: "open.close.shut.when_asked",
        to: "shut",
      });
      expect(pairStep("open", "close", () => false)).toBe(null);
    });
  });

  // Why: freshness is what keeps the committed table equal to the validated file; an edited machine
  // file that nobody regenerated must stop the gate, not ship a stale table.
  it("editing a machine file without regenerating fails sim check and sim gen --check", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      if ((await sim("gen", "--root", root)).status !== 0) expect.unreachable();
      if ((await sim("check", "--root", root)).status !== 0) expect.unreachable();
      const file = join(root, UNIT, "machines/logical_turn.machine.json");
      writeFileSync(file, readFileSync(file, "utf8").replaceAll('"nothing_presented"', '"nothing_shown"'));
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(
        /packages\/domain\/runs\/src\/machines\/logical_turn\.generated\.ts: fresh: differs from its machine file; run `sim gen`/,
      );
      if ((await sim("gen", "--check", "--root", root)).status !== 1) expect.unreachable();
    });
  });

  // Why: machine files and scenarios go into a public repo; a description that still points at
  // private planning material must fail the gate before it is merged.
  it("a machine file that names a private design document fails sim check", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      const file = join(root, UNIT, "machines/logical_turn.machine.json");
      const body: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!(typeof body === "object" && body !== null)) expect.unreachable();
      placeMachine(root, MACHINES, "logical_turn", {
        ...body,
        description: "Logical turn, as A9.md \u00a72 designs it.",
      });
      if ((await sim("gen", "--root", root)).status !== 0) expect.unreachable();
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/logical_turn\.machine\.json: public-text: remove .*"A9"/);
    });
  });

  // Why: units may share a package; a folder there that sim did not see would keep a stale table and
  // hide a staged copy of its machine.
  it("a folder with a charter inside a package is a unit with machines of its own", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, "packages/tooling/sim/machines/feature-ship", "run");
      placeMachine(root, "packages/features/ship/machines", "logical_turn");
      expect((await sim("gen", "--root", root)).stdout).toMatch(
        /wrote packages\/features\/ship\/src\/machines\/logical_turn\.gen/,
      );
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/move it to packages\/features\/ship\/machines\/run\.machine\.json/);
    });
  });

  // Why: a staged file left behind once its owner unit exists becomes a second, unchecked copy of
  // the machine; the check names where it belongs.
  it("a staged machine file whose owner unit exists fails sim check", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, STAGED, "logical_turn");
      if ((await sim("check", "--root", root)).status !== 0) expect.unreachable();
      mkdirSync(join(root, UNIT), { recursive: true });
      writeFileSync(join(root, UNIT, "CHARTER.md"), "");
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(
        /logical_turn\.machine\.json: staged-placement: its owner exists; move it to packages\/domain\/runs\/machines\/logical_turn\.machine\.json/,
      );
    });
  });

  // Why: a machine file the statechart tool rejects is not a validated model; check must say so.
  it("a machine file that does not validate fails sim check", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, STAGED, "orphan", {
        initial: "a",
        states: ["a", "b", "c"],
        final: ["b"],
        events: ["go"],
        transitions: [{ from: "a", event: "go", to: "b" }],
      });
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/orphan\.machine\.json: validate: .*"c"/);
    });
  });

  // Why: gen writes and removes files under each unit's src/machines; a symlink there or above it
  // would redirect those writes and removals outside the unit, so gen must refuse before touching anything.
  it("sim gen refuses a symlinked src/machines or a symlinked ancestor, and writes nothing", async () => {
    for (const linked of ["src/machines", "src"]) {
      await withWorkspace(async (root) => {
        placeMachine(root, MACHINES, "logical_turn");
        const outside = mkdtempSync(join(tmpdir(), "sim-outside-"));
        try {
          // What gen would see as the unit's src/machines: a generated file it would remove as orphaned.
          const machinesDir = linked === "src" ? join(outside, "machines") : outside;
          mkdirSync(machinesDir, { recursive: true });
          writeFileSync(join(machinesDir, "stale.generated.ts"), "export {};\n");
          mkdirSync(dirname(join(root, UNIT, linked)), { recursive: true });
          symlinkSync(outside, join(root, UNIT, linked));
          const run = await sim("gen", "--root", root);
          expect(run.status, run.stdout).toBe(1);
          expect(run.stdout).toMatch(new RegExp(`packages/domain/runs/${linked}: symlink: `));
          if (!existsSync(join(machinesDir, "stale.generated.ts")))
            expect.unreachable("a file outside the unit was removed");
          expect(
            readdirSync(machinesDir).filter((f) => f.endsWith(".generated.ts")),
            "gen wrote through the symlink",
          ).toStrictEqual(["stale.generated.ts"]);
        } finally {
          rmSync(outside, { recursive: true, force: true });
        }
      });
    }
  });

  // Why: a unit folder name with a backslash reads as two path segments on some systems, so the
  // symlink walk could miss a link under it; gen refuses such a unit before writing anything.
  it("sim gen refuses a unit whose folder name holds a backslash", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, "packages/foo\\bar/machines", "logical_turn");
      const run = await sim("gen", "--root", root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/packages\/foo\\bar: unit-name: /);
      expect(existsSync(join(root, "packages/foo\\bar/src"))).toBe(false);
    });
  });

  // Why: the public-text rule reads what a JSON parser reads; an escaped reference in the raw text
  // is the same text once decoded and must not slip past.
  it("an escaped private reference in a machine file fails sim check", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      const file = join(root, MACHINES, "logical_turn.machine.json");
      const raw = readFileSync(file, "utf8").replace(
        /"description": "[^"]*"/,
        '"description": "see \\u0041\\u0039.md"',
      );
      writeFileSync(file, raw);
      if ((await sim("gen", "--root", root)).status !== 0) expect.unreachable();
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/logical_turn\.machine\.json: public-text: remove .*"A9"/);
    });
  });

  // Why: a scenario that is not JSON cannot be scanned for private text; check must fail on it.
  it("a scenario that is not valid JSON fails sim check", async () => {
    await withWorkspace(async (root) => {
      mkdirSync(join(root, "packages/tooling/sim/scenarios"), { recursive: true });
      writeFileSync(join(root, "packages/tooling/sim/scenarios/broken.json"), "{ not json");
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/broken\.json: scenario-file: not valid JSON/);
    });
  });

  // Why: a JSON parser keeps only the last of two equal keys, so text in the earlier one would be
  // neither checked nor used; a machine file with a repeated key is refused.
  it("a machine file with a repeated key fails sim check and sim gen", async () => {
    await withWorkspace(async (root) => {
      placeMachine(root, MACHINES, "logical_turn");
      const file = join(root, MACHINES, "logical_turn.machine.json");
      const raw = readFileSync(file, "utf8").replace(
        '"description": ',
        '"description": "see A9.md",\n  "description": ',
      );
      writeFileSync(file, raw);
      const checked = await sim("check", "--root", root);
      if (checked.status !== 1) expect.unreachable();
      expect(checked.stdout).toMatch(/logical_turn\.machine\.json: machine-file: repeated key "description"/);
      if ((await sim("gen", "--root", root)).status !== 1) expect.unreachable();
    });
  });
});
