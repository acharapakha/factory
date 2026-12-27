import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const folder = "deploy/local/test";

// Why: a file or a test that belongs to no part, or a part that CI doesn't start, would be left out without a word.
test("CI runs every launcher test in exactly one part", (t) => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const job = ci.split("\n  launcher-tests:\n")[1]?.split(/\n {2}\w/)[0] ?? "";
  const parts = /part: \[(.+)\]/.exec(job)?.[1]?.split(", ") ?? [];
  const bin = mkdtempSync(join(tmpdir(), "launcher-parts-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, "node"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  const started = parts.map((part) => {
    const run = spawnSync(join(root, folder, "launcher.sh"), [part], {
      encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim().split("\n").slice(1);
  });
  const whole = started.filter((args) => !args.some((arg) => arg.startsWith("--"))).flat();
  const divided = started.filter((args) => args.some((arg) => arg.startsWith("--")));
  // Two parts divide one file: the first runs the tests that match, the second those that don't.
  const [[pick, file] = [], [leave, same] = [], ...more] = divided;
  assert.deepEqual([same, more], [file, []]);
  assert.equal(pick?.replace("--test-name-pattern=", ""), leave?.replace("--test-skip-pattern=", ""));
  // A file is named by a job of its own, or it runs in a part.
  const others = ci.replace(job, "");
  const files = readdirSync(join(root, folder))
    .filter((name) => /\.test\.\w+$/.test(name))
    .map((name) => `${folder}/${name}`)
    .filter((path) => !new RegExp(`- run: (node )?${path}`).test(others));
  assert.deepEqual([...whole, file].sort(), files.sort());
});
