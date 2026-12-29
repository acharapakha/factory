import { expect, onTestFinished, test } from "bun:test";
import { channel } from "node:diagnostics_channel";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { type BundleResult, FIXTURES_DIR, linkWorkspace, matchResults, runGate } from "../src/index.ts";

const zones = ["packages/features/a", "packages/features/b"] as const;
const requested = zones.map((zone) => ({ zone, entry: `/w/${zone}/src/workflows/index.ts` }));
const result = (i: 0 | 1): BundleResult => ({
  zone: zones[i],
  entry: `/w/${zones[i]}/src/workflows/index.ts`,
  modules: [],
  others: [],
});

// Why: a zone whose result the worker dropped would otherwise pass unchecked.
test("C7 refuses worker output that misses a zone's result", () => {
  expect(() => matchResults(requested, [result(0)])).toThrow(/exactly one result per zone entry/);
});

// Why: a result for the wrong entry, or two for one, proves nothing about the zone asked for.
test("C7 refuses worker output that repeats or reorders results", () => {
  expect(() => matchResults(requested, [result(0), result(0)])).toThrow(/exactly one result per zone entry/);
  expect(() => matchResults(requested, [result(1), result(0)])).toThrow(/exactly one result per zone entry/);
  if (matchResults(requested, [result(0), result(1)]).length !== 2) expect.unreachable();
});

// Why: posting to a worker that exited between requests silently drops the next bundle.
test("C7 starts a fresh worker after an idle exit", async () => {
  const root = mkdtempSync(join(tmpdir(), "boundaries-idle-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(FIXTURES_DIR, "clean"), root, { recursive: true });
  linkWorkspace(root);

  const workers: Worker[] = [];
  const starts = channel("worker_threads");
  function record(event: unknown): void {
    if (event && typeof event === "object" && "worker" in event && event.worker instanceof Worker)
      workers.push(event.worker);
  }
  starts.subscribe(record);
  onTestFinished(() => starts.unsubscribe(record));
  if ((await runGate(root, ["C7"])).state !== "passed") expect.unreachable();
  const first = workers[0];
  if (!first) expect.unreachable();
  await first.terminate();
  const next = await runGate(root, ["C7"]);
  expect(next.state, JSON.stringify(next.outcomes)).toBe("passed");
  if (workers.length !== 2) expect.unreachable();
});

// Why: generated validators grow with the contracts. Size alone must not make them unreadable,
// and a forbidden name at the very end of such a file must still be found.
test("C7 reads a large generated file to its end", async () => {
  const root = mkdtempSync(join(tmpdir(), "boundaries-large-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  // Without a workflow zone nothing is bundled, so only the scan runs.
  for (const path of ["pnpm-workspace.yaml", "packages/contracts"])
    cpSync(join(FIXTURES_DIR, "clean", path), join(root, path), { recursive: true });
  const file = join(root, "packages/contracts/kernel/src/generated.js");
  const code = "a(b, c);\n".repeat(60_000);

  writeFileSync(file, code);
  const large = await runGate(root, ["C7"]);
  expect(large.state, JSON.stringify(large.outcomes)).toBe("passed");

  writeFileSync(file, `${code}options["ignore" + "Modules"] = [];\n`);
  const hidden = await runGate(root, ["C7"]);
  if (hidden.state !== "failed") expect.unreachable();
  expect(JSON.stringify(hidden.outcomes)).toMatch(/generated\.js.*names the bundler's ignoreModules/);
});

test("C7 keeps scanning when incomplete candidate lists exceed the value or length limit", async () => {
  const root = mkdtempSync(join(tmpdir(), "boundaries-candidates-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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
    await (async () => {
      writeFileSync(file, lines.join("\n"));
      const run = await runGate(root, ["C7"]);
      expect(run.state, JSON.stringify(run.outcomes)).toBe("passed");
    })();
  }
});
