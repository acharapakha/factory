import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { cli, closeCliFixtures, factoryEnvironment, registerCliCleanup } from "./cli-fixture.ts";

const message = (origin: string) =>
  `Nothing answers at ${origin}. If the factory is stopped, start it with "pnpm factory:up" in the repository's folder. If it runs, check FACTORY_API_URL.`;

function failConnections(cause: Error) {
  const mock = spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed", { cause }));
  registerCliCleanup(() => {
    mock.mockRestore();
  });
}

const networkError = (code: string) => Object.assign(new Error(code), { code });

async function factory(url: string, args: readonly string[]) {
  return cli(await factoryEnvironment(url), args);
}

const COMMANDS = [
  ["status", "item-1"],
  ["start", "ticket-1"],
];

async function assertUnreachable(url: string, origin: string) {
  for (const args of COMMANDS) {
    expect(await factory(url, args)).toStrictEqual({
      status: 1,
      stdout: "",
      stderr: `factory: refused: api_unreachable. ${message(origin)}\n`,
    });
    const json = await factory(url, [...args, "--json"]);
    expect(json.status).toBe(1);
    expect(json.stdout).toBe("");
    expect(JSON.parse(json.stderr)).toStrictEqual({
      status: "refused",
      code: "api_unreachable",
      message: message(origin),
    });
  }
}

describe("unreachable", () => {
  afterEach(closeCliFixtures);

  // Why: the owner must be able to tell a stopped factory from a fault in it.
  it("a refused connection names the address and says how to start the factory", async () => {
    const port = 8090;
    failConnections(new AggregateError([networkError("ECONNREFUSED"), networkError("ECONNREFUSED")]));
    // localhost has one address or several, and each is refused.
    for (const host of ["127.0.0.1", "localhost"]) {
      await assertUnreachable(`http://${host}:${port}`, `http://${host}:${port}`);
    }
  });

  it("a host that is not found is unreachable too", async () => {
    failConnections(networkError("ENOTFOUND"));
    await assertUnreachable("https://factory.invalid", "https://factory.invalid");
  });

  // Why: any other part of the address may hold a secret.
  it("only scheme, host and port of the address are printed", async () => {
    const origin = "http://127.0.0.1:8090";
    failConnections(networkError("ECONNREFUSED"));
    await assertUnreachable(`${origin}/private-path`, origin);

    // The client refuses these before it connects, so they are not reported as unreachable.
    const host = origin.slice("http://".length);
    for (const url of [`http://private-user:private-password@${host}`, `${origin}/?key=private-query`]) {
      for (const args of COMMANDS) {
        for (const format of [[], ["--json"]]) {
          const run = await factory(url, [...args, ...format]);
          expect(run.status).toBe(1);
          expect(run.stderr).toMatch(/request_failed/);
          expect(`${run.stdout}${run.stderr}`).not.toMatch(/private-/);
        }
      }
    }
  });

  // Why: something did answer, so the factory must not be called stopped.
  it("a connection that is dropped still gives request_failed", async () => {
    failConnections(networkError("ECONNRESET"));
    for (const args of COMMANDS) {
      const run = await factory("http://127.0.0.1:8090", [...args, "--json"]);
      expect(run.status).toBe(1);
      expect(JSON.parse(run.stderr).code).toBe("request_failed");
    }
  });
});
