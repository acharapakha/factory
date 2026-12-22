// Dev-only. Every case opens a fresh binding to synthetic identity data and calls the port alone.
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { describe, test as nodeTest } from "node:test";
import { inspect } from "node:util";
import { credentialEncodings } from "../conformance/credential-encodings.ts";
import type { ClientAuth, ClientAuthResult } from "./index.ts";

type Success = "human" | "unverifiedHuman" | "relayedHuman" | "delegated" | "runOrigin";
type Scenario = Success | "invalidToken" | "missing" | "revoked" | "invalidRecord" | "unavailable";
type Fixture = Readonly<{ now: () => number; expiresAt: number; token: string; requestToken: string }>;
type OwnerChannel = Readonly<{ verifiedOwnerChannel: boolean }>;

const TOKEN = "client-auth-conformance-canary-8d16b432";
const WRONG_TOKEN = `${TOKEN}-wrong`;
const TOKEN_FORMS = [TOKEN, WRONG_TOKEN].flatMap((token) => credentialEncodings(Buffer.from(token)));
const EXPIRES_AT = 1_000;

function assertNoToken(text: string, where: string): void {
  const joinedBytes = text.replace(/(?<=\d),\s+(?=\d)/g, ",");
  assert.ok(
    !TOKEN_FORMS.some((form) => text.includes(form) || joinedBytes.includes(form)),
    `client auth disclosed a bearer token in ${where}`,
  );
}

function checkValue(value: unknown, where: string): void {
  assertNoToken(
    inspect(value, {
      customInspect: false,
      depth: null,
      getters: true,
      showHidden: true,
      maxArrayLength: null,
      maxStringLength: null,
    }),
    where,
  );
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    assert.fail(`client auth produced ${where} that could not be serialized as JSON`);
  }
  assertNoToken(json ?? "", where);
}

/** Seed the login for token and bind the request with requestToken. Omit the login for the missing case. */
export function clientAuthConformance<P extends OwnerChannel>(
  label: string,
  open: (scenario: Scenario, fixture: Fixture) => ClientAuth<P> | Promise<ClientAuth<P>>,
  samples: Readonly<Record<Success, P>>,
  validatePrincipal: (value: unknown) => boolean,
): void {
  describe(`client-auth conformance: ${label}`, { concurrency: false }, () => {
    function test(name: string, body: () => Promise<void>): void {
      nodeTest(name, async (t) => {
        const output = [process.stdout, process.stderr].map((stream) => {
          const chunks: Buffer[] = [];
          const capture = new Writable({
            write(chunk: Buffer, _encoding, done) {
              chunks.push(chunk);
              done();
            },
          });
          t.mock.method(stream, "write", capture.write.bind(capture));
          return chunks;
        });
        try {
          await body();
        } finally {
          for (const chunks of output) assertNoToken(Buffer.concat(chunks).toString(), "output");
        }
      });
    }

    async function checked<T>(call: () => T | Promise<T>): Promise<T> {
      try {
        return await call();
      } catch (error) {
        checkValue(error, "an error");
        assert.fail("client auth threw instead of returning a result");
      }
    }

    function bind(scenario: Scenario, now = () => EXPIRES_AT - 1): Promise<ClientAuth<P>> {
      const requestToken = scenario === "invalidToken" ? WRONG_TOKEN : TOKEN;
      return checked(() => open(scenario, { now, expiresAt: EXPIRES_AT, token: TOKEN, requestToken }));
    }

    async function authenticate(auth: ClientAuth<P>): Promise<ClientAuthResult<P>> {
      const result = await checked(() => auth.authenticate());
      checkValue(result, "a result");
      return result;
    }

    function assertSuccess(result: ClientAuthResult<P>, scenario: Success): void {
      assert.ok(result.ok, "client auth refused a valid login");
      assert.ok(validatePrincipal(result.value), "client auth returned an invalid client principal");
      if (scenario === "human") {
        assert.equal(result.value.verifiedOwnerChannel, true, "human owner channel was lost");
      } else {
        assert.equal(result.value.verifiedOwnerChannel, false, `${scenario} caller returned as the verified owner`);
      }
      if (scenario === "delegated" || scenario === "runOrigin") {
        const other = scenario === "delegated" ? "runOrigin" : "delegated";
        assert.notDeepEqual(result.value, samples[other], "delegated and run-origin principals must be distinct");
      }
      assert.deepEqual(result, { ok: true, value: samples[scenario] });
    }

    const successes: readonly (readonly [Success, string])[] = [
      ["human", "a human login preserves the verified identity and session"],
      ["unverifiedHuman", "a human login alone does not verify owner authorship"],
      ["relayedHuman", "a relay cannot verify owner authorship"],
      ["delegated", "delegation preserves both the originating identity and the intermediary"],
      ["runOrigin", "a run origin survives client mediation"],
    ];
    for (const [scenario, why] of successes) {
      test(`authenticates ${scenario} (${why})`, async () => {
        assertSuccess(await authenticate(await bind(scenario)), scenario);
      });
    }

    // Why: a login ceases to authenticate at the expiry boundary.
    test("one login expires at the boundary", async () => {
      let now = EXPIRES_AT - 1;
      const auth = await bind("human", () => now);
      assertSuccess(await authenticate(auth), "human");
      now = EXPIRES_AT;
      assert.deepEqual(await authenticate(auth), { ok: false, error: "unauthenticated" });
    });

    for (const [name, clock] of [
      ["negative infinity", () => -Infinity],
      ["positive infinity", () => Infinity],
      ["NaN", () => NaN],
      [
        "a throw",
        () => {
          throw new Error("clock failed");
        },
      ],
    ] as const) {
      test(`client auth reports an unavailable clock on ${name}`, async () => {
        assert.deepEqual(await authenticate(await bind("human", clock)), { ok: false, error: "unavailable" });
      });
    }

    for (const [scenario, name] of [
      ["invalidToken", "a wrong bearer token"],
      ["missing", "a missing login"],
      ["revoked", "a revoked login"],
      ["invalidRecord", "an invalid stored record"],
    ] as const) {
      test(`refuses ${name}`, async () => {
        assert.deepEqual(await authenticate(await bind(scenario)), { ok: false, error: "unauthenticated" });
      });
    }

    // Why: an unavailable store cannot establish identity or prove a login is invalid.
    test("reports an unavailable identity store", async () => {
      assert.deepEqual(await authenticate(await bind("unavailable")), { ok: false, error: "unavailable" });
    });
  });
}
