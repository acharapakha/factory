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
const OPERATIONS = ["GetTicket", "SubmitIntake", "GetCommand"];
const EXAMPLE = JSON.parse(
  readFileSync(
    new URL("../../../packages/contracts/fixtures/valid/intake/TicketText/ticket.json", import.meta.url),
    "utf8",
  ),
).value;
const NONE =
  "The factory will run no command of this ticket. It takes commands in backticks in a checkbox (- [ ]) that start with pnpm or node --test.";

/** The real command against a server whose one ticket has this description and these comments. */
async function factory(t: TestContext, description: string, comments: string[] = []) {
  const ticket = { ...EXAMPLE, answer: { ...EXAMPLE.answer, description, comments } };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations: OPERATIONS, channels: [] });
    if (pathname === `${PROJECT}/tickets/EX-1`) return send(ticket);
    return response.writeHead(404).end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const run = (args: string[], answer?: string) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      const tty = answer ? ["--import", "data:text/javascript,process.stdin.isTTY=true"] : [];
      const child = execFile(
        process.execPath,
        [...tty, MAIN, ...args],
        { env, timeout: 40_000 },
        (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
      if (answer)
        child.stderr?.on("data", (chunk: string) => {
          if (chunk.includes("Type yes to start this ticket:")) child.stdin?.write(`${answer}\n`);
        });
    });
  return {
    async ticket() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1"]);
      assert.equal(status, 0, stderr);
      return stdout.trimEnd().split("\n");
    },
    async commands() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1", "--json"]);
      assert.equal(status, 0, stderr);
      return JSON.parse(stdout).commands;
    },
    start: () => run(["start", "EX-1"], "no"),
  };
}

const digest = `Digest: ${EXAMPLE.answer.revision}`;
const named = [
  "The factory will run these commands of the ticket on the finished commit:",
  '  "node --test tests/name.test.ts"',
  '  "pnpm run lint"',
];

test("ticket and start name the commands of the checkboxes right above the digest", async (t) => {
  const description = "Done:\n- [ ] `node --test tests/name.test.ts` passes.\n- [ ] `pnpm run lint` passes.";
  const { ticket, commands, start } = await factory(t, description);
  assert.deepEqual((await ticket()).slice(-4), [...named, digest]);
  assert.deepEqual(await commands(), ["node --test tests/name.test.ts", "pnpm run lint"]);
  const started = await start();
  assert.ok(started.stderr.includes([...named, digest].join("\n")), started.stderr);
});

test("what the factory won't run is not named", async (t) => {
  const description = "Run `pnpm run build` first.\n- [ ] `npm test` passes.";
  const { ticket, commands } = await factory(t, description, ["- [ ] `pnpm run lint` passes."]);
  assert.deepEqual((await ticket()).slice(-2), [NONE, digest]);
  assert.deepEqual(await commands(), []);
});

// Why: what isn't run makes the change critical, so whoever starts the ticket must see it before.
test("commands beyond the limits are named as not run", async (t) => {
  const long = `pnpm ${"x".repeat(1000)}`;
  const all = Array.from({ length: 21 }, (_, i) => `pnpm run step-${i}`);
  const { ticket, commands } = await factory(t, [long, ...all].map((code) => `- [ ] \`${code}\``).join("\n"));
  assert.deepEqual(await commands(), all.slice(0, 20));
  const lines = await ticket();
  assert.match(lines.at(-4) ?? "", /^The factory won't run these.*the change will count as critical/);
  assert.deepEqual(lines.slice(-3), [`  "${long}"`, '  "pnpm run step-20"', digest]);
});

test("a command in two checkboxes is named once", async (t) => {
  const description = "- [ ] `pnpm run lint` passes.\n* [x] After the last edit, `pnpm run lint` passes.";
  const { commands } = await factory(t, description);
  assert.deepEqual(await commands(), ["pnpm run lint"]);
});
