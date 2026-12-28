import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const APPLIED = JSON.parse(
  readFileSync(
    new URL("../../../packages/contracts/fixtures/valid/commands/CommandReceipt/applied.json", import.meta.url),
    "utf8",
  ),
).value;
const DENIED = {
  type: "urn:factory:problem:access_denied",
  title: "Refused",
  status: 404,
  code: "access_denied",
  retryable: false,
  correlationId: "corr-1",
};

interface Sent {
  readonly commandId: string;
  readonly schemaId: string;
  readonly payload: { readonly mode?: "auto" | "manual"; readonly maxOpen?: number; readonly draining?: boolean };
}

interface Faults {
  /** The state can't be read. */
  readonly unreadable?: boolean;
  /** Every command is refused with `access_denied`. */
  readonly refuses?: boolean;
}

/** A service that keeps the mode, the limit and the drain of one project, and notes each request. */
async function factory(t: TestContext, initial: object = {}, faults: Faults = {}) {
  const state = { draining: false, mode: "manual", maxOpen: 7, ...initial };
  const requests: string[] = [];
  const commands: Sent[] = [];
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    requests.push(`${request.method} ${pathname}`);
    const send = (body: unknown, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const command: Sent = JSON.parse(Buffer.concat(chunks).toString());
      commands.push(command);
      if (faults.refuses)
        return response.writeHead(404, { "content-type": "application/problem+json" }).end(JSON.stringify(DENIED));
      Object.assign(state, command.payload);
      const operationName = "mode" in command.payload ? "SetAdmission" : "DrainAdmission";
      const { commandId, schemaId: originalSchemaId } = command;
      const resultingRef = { ...APPLIED.resultingRef, kind: "admission", schemaId: "urn:factory:intake:Admission:1" };
      return send({ ...APPLIED, commandId, operationName, originalSchemaId, resultingRef }, 202);
    }
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["GetAdmission", "SetAdmission", "DrainAdmission", "GetCommand"];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/admission`) {
      if (faults.unreadable) return response.destroy();
      return send({ projectId: "proj-1", ...state, revision: 1, activeItemIds: ["item-1"] });
    }
    return response.writeHead(404).end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return {
    state,
    requests,
    commands,
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, "admission", ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
  };
}

const sent = (commands: readonly Sent[]) => commands.map(({ schemaId, payload }) => ({ schemaId, payload }));
const SET = "urn:factory:intake:SetAdmission:1";

test("auto sends one command with the limit and shows the new state", async (t) => {
  const { run, commands, requests } = await factory(t);
  const { status, stdout, stderr } = await run("auto", "--max-open", "3", "--command-id", "cmd-auto");
  assert.equal(status, 0, stderr);
  assert.deepEqual(sent(commands), [{ schemaId: SET, payload: { mode: "auto", maxOpen: 3 } }]);
  assert.equal(commands[0]?.commandId, "cmd-auto");
  assert.equal(
    stdout,
    "Applied: cmd-auto (proj-1). This command set the mode to auto with a limit of 3. Mode: auto. Open items: 1 of 3. Admission is open.\n",
  );
  assert.equal(requests.at(-1), `GET ${PROJECT}/admission`);
});

test("auto takes the largest limit", async (t) => {
  const { run, commands } = await factory(t);
  assert.equal((await run("auto", "--max-open", "2147483647")).status, 0);
  assert.equal(commands[0]?.payload.maxOpen, 2_147_483_647);
});

test("manual keeps the limit that the server has", async (t) => {
  const { run, commands } = await factory(t, { mode: "auto", maxOpen: 5 });
  const { status, stdout, stderr } = await run("manual");
  assert.equal(status, 0, stderr);
  assert.deepEqual(sent(commands), [{ schemaId: SET, payload: { mode: "manual", maxOpen: 5 } }]);
  assert.match(stdout, /Mode: manual\. Open items: 1 of 5\./);
});

test("manual can raise the limit without enabling automatic starts", async (t) => {
  const { run, commands } = await factory(t);
  const { status, stderr } = await run("manual", "--max-open", "2");
  assert.equal(status, 0, stderr);
  assert.deepEqual(sent(commands), [{ schemaId: SET, payload: { mode: "manual", maxOpen: 2 } }]);
});

test("wrong usage sends nothing", async (t) => {
  const { run, requests } = await factory(t);
  const wrong = [
    ["auto"],
    ...["0", "1.5", "1e3", "three", "-1", "2147483648"].map((limit) => ["auto", `--max-open=${limit}`]),
    ["auto", "--max-open="],
    ...["status", "drain", "abort"].map((action) => [action, "--max-open", "3"]),
    ["--max-open", "3"],
  ];
  for (const args of wrong) {
    const { status, stderr } = await run(...args);
    assert.equal(status, 2, args.join(" "));
    assert.match(stderr, /admission auto --max-open <number>/);
  }
  assert.deepEqual(requests, []);
});

// Why: the command needs a limit, and a guessed one would replace the owner's.
test("manual sends nothing when the limit can't be read", async (t) => {
  const { run, commands } = await factory(t, {}, { unreadable: true });
  const { status, stdout, stderr } = await run("manual");
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /request_failed/);
  assert.deepEqual(commands, []);
});

test("auto during a drain says that new starts are closed", async (t) => {
  const { run } = await factory(t, { draining: true });
  const { status, stdout } = await run("auto", "--max-open", "3");
  assert.equal(status, 0);
  assert.match(stdout, /New starts are closed by a drain: nothing starts until you run .* admission abort\n$/);
});

test("a refused command exits with 1 and claims no change", async (t) => {
  const { run, state } = await factory(t, {}, { refuses: true });
  for (const args of [["auto", "--max-open", "3"], ["manual"]]) {
    const { status, stdout, stderr } = await run(...args);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /refused: access_denied/);
  }
  assert.deepEqual(state, { draining: false, mode: "manual", maxOpen: 7 });
});

test("status, drain and abort keep their texts", async (t) => {
  const { run } = await factory(t);
  assert.equal((await run()).stdout, "Admission is open.\nMode: manual. Open items: 1 of 7.\nitem-1\n");
  assert.equal(
    (await run("drain", "--command-id", "cmd-drain")).stdout,
    "Applied: cmd-drain (proj-1). This command applied a drain. New starts are closed now.\n",
  );
  assert.equal(
    (await run("status")).stdout,
    "Draining. New starts are closed.\nMode: manual. Open items: 1 of 7.\nitem-1\n",
  );
  assert.equal(
    (await run("abort", "--command-id", "cmd-abort")).stdout,
    "Applied: cmd-abort (proj-1). This command set admission to open. Admission is open now.\n",
  );
});
