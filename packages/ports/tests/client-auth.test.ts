import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function runConformance(fault: string) {
  const fixture = fileURLToPath(new URL("./fixtures/client-auth.ts", import.meta.url));
  const env = { ...process.env, CLIENT_AUTH_FAULT: fault };
  Reflect.deleteProperty(env, "NODE_TEST_CONTEXT");
  const child = spawnSync(process.execPath, ["--test", fixture], {
    encoding: "utf8",
    env,
  });
  if (child.error) throw child.error;
  return child;
}

test("client auth conformance accepts a valid binding", () => {
  const child = runConformance("");
  assert.equal(child.status, 0);
  assert.ok(child.stdout.includes("one login expires at the boundary"), "expected the conformance suite to run");
});

for (const [fault, diagnostic] of [
  ["missing", "refuses a missing login"],
  ["revoked", "refuses a revoked login"],
  ["invalidRecord", "refuses an invalid stored record"],
  ["expiry", "expires at the boundary"],
  ["invalid principal", "returned an invalid client principal"],
  ["delegated owner", "delegated caller returned as the verified owner"],
  ["run-origin owner", "runOrigin caller returned as the verified owner"],
  ["result", "disclosed a bearer token in a result"],
  ["thrown error", "disclosed a bearer token in an error"],
  ["stdout", "disclosed a bearer token in output"],
  ["stderr", "disclosed a bearer token in output"],
] as const) {
  test(`client auth conformance catches ${fault}`, () => {
    const child = runConformance(fault);
    assert.equal(child.status, 1);
    const output = child.stdout + child.stderr;
    assert.ok(output.includes(diagnostic), "expected the conformance failure");
    assert.ok(!output.includes("client-auth-conformance-canary-"), "conformance output exposed the canary");
  });
}
