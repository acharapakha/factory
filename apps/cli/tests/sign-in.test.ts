import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const README = new URL("../../../deploy/local/README.md", import.meta.url);

const COMMAND =
  'export FACTORY_TOKEN="$(FACTORY_TOKEN= FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login create terminal)"';
const LINE = `factory: refused: unauthenticated. FACTORY_TOKEN holds no valid login. It is unset, more than 30 days old, revoked or replaced. In the repository's folder, make a new one with: ${COMMAND}\n`;

function factory(env: NodeJS.ProcessEnv) {
  return new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [MAIN, "status", "item-1"], { env, timeout: 10_000 }, (error, stdout, stderr) =>
      resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
    );
  });
}

/** An API that accepts no login. */
async function refusingApi() {
  const tokens: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/versions") {
      const family = { family: "public", majors: [1], current: 1, deprecated: [] };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ bootstrap: 1, families: [family] }));
    }
    tokens.push(req.headers.authorization);
    res.writeHead(401, { "content-type": "application/problem+json" }).end(
      JSON.stringify({
        type: "urn:factory:problem:unauthenticated",
        title: "Unauthenticated",
        status: 401,
        code: "unauthenticated",
        retryable: false,
        correlationId: "corr-1",
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, tokens };
}

test("without a token the message says how to make a new login", async () => {
  const { FACTORY_TOKEN: _, ...env } = await factoryEnvironment("http://127.0.0.1:8090");
  expect(await factory(env)).toStrictEqual({ status: 1, stdout: "", stderr: LINE });
});

// Why: a copied command that no longer works leaves the owner without a way in.
test("the command in the message is the one in the local README", async () => {
  const readme = await readFile(README, "utf8");
  const section = readme.split(/^## /m).find((part) => part.startsWith("Start a ticket\n"));
  if (!section) expect.unreachable();
  expect(section.split("\n").filter((line) => line.startsWith("export FACTORY_TOKEN="))).toStrictEqual([COMMAND]);
});

test("a refused token gets the same message and is not printed", async () => {
  const api = await refusingApi();
  const env = await factoryEnvironment(api.url);
  const marker = "token-marker-canary";
  const run = await factory({ ...env, FACTORY_TOKEN: marker });
  if (!api.tokens.includes(`Bearer ${marker}`)) expect.unreachable();
  expect(`${run.stdout}${run.stderr}`).not.toMatch(new RegExp(marker));
  expect(run).toStrictEqual({ status: 1, stdout: "", stderr: LINE });
});
