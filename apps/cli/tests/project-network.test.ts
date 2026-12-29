import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";
import { toolClient } from "./tool-client.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "00000000-0000-4000-8000-000000000001";
const NOTE =
  "Its agents reach no network host yet. If its checks install packages, the owner adds the hosts to allowedHosts in the project's file and starts the factory again before the first ticket.";
const ADD = ["project", "add", "octo/docs", "--team", "Docs"];

/** A factory in which every request for a project comes to the given outcome. */
async function factory(outcome: object) {
  let requestId: string | undefined;
  const server = createServer(async (request, response) => {
    const send = (body: unknown, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const row = { name: "docs", since: "2026-01-02T03:04:05.000Z" };
    if (request.url === "/versions") return send(VERSIONS);
    if (request.url === "/v1/capabilities")
      return send({
        versions: VERSIONS,
        authorizedChoices: [PROJECT],
        operations: ["ListInstanceProjects", "RequestProject"],
      });
    // The tool asks each project too, to tell a chat's login from the owner's.
    if (request.url === `/v1/projects/${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: PROJECT, name: "one", operations: [], channels: [] });
    if (request.method === "POST") {
      requestId = JSON.parse(Buffer.concat(await request.toArray()).toString()).requestId;
      return send({ ...row, requestId, state: "checking" }, 202);
    }
    const asked = { ...row, requestId, repository: "octo/docs", linearTeam: "Docs", ...outcome };
    return send({ acceptsProjects: true, projects: requestId ? [asked] : [] });
  });
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const login = join(env.FACTORY_STATE_DIR, "login");
  await writeFile(login, "synthetic-chat\n", { mode: 0o600 });
  return {
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, ...args], { env, timeout: 40_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
    async add() {
      const client = await toolClient({ ...env, FACTORY_TOKEN_FILE: login });
      try {
        return await client.call("project_add", { repository: "octo/docs", team: "Docs" });
      } finally {
        await client.close();
      }
    },
  };
}

// Why: otherwise the owner learns about the hosts from a first ticket that couldn't install its packages.
test("a ready project is said to reach no network host yet, by the command and by the tool", async () => {
  const { run, add } = await factory({ state: "ready", projectId: PROJECT });
  const stdout = `docs: The project is ready. Its tickets can be started.\n${NOTE}\n`;
  expect(await run(...ADD)).toStrictEqual({ status: 0, stdout, stderr: "" });
  const { isError, json } = await add();
  expect(isError).toBe(false);
  expect([json.note, json.settled]).toStrictEqual([NOTE, true]);
});

test("a request that is still under way ends its message with the hosts", async () => {
  const { run } = await factory({ state: "setting_up", projectId: PROJECT });
  const { status, stdout, stderr } = await run(...ADD, "--json");
  expect(status, stderr).toBe(3);
  const { message } = JSON.parse(stdout);
  // The command puts its advice on asking again after the message.
  expect(message.includes(` ${NOTE} To ask again,`), message).toBeTruthy();
}, 60_000);

test("a refused request says nothing about hosts", async () => {
  const problem = { step: "checking", code: "repository_empty" };
  const { run, add } = await factory({ state: "refused", problem });
  const { status, stdout, stderr } = await run(...ADD);
  expect([status, stdout]).toStrictEqual([1, ""]);
  expect(stderr).toMatch(/has no commit/);
  expect(stderr).not.toMatch(/network host/);
  const { isError, json } = await add();
  expect(isError).toBe(true);
  expect(JSON.stringify(json)).not.toMatch(/network host/);
});
