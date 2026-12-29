import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type BundleRequest,
  type BundleResult,
  createBundleSender,
  FIXTURES_DIR,
  linkWorkspace,
  matchResults,
  runGate,
} from "@acharapakha/factory-tooling/boundaries";

import { commands } from "./gate.ts";

const zones = ["packages/features/a", "packages/features/b"] as const;
const requested = zones.map((zone) => ({ zone, entry: `/w/${zone}/src/workflows/index.ts` }));
const result = (i: 0 | 1): BundleResult => ({
  zone: zones[i],
  entry: `/w/${zones[i]}/src/workflows/index.ts`,
  modules: [],
  others: [],
});

describe("bundle", () => {
  // Why: a zone whose result the worker dropped would otherwise pass unchecked.
  it("C7 refuses worker output that misses a zone's result", () => {
    expect(() => matchResults(requested, [result(0)])).toThrow(/exactly one result per zone entry/);
  });

  // Why: a result for the wrong entry, or two for one, proves nothing about the zone asked for.
  it("C7 refuses worker output that repeats or reorders results", () => {
    expect(() => matchResults(requested, [result(0), result(0)])).toThrow(/exactly one result per zone entry/);
    expect(() => matchResults(requested, [result(1), result(0)])).toThrow(/exactly one result per zone entry/);
    if (matchResults(requested, [result(0), result(1)]).length !== 2) expect.unreachable();
  });

  // Why: posting to a worker that exited between requests silently drops the next bundle.
  describe("worker lifecycle", () => {
    let root: string;
    const senders: ReturnType<typeof createBundleSender>[] = [];
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "boundaries-idle-"));
    });
    afterEach(async () => {
      try {
        for (const sender of senders.splice(0).reverse()) await sender.close();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it("C7 starts a fresh worker after an idle exit", async () => {
      cpSync(join(FIXTURES_DIR, "clean"), root, { recursive: true });
      linkWorkspace(root);

      class FakeWorker extends EventEmitter {
        ref() {}
        unref() {}
        async terminate() {
          this.emit("exit", 0);
          return 0;
        }
        postMessage(request: BundleRequest) {
          void commands.bundle?.(request).then((results) => this.emit("message", { results }));
        }
      }
      const workers: FakeWorker[] = [];
      const sender = createBundleSender(() => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      });
      senders.push(sender);
      const firstRun = await runGate(root, ["C7"], { bundle: sender.send });
      expect(firstRun.state, JSON.stringify(firstRun.outcomes)).toBe("passed");
      const first = workers[0];
      if (!first) expect.unreachable();
      await first.terminate();
      const next = await runGate(root, ["C7"], { bundle: sender.send });
      expect(next.state, JSON.stringify(next.outcomes)).toBe("passed");
      if (workers.length !== 2) expect.unreachable();
    });
  });

  describe("bundle source scanning", () => {
    let root: string;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "boundaries-scan-"));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // Why: generated validators grow with the contracts. Size alone must not make them unreadable,
    // and a forbidden name at the very end of such a file must still be found.
    it("C7 reads a large generated file to its end", async () => {
      // Without a workflow zone nothing is bundled, so only the scan runs.
      for (const path of ["pnpm-workspace.yaml", "packages/contracts"])
        cpSync(join(FIXTURES_DIR, "clean", path), join(root, path), { recursive: true });
      const file = join(root, "packages/contracts/kernel/src/generated.js");
      const code = "a(b, c);\n".repeat(60_000);

      writeFileSync(file, code);
      const large = await runGate(root, ["C7"], commands);
      expect(large.state, JSON.stringify(large.outcomes)).toBe("passed");

      writeFileSync(file, `${code}options["ignore" + "Modules"] = [];\n`);
      const hidden = await runGate(root, ["C7"], commands);
      if (hidden.state !== "failed") expect.unreachable();
      expect(JSON.stringify(hidden.outcomes)).toMatch(/generated\.js.*names the bundler's ignoreModules/);
    });

    it("C7 keeps scanning when incomplete candidate lists exceed the value or length limit", async () => {
      for (const path of ["pnpm-workspace.yaml", "packages/contracts"])
        cpSync(join(FIXTURES_DIR, "clean", path), join(root, path), { recursive: true });
      const file = join(root, "packages/contracts/kernel/src/candidates.ts");
      const cases = {
        "parameter names shared by nine functions": [
          `function format(key: string, value: string) { return \`\${key}=\${value}\`; }`,
          ...Array.from(
            { length: 9 },
            (_, i) => `function entry${i}() { const key = "k${i}"; const value = "v${i}"; return format(key, value); }`,
          ),
        ],
        "a name with a late unknown initializer": [
          ...Array.from({ length: 65 }, (_, i) => `function entry${i}() { const key = "k${i}"; return key; }`),
          "function last() { const key = readKey(); return key; }",
        ],
        "a long candidate with an incomplete join separator": [
          'function format(value: string) { return ["a", ""].join(value); }',
          `function entry() { const value = "${"x".repeat(4096)}"; return format(value); }`,
        ],
      };
      for (const [name, lines] of Object.entries(cases)) {
        writeFileSync(file, lines.join("\n"));
        const run = await runGate(root, ["C7"], commands);
        expect(run.state, `${name}: ${JSON.stringify(run.outcomes)}`).toBe("passed");
      }
    });
  });
});
