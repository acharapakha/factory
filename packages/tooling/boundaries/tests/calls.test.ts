// Black-box tests of C5 and its generated calls.ts, through the `boundaries` CLI. Which rule
// each fixture trips is proved by the fixture runner (cli.test.ts); these cover what a
// fixture cannot hold: the generated file against the real SDK and TypeScript, and symlinks.

import { describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { collectBundleModules } from "@acharapakha/factory-tooling/boundaries";
import { boundaries, invoke } from "./gate.ts";
import { typecheck } from "./typescript.ts";

const PACKAGE = join(import.meta.dirname, "..");
const FIXTURES = join(PACKAGE, "fixtures");
const ZONE = "packages/features/flow/src/workflows";

/** The clean fixture tree with one fixture's overlay, in a temporary folder. */
async function withTree(fixture: string | undefined, body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-calls-"));
  try {
    cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
    if (fixture !== undefined) cpSync(join(FIXTURES, fixture, "tree"), dir, { recursive: true });
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("calls", () => {
  // Why: the generated file is code every workflow runs. It must compile against the real SDK
  // under the repo's strict settings, pass the purity and bundle checks, and make an
  // undeclared name a type error too, so the typecheck backs C5 up.
  it("a calls.ts with every kind of call typechecks, bundles and passes C4 and C5; an undeclared name or a child's own signal does not compile", async () => {
    await withTree("ok-calls-every-kind", async (dir) => {
      expect((await boundaries("generate", "--root", dir)).stdout).toMatch(/generated: up to date/);
      const gate = await boundaries("check", "--only", "C4", "--only", "C5", "--root", dir);
      expect(gate.status, gate.stdout).toBe(0);
      const bundle = await invoke({ bundle: collectBundleModules }, undefined, "bundle", "--root", dir);
      expect(bundle.status, bundle.stdout).toBe(0);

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
      const typed = typecheck(join(dir, "tsconfig.json"));
      expect(typed.status, typed.stdout).toBe(0);

      const index = join(dir, ZONE, "index.ts");
      writeFileSync(
        index,
        readFileSync(index, "utf8")
          .replace('callActivity("flow.greet.v1"', 'callActivity("flow.nope.v1"')
          .replace("await cancelExternal(", 'await child.signal("flow.any.v1");\n  await cancelExternal('),
      );
      const untyped = typecheck(join(dir, "tsconfig.json"));
      expect(untyped.status).not.toBe(0);
      expect(untyped.stdout).toMatch(/"flow\.nope\.v1"' is not assignable/);
      // A started child offers no signal of its own: signals go through signalExternal, by declared name.
      expect(untyped.stdout).toMatch(/Property 'signal' does not exist/);
    });
  }, 10_000);

  // Why: a symlink could lead C5 to read code outside the unit, or hide the zone's real code;
  // the fixture runner refuses symlinks, so this is the only place the refusal is proved.
  it("C5 reports a symlinked zone file and a symlinked src folder without following them", async () => {
    await withTree(undefined, async (dir) => {
      symlinkSync(join(dir, ZONE, "index.ts"), join(dir, ZONE, "linked.ts"));
      const file = await boundaries("check", "--only", "C5", "--root", dir);
      expect(file.status).toBe(1);
      expect(file.stdout).toMatch(
        /^C5 calls-unanalysable packages\/features\/flow\/src\/workflows\/linked\.ts: is a symlink/m,
      );

      rmSync(join(dir, ZONE, "linked.ts"));
      const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
      try {
        cpSync(join(dir, "packages/features/flow/src"), outside, { recursive: true });
        rmSync(join(dir, "packages/features/flow/src"), { recursive: true });
        symlinkSync(outside, join(dir, "packages/features/flow/src"));
        const folder = await boundaries("check", "--only", "C5", "--root", dir);
        expect(folder.status).toBe(1);
        expect(folder.stdout).toMatch(/^C5 calls-unanalysable packages\/features\/flow\/src: is a symlink/m);
        const generate = await boundaries("generate", "--root", dir);
        expect(generate.status).toBe(1);
        expect(generate.stdout + generate.stderr).toMatch(/packages\/features\/flow\/src is a symlink/);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    });
  });
});
