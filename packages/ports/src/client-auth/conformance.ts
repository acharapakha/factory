// Dev-only. Every case opens a fresh binding to synthetic identity data and calls the port alone.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { Writable } from "node:stream";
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
  if (TOKEN_FORMS.some((form) => text.includes(form) || joinedBytes.includes(form)))
    expect.unreachable(`client auth disclosed a bearer token in ${where}`);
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
    expect.unreachable(`client auth produced ${where} that could not be serialized as JSON`);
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
  describe(`client-auth conformance: ${label}`, () => {
    const { cases, captureOutput } = buildCases(open, samples, validatePrincipal);
    let finishCapture: (() => void) | undefined;
    beforeEach(() => {
      finishCapture = captureOutput();
    });
    afterEach(() => {
      finishCapture?.();
      finishCapture = undefined;
    });
    for (const { name, run } of cases) it(name, run);
  });
}
export function clientAuthCases<P extends OwnerChannel>(
  open: (scenario: Scenario, fixture: Fixture) => ClientAuth<P> | Promise<ClientAuth<P>>,
  samples: Readonly<Record<Success, P>>,
  validatePrincipal: (value: unknown) => boolean,
) {
  const { cases, captureOutput } = buildCases(open, samples, validatePrincipal);
  return cases.map(({ name, run }) => ({
    name,
    async run() {
      const finishCapture = captureOutput();
      try {
        await run();
      } finally {
        finishCapture();
      }
    },
  }));
}

function buildCases<P extends OwnerChannel>(
  open: (scenario: Scenario, fixture: Fixture) => ClientAuth<P> | Promise<ClientAuth<P>>,
  samples: Readonly<Record<Success, P>>,
  validatePrincipal: (value: unknown) => boolean,
) {
  const cases: { name: string; run: () => Promise<void> }[] = [];

  function captureOutput(): () => void {
    const logged: string[] = [];
    const log = spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logged.push(inspect(args));
    });
    const output = [process.stdout, process.stderr].map((stream) => {
      const chunks: Buffer[] = [];
      const capture = new Writable({
        write(chunk: Buffer, _encoding, done) {
          chunks.push(chunk);
          done();
        },
      });
      const spy = spyOn(stream, "write").mockImplementation(capture.write.bind(capture));
      return { chunks, restore: () => spy.mockRestore() };
    });
    return () => {
      log.mockRestore();
      for (const { restore } of output) restore();
      assertNoToken(logged.join(""), "output");
      for (const { chunks } of output) assertNoToken(Buffer.concat(chunks).toString(), "output");
    };
  }

  function add(name: string, run: () => Promise<void>): void {
    cases.push({ name, run });
  }

  async function checked<T>(call: () => T | Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      checkValue(error, "an error");
      expect.unreachable("client auth threw instead of returning a result");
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
    if (!result.ok) expect.unreachable("client auth refused a valid login");
    if (!validatePrincipal(result.value)) expect.unreachable("client auth returned an invalid client principal");
    if (scenario === "human") {
      expect(result.value.verifiedOwnerChannel, "human owner channel was lost").toBe(true);
    } else {
      expect(result.value.verifiedOwnerChannel, `${scenario} caller returned as the verified owner`).toBe(false);
    }
    if (scenario === "delegated" || scenario === "runOrigin") {
      const other = scenario === "delegated" ? "runOrigin" : "delegated";
      expect(result.value, "delegated and run-origin principals must be distinct").not.toStrictEqual(samples[other]);
    }
    expect(result).toStrictEqual({ ok: true, value: samples[scenario] });
  }

  const successes: readonly (readonly [Success, string])[] = [
    ["human", "a human login preserves the verified identity and session"],
    ["unverifiedHuman", "a human login alone does not verify owner authorship"],
    ["relayedHuman", "a relay cannot verify owner authorship"],
    ["delegated", "delegation preserves both the originating identity and the intermediary"],
    ["runOrigin", "a run origin survives client mediation"],
  ];
  for (const [scenario, why] of successes) {
    add(`authenticates ${scenario} (${why})`, async () => {
      assertSuccess(await authenticate(await bind(scenario)), scenario);
    });
  }

  // Why: a login ceases to authenticate at the expiry boundary.
  add("one login expires at the boundary", async () => {
    let now = EXPIRES_AT - 1;
    const auth = await bind("human", () => now);
    assertSuccess(await authenticate(auth), "human");
    now = EXPIRES_AT;
    expect(await authenticate(auth)).toStrictEqual({ ok: false, error: "unauthenticated" });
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
    add(`client auth reports an unavailable clock on ${name}`, async () => {
      expect(await authenticate(await bind("human", clock))).toStrictEqual({ ok: false, error: "unavailable" });
    });
  }

  for (const [scenario, name] of [
    ["invalidToken", "a wrong bearer token"],
    ["missing", "a missing login"],
    ["revoked", "a revoked login"],
    ["invalidRecord", "an invalid stored record"],
  ] as const) {
    add(`refuses ${name}`, async () => {
      expect(await authenticate(await bind(scenario))).toStrictEqual({ ok: false, error: "unauthenticated" });
    });
  }

  // Why: an unavailable store cannot establish identity or prove a login is invalid.
  add("reports an unavailable identity store", async () => {
    expect(await authenticate(await bind("unavailable"))).toStrictEqual({ ok: false, error: "unavailable" });
  });
  return { cases, captureOutput };
}
