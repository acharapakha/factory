import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import type { Answer } from "@acharapakha/factory-testkit-processes";
import type { OpenApiDocument } from "../scripts/baseline.ts";
import { COMPAT_CASES, run, withCompatBase } from "./negative-fixture.ts";

const OASDIFF_BIN = "oasdiff-matrix";

type MatrixComponents = {
  schemas: {
    Item_v1: { properties: Record<string, unknown>; required: string[] };
    Status_v1: { enum: string[] };
  };
};

function matrixComponents(path: string) {
  const doc: OpenApiDocument & { components: MatrixComponents } = JSON.parse(readFileSync(path, "utf8"));
  return doc.components.schemas;
}

describe("negative matrix programs", () => {
  for (const c of COMPAT_CASES) {
    if (c.oasdiffBreaks) {
      it(`compat matrix (real oasdiff): ${c.name} fails with breaking`, () => {
        const answer = (args: readonly string[]): Answer => {
          if (args[0] === "--version") return { stdout: "oasdiff version 1.46.0\n" };
          expect(args.slice(0, 4)).toEqual(["breaking", "--fail-on", "WARN", "--severity-levels"]);
          const [, , , , , base, current] = args;
          if (!base || !current) throw new Error("Missing oasdiff inputs");
          const before = matrixComponents(base);
          const after = matrixComponents(current);
          if (!before.Item_v1 || !after.Item_v1) return {};
          const removed = Object.keys(before.Item_v1.properties).find((key) => !(key in after.Item_v1.properties));
          const required = after.Item_v1.required.find((key) => !before.Item_v1.required.includes(key));
          const newOutput = after.Status_v1.enum.find((value) => !before.Status_v1.enum.includes(value));
          if (removed) return { status: 1, stdout: `removed property ${removed}` };
          if (required) return { status: 1, stdout: `new required property ${required}` };
          if (newOutput) return { status: 1, stdout: `new response enum value ${newOutput}` };
          return {};
        };
        withCompatBase((dir) => {
          c.mutate(dir);
          const r = run(
            ["compat", "--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN, "--json"],
            (bin, args) => {
              expect(bin).toBe(OASDIFF_BIN);
              const { status = 0, stdout = "", stderr = "" } = answer(args);
              return { status, stdout, stderr };
            },
          );
          expect(r.code, `expected ${c.name} to fail with real oasdiff, got ${r.out} ${r.err}`).toBe(1);
          if (!r.findings.some((f) => f.rule === "breaking"))
            expect.unreachable(`expected breaking in ${JSON.stringify(r.findings)}`);
        });
      });
    }
  }
});
