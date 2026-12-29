import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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
async function factory(description: string, comments: string[] = []) {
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
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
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
      expect(status, stderr).toBe(0);
      return stdout.trimEnd().split("\n");
    },
    async commands() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1", "--json"]);
      expect(status, stderr).toBe(0);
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

test("ticket and start name the commands of the checkboxes right above the digest", async () => {
  const description = "Done:\n- [ ] `node --test tests/name.test.ts` passes.\n- [ ] `pnpm run lint` passes.";
  const { ticket, commands, start } = await factory(description);
  expect((await ticket()).slice(-4)).toStrictEqual([...named, digest]);
  expect(await commands()).toStrictEqual(["node --test tests/name.test.ts", "pnpm run lint"]);
  const started = await start();
  expect(started.stderr.includes([...named, digest].join("\n")), started.stderr).toBeTruthy();
});

test("what the factory won't run is not named", async () => {
  const description = "Run `pnpm run build` first.\n- [ ] `npm test` passes.";
  const { ticket, commands } = await factory(description, ["- [ ] `pnpm run lint` passes."]);
  expect((await ticket()).slice(-2)).toStrictEqual([NONE, digest]);
  expect(await commands()).toStrictEqual([]);
});

// Why: what isn't run makes the change critical, so whoever starts the ticket must see it before.
test("commands beyond the limits are named as not run", async () => {
  const long = `pnpm ${"x".repeat(1000)}`;
  const all = Array.from({ length: 21 }, (_, i) => `pnpm run step-${i}`);
  const { ticket, commands } = await factory([long, ...all].map((code) => `- [ ] \`${code}\``).join("\n"));
  expect(await commands()).toStrictEqual(all.slice(0, 20));
  const lines = await ticket();
  expect(lines.at(-4) ?? "").toMatch(/^The factory won't run these.*the change will count as critical/);
  expect(lines.slice(-3)).toStrictEqual([`  "${long}"`, '  "pnpm run step-20"', digest]);
});

test("a command in two checkboxes is named once", async () => {
  const description = "- [ ] `pnpm run lint` passes.\n* [x] After the last edit, `pnpm run lint` passes.";
  const { commands } = await factory(description);
  expect(await commands()).toStrictEqual(["pnpm run lint"]);
});
