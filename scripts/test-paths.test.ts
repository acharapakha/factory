import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { discover, packagesOf } from "../packages/tooling/boundaries/src/workspace.ts";

describe("affected test paths", () => {
  it("maps every workspace export to its source", () => {
    const {
      compilerOptions: { paths },
    } = JSON.parse(readFileSync(new URL("../tsconfig.tests.json", import.meta.url), "utf8"));
    const units = discover(resolve(import.meta.dir, ".."));
    if (!units.ok) throw new Error(units.error);
    const expected = new Set<string>();
    for (const { dir, manifest } of packagesOf(units.value)) {
      for (const subpath of manifest.exports ?? []) {
        const name = manifest.name + subpath.slice(1);
        const source = manifest.reachedTargets?.[subpath]?.[0];
        if (!source) throw new Error(`No source target for ${name} in ${dir}/package.json`);
        const target = [`./${dir}/${source.replace(/^\.\//, "")}`];
        expected.add(name);
        expect(
          paths[name],
          `Add or update this line in tsconfig.tests.json: ${JSON.stringify(name)}: ${JSON.stringify(target)},`,
        ).toEqual(target);
      }
    }
    for (const name of Object.keys(paths)) {
      expect(expected.has(name), `Remove the ${JSON.stringify(name)} line from tsconfig.tests.json`).toBeTrue();
    }
  });
});
