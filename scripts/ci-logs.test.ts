import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const workflow = (name: string) => readFileSync(join(root, ".github", "workflows", `${name}.yml`), "utf8");

test("checkout Git settings apply only to checkout steps", () => {
  for (const name of ["ci", "package"]) {
    const blocks = workflow(name).split(/^ {6}- /m);
    for (const block of blocks) {
      if (block.startsWith("uses: actions/checkout@")) {
        assert.match(block, /^ {10}GIT_CONFIG_KEY_0: init\.defaultBranch$/m);
        assert.match(block, /^ {10}GIT_CONFIG_KEY_1: advice\.detachedHead$/m);
      } else {
        assert.doesNotMatch(block, /GIT_CONFIG_(COUNT|KEY|VALUE)/, name);
      }
    }
  }
});

test("the package job gives the feature test timeout time to report", () => {
  const features = readFileSync(join(root, "packages/features/package.json"), "utf8");
  const testMs = Number(features.match(/--test-timeout=(\d+)/)?.[1]);
  const jobMinutes = Number(
    workflow("package").match(/^ {2}test:\n(?:.+\n)*? {4}timeout-minutes: (?:\$.* \|\| )?(\d+)(?: \}\})?$/m)?.[1],
  );
  assert.ok(jobMinutes * 60_000 > testMs);
});

test("the PostgreSQL runner shows Temporal startup warnings and retains the transcript through the worker proof", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "postgres-log-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const routine = "Temporal schema is up to date.";
  const warning = `${routine} Warning: startup took longer than expected`;
  const stub = (name: string, body: string) =>
    writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });
  stub(
    "docker",
    `case " $* " in
      *" run "*" temporal-schema "*) printf '%s\\n' "$ROUTINE" "$WARNING";;
      *" port "*) echo localhost:1234;;
      *" run -d "*) echo broker;;
    esac`,
  );
  stub("tar", "cat >/dev/null");
  stub("timeout", 'shift\nexec "$@"');
  stub(
    "node",
    `case " $* " in
      *" apps/worker/tests/item-start.live.ts "*) echo 'worker proof'; exit "$PROOF_STATUS";;
    esac`,
  );
  for (const status of [0, 7]) {
    const run = spawnSync("bash", ["packages/platform-db/tests/postgres.sh"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        ROUTINE: routine,
        WARNING: warning,
        PROOF_STATUS: String(status),
      },
      timeout: 10_000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, status, run.stderr);
    const lines = run.stdout.trimEnd().split("\n");
    const proof = lines.indexOf("worker proof");
    assert.notEqual(proof, -1);
    assert.ok(lines.slice(0, proof).includes(warning), run.stdout);
    assert.equal(lines.slice(proof + 1).includes(routine), status !== 0, run.stdout);
  }
});

for (const [file, rule, input] of [
  ["scripts/security.live.ts", "noUndeclaredEnvVars", "console.log(process.env.UNDECLARED_LINT_TEST);\n"],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: The literal is the lint probe.
  ["packages/domain/policy/tests/critical.test.ts", "noTemplateCurlyInString", 'console.log("${unfamiliar}");\n'],
] as const) {
  test(`lint still applies ${rule} outside its exceptions`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "lint-probe-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const config of ["biome.json", "turbo.json"]) copyFileSync(join(root, config), join(dir, config));
    const generated = "packages/tooling/boundaries/generated";
    cpSync(join(root, generated), join(dir, generated), { recursive: true });
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), readFileSync(join(root, file), "utf8") + input);
    const lint = spawnSync(
      join(root, "node_modules", ".bin", "biome"),
      ["lint", "--error-on-warnings", "--vcs-enabled=false", file],
      { cwd: dir, encoding: "utf8" },
    );
    assert.ifError(lint.error);
    assert.equal(lint.status, 1, lint.stderr);
    assert.match(lint.stderr, new RegExp(`lint/suspicious/${rule}`));
  });
}
