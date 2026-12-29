import { describe, expect, it } from "bun:test";
import { authCases } from "./fixtures/client-auth.ts";

async function runConformance(fault: string) {
  const cases: { name: string; failure?: string }[] = [];
  for (const { name, run } of authCases(fault)) {
    try {
      await run();
      cases.push({ name });
    } catch (error) {
      cases.push({ name, failure: error instanceof Error ? error.message : String(error) });
    }
  }
  return cases;
}

describe("client auth", () => {
  it("client auth conformance accepts a valid binding", async () => {
    const cases = await runConformance("");
    expect(cases.filter(({ failure }) => failure !== undefined)).toEqual([]);
    expect(cases.some(({ name }) => name === "one login expires at the boundary")).toBe(true);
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
        (name) => new RegExp(`client auth reports an unavailable clock on ${name}`),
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
    it(`client auth conformance catches ${fault}`, async () => {
      const failures = (await runConformance(fault)).filter(({ failure }) => failure !== undefined);
      expect(failures.length).toBeGreaterThan(0);
      const output = failures.map(({ name, failure }) => `${name}: ${failure}`).join("\n");
      for (const diagnostic of diagnostics) {
        expect(
          typeof diagnostic === "string" ? output.includes(diagnostic) : diagnostic.test(output),
          "expected the conformance failure",
        ).toBeTruthy();
      }
      expect(!output.includes("client-auth-conformance-canary-"), "conformance output exposed the canary").toBeTruthy();
    });
  }
});
