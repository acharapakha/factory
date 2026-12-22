// Black-box tests of C5 and its generated calls.ts, through the `boundaries` CLI. Which rule
// each fixture trips is proved by the fixture runner (cli.test.ts); these cover what a
// fixture cannot hold: the generated file against the real SDK and TypeScript, and symlinks.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");
const TSC = join(PACKAGE, "../../../node_modules/.bin/tsc");
const ZONE = "packages/features/flow/src/workflows";

function run(command: string, args: readonly string[], cwd?: string): { status: number | null; stdout: string } {
  const result = spawnSync(command, args, { encoding: "utf8", cwd });
  return { status: result.status, stdout: `${result.stdout}${result.stderr}` };
}

/** The clean fixture tree with one fixture's overlay, in a temporary folder. */
function withTree(fixture: string | undefined, body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-calls-"));
  try {
    cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
    if (fixture !== undefined) cpSync(join(FIXTURES, fixture, "tree"), dir, { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the generated file is code every workflow runs. It must compile against the real SDK
// under the repo's strict settings, pass the purity and bundle checks, and make an
// undeclared name a type error too, so the typecheck backs C5 up.
test("a calls.ts with every kind of call typechecks, bundles and passes C4 and C5; an undeclared name or a child's own signal does not compile", () => {
  withTree("ok-calls-every-kind", (dir) => {
    assert.match(run(process.execPath, [CLI, "generate", "--root", dir]).stdout, /generated: up to date/);
    const gate = run(process.execPath, [CLI, "check", "--only", "C4", "--only", "C5", "--root", dir]);
    assert.equal(gate.status, 0, gate.stdout);
    const bundle = run(process.execPath, [CLI, "bundle", "--root", dir]);
    assert.equal(bundle.status, 0, bundle.stdout);

    // Typecheck the zone as an ES module against the SDK this package installs.
    rmSync(join(dir, ZONE, "clock.ts"));
    symlinkSync(join(PACKAGE, "../node_modules"), join(dir, "node_modules"));
    const manifest = join(dir, "packages/features/package.json");
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), type: "module" }));
    const config = {
      extends: join(PACKAGE, "../../../tsconfig.base.json"),
      compilerOptions: { noEmit: true, types: [] },
      include: [`${ZONE}/**/*.ts`],
    };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config));
    const typed = run(TSC, ["-p", join(dir, "tsconfig.json")]);
    assert.equal(typed.status, 0, typed.stdout);

    const index = join(dir, ZONE, "index.ts");
    writeFileSync(
      index,
      readFileSync(index, "utf8")
        .replace('callActivity("flow.greet.v1"', 'callActivity("flow.nope.v1"')
        .replace("await cancelExternal(", 'await child.signal("flow.any.v1");\n  await cancelExternal('),
    );
    const untyped = run(TSC, ["-p", join(dir, "tsconfig.json")]);
    assert.notEqual(untyped.status, 0);
    assert.match(untyped.stdout, /"flow\.nope\.v1"' is not assignable/);
    // A started child offers no signal of its own: signals go through signalExternal, by declared name.
    assert.match(untyped.stdout, /Property 'signal' does not exist/);
  });
});

// Why: a symlink could lead C5 to read code outside the unit, or hide the zone's real code;
// the fixture runner refuses symlinks, so this is the only place the refusal is proved.
test("C5 reports a symlinked zone file and a symlinked src folder without following them", () => {
  withTree(undefined, (dir) => {
    symlinkSync(join(dir, ZONE, "index.ts"), join(dir, ZONE, "linked.ts"));
    const file = run(process.execPath, [CLI, "check", "--only", "C5", "--root", dir]);
    assert.equal(file.status, 1);
    assert.match(
      file.stdout,
      /^C5 calls-unanalysable packages\/features\/flow\/src\/workflows\/linked\.ts: is a symlink/m,
    );

    rmSync(join(dir, ZONE, "linked.ts"));
    const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
    try {
      cpSync(join(dir, "packages/features/flow/src"), outside, { recursive: true });
      rmSync(join(dir, "packages/features/flow/src"), { recursive: true });
      symlinkSync(outside, join(dir, "packages/features/flow/src"));
      const folder = run(process.execPath, [CLI, "check", "--only", "C5", "--root", dir]);
      assert.equal(folder.status, 1);
      assert.match(folder.stdout, /^C5 calls-unanalysable packages\/features\/flow\/src: is a symlink/m);
      const generate = run(process.execPath, [CLI, "generate", "--root", dir]);
      assert.equal(generate.status, 1);
      assert.match(generate.stdout, /packages\/features\/flow\/src is a symlink/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
