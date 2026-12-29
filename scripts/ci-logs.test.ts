import { expect, onTestFinished, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const workflow = (name: string) => readFileSync(join(root, ".github", "workflows", `${name}.yml`), "utf8");

test("checkout Git settings apply only to checkout steps", () => {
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

test("the package job gives the feature test timeout time to report", () => {
  const features = readFileSync(join(root, "packages/features/package.json"), "utf8");
  const testMs = Number(features.match(/--test-timeout=(\d+)/)?.[1]);
  const jobMinutes = Number(
    workflow("package").match(/^ {2}test:\n(?:.+\n)*? {4}timeout-minutes: (?:\$.* \|\| )?(\d+)(?: \}\})?$/m)?.[1],
  );
  expect(jobMinutes * 60_000 > testMs).toBeTruthy();
});

test("the PostgreSQL runner shows Temporal startup warnings and retains the transcript through the worker proof", () => {
  const bin = mkdtempSync(join(tmpdir(), "postgres-log-"));
  onTestFinished(() => rmSync(bin, { recursive: true, force: true }));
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
    expect(run.error).toBeFalsy();
    expect(run.status, run.stderr).toBe(status);
    const lines = run.stdout.trimEnd().split("\n");
    const proof = lines.indexOf("worker proof");
    expect(proof).not.toBe(-1);
    expect(lines.slice(0, proof).includes(warning), run.stdout).toBeTruthy();
    expect(lines.slice(proof + 1).includes(routine), run.stdout).toBe(status !== 0);
  }
});

for (const [file, rule, input] of [
  ["scripts/security.live.ts", "noUndeclaredEnvVars", "console.log(process.env.UNDECLARED_LINT_TEST);\n"],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: The literal is the lint probe.
  ["packages/domain/policy/tests/critical.test.ts", "noTemplateCurlyInString", 'console.log("${unfamiliar}");\n'],
] as const) {
  test(`lint still applies ${rule} outside its exceptions`, () => {
    const dir = mkdtempSync(join(tmpdir(), "lint-probe-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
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
    expect(lint.error).toBeFalsy();
    expect(lint.status, lint.stderr).toBe(1);
    expect(lint.stderr).toMatch(new RegExp(`lint/suspicious/${rule}`));
  });
}
