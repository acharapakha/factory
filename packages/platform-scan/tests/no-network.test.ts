// The scan needs no network: the same scan, run in an OS sandbox that denies every network
// operation (sandbox-exec on macOS, a new network namespace on Linux), gives the same result.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { PROVIDER_TOKENS } from "./support/fixtures.ts";

const script = join(import.meta.dirname, "support", "scan-once.ts");
const input = Object.values(PROVIDER_TOKENS).join("\n");

function sandboxed(): string[] {
  if (process.platform === "darwin") {
    return ["sandbox-exec", "-p", "(version 1)(allow default)(deny network*)", process.execPath, script];
  }
  if (process.platform === "linux") return ["unshare", "--user", "--map-root-user", "--net", process.execPath, script];
  throw new Error(`no network sandbox for ${process.platform}`);
}

const run = (command: readonly string[]): unknown =>
  JSON.parse(execFileSync(command[0] as string, command.slice(1), { input, encoding: "utf8", timeout: 60_000 }));

test("a scan in a sandbox without network gives the same findings", () => {
  const open = run([process.execPath, script]);
  assert.deepEqual(run(sandboxed()), open);
  assert.equal((open as { ok: boolean }).ok, true);
});

test("the sandbox does deny network", () => {
  const probe =
    "require('node:net').connect(9, '127.0.0.1').on('error', (e) => { console.log(e.code); process.exit(0); }).on('connect', () => { console.log('connected'); process.exit(0); })";
  const command = sandboxed().slice(0, -2);
  const output = execFileSync(command[0] as string, [...command.slice(1), process.execPath, "-e", probe], {
    encoding: "utf8",
    timeout: 30_000,
  }).trim();
  // Unsandboxed, a closed local port is ECONNREFUSED; denied, the connect fails before that.
  assert.match(output, /^E[A-Z]+$/);
  assert.notEqual(output, "ECONNREFUSED");
});
