import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function runConformance(fault: string) {
  const fixture = fileURLToPath(new URL("./fixtures/client-auth.ts", import.meta.url));
  const env = { ...process.env, CLIENT_AUTH_FAULT: fault };
  Reflect.deleteProperty(env, "NODE_TEST_CONTEXT");
  const child = spawnSync(process.execPath, ["--test", "--test-reporter=tap", fixture], {
    encoding: "utf8",
    env,
  });
  if (child.error) throw child.error;
  return child;
}

test("client auth conformance accepts a valid binding", () => {
  const child = runConformance("");
  expect(child.status).toBe(0);
  expect(
    child.stdout.includes("one login expires at the boundary"),
    "expected the conformance suite to run",
  ).toBeTruthy();
});

for (const [fault, ...diagnostics] of [
  ["missing", "refuses a missing login"],
  ["revoked", "refuses a revoked login"],
  ["invalidRecord", "refuses an invalid stored record"],
  ["expiry", "expires at the boundary"],
  ["accepts any token", "refuses a wrong bearer token"],
  ["invalid principal", "returned an invalid client principal"],
  [
    "every human is an owner",
    "unverifiedHuman caller returned as the verified owner",
    "relayedHuman caller returned as the verified owner",
  ],
  [
    "broken clock",
    ...["negative infinity", "positive infinity", "NaN", "a throw"].map(
      (name) => new RegExp(`not ok \\d+ - client auth reports an unavailable clock on ${name}`),
    ),
  ],
  ["delegated owner", "delegated caller returned as the verified owner"],
  ["run-origin owner", "runOrigin caller returned as the verified owner"],
  ["result", "disclosed a bearer token in a result"],
  ["thrown error", "disclosed a bearer token in an error"],
  ["stdout", "disclosed a bearer token in output"],
  ["stderr", "disclosed a bearer token in output"],
  ["base64", "disclosed a bearer token in output"],
] as const) {
  test(`client auth conformance catches ${fault}`, () => {
    const child = runConformance(fault);
    expect(child.status).toBe(1);
    const output = child.stdout + child.stderr;
    for (const diagnostic of diagnostics) {
      expect(
        typeof diagnostic === "string" ? output.includes(diagnostic) : diagnostic.test(output),
        "expected the conformance failure",
      ).toBeTruthy();
    }
    expect(!output.includes("client-auth-conformance-canary-"), "conformance output exposed the canary").toBeTruthy();
  });
}
