import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const workflow = (name: string) => readFileSync(join(root, ".github", "workflows", `${name}.yml`), "utf8");

describe("ci logs", () => {
  it("checkout Git settings apply only to checkout steps", () => {
    for (const name of ["ci", "package"]) {
      const blocks = workflow(name).split(/^ {6}- /m);
      for (const block of blocks) {
        if (block.startsWith("uses: actions/checkout@")) {
          expect(block).toMatch(/^ {10}GIT_CONFIG_KEY_0: init\.defaultBranch$/m);
          expect(block).toMatch(/^ {10}GIT_CONFIG_KEY_1: advice\.detachedHead$/m);
        } else {
          expect(block, name).not.toMatch(/GIT_CONFIG_(COUNT|KEY|VALUE)/);
        }
      }
    }
  });

  it("the shared test job gives the feature test timeout time to report", () => {
    const features = readFileSync(join(root, "packages/features/package.json"), "utf8");
    expect(features).toMatch(/"test": "bun test /);
    const testMs = Number(features.match(/--(?:test-)?timeout(?:=| )(\d+)/)?.[1] ?? 5000);
    const jobMinutes = Number(
      workflow("ci").match(/^ {2}test:\n(?:.+\n)*? {4}timeout-minutes: (?:\$.* \|\| )?(\d+)(?: \}\})?$/m)?.[1],
    );
    expect(jobMinutes * 60_000 > testMs).toBeTruthy();
  });
});
