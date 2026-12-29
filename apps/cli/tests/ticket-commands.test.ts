import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = ["GetTicket", "SubmitIntake", "GetCommand"];
const EXAMPLE = JSON.parse(
  readFileSync(
    new URL("../../../packages/contracts/fixtures/valid/intake/TicketText/ticket.json", import.meta.url),
    "utf8",
  ),
).value;
/** The real command against a server whose one ticket has this description and these comments. */
async function factory(description: string, comments: string[] = []) {
  const ticket = { ...EXAMPLE, answer: { ...EXAMPLE.answer, description, comments } };
  const baseUrl = fakeApi((request, response) => {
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

  const env = await factoryEnvironment(baseUrl);
  const run = (args: string[], answer?: string) => cli(env, args, answer);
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
  '  "pnpm run test"',
  '  "pnpm run lint"',
];

describe("ticket commands", () => {
  afterEach(closeCliFixtures);

  // Why: The owner needs to see the promised checks before accepting a digest.
  it("ticket and start name the commands of the checkboxes right above the digest", async () => {
    const description = "Done:\n- [ ] `pnpm run test` passes.\n- [ ] `pnpm run lint` passes.";
    const { ticket, commands, start } = await factory(description);
    expect((await ticket()).slice(-4)).toStrictEqual([...named, digest]);
    expect(await commands()).toStrictEqual(["pnpm run test", "pnpm run lint"]);
    const started = await start();
    expect(started.stderr.includes([...named, digest].join("\n")), started.stderr).toBeTruthy();
  });

  // Why: Only actionable checkboxes in the description count as promised checks.
  it("what the factory won't run is not named", async () => {
    const description = "Run `pnpm run build` first.\n- [ ] `npm test` passes.";
    const { ticket, commands } = await factory(description, ["- [ ] `pnpm run lint` passes."]);
    expect((await ticket()).at(-2)).toStartWith("The factory will run no command of this ticket.");
    expect(await commands()).toStrictEqual([]);
  });

  // Why: what isn't run makes the change critical, so whoever starts the ticket must see it before.
  it("commands beyond the limits are named as not run", async () => {
    const long = `pnpm ${"x".repeat(1000)}`;
    const all = Array.from({ length: 21 }, (_, i) => `pnpm run step-${i}`);
    const { ticket, commands } = await factory([long, ...all].map((code) => `- [ ] \`${code}\``).join("\n"));
    expect(await commands()).toStrictEqual(all.slice(0, 20));
    const lines = await ticket();
    expect(lines.at(-4) ?? "").toMatch(/^The factory won't run these.*the change will count as critical/);
    expect(lines.slice(-3)).toStrictEqual([`  "${long}"`, '  "pnpm run step-20"', digest]);
  });

  // Why: Repeated wording must not schedule duplicate checks.
  it("a command in two checkboxes is named once", async () => {
    const description = "- [ ] `pnpm run lint` passes.\n* [x] After the last edit, `pnpm run lint` passes.";
    const { commands } = await factory(description);
    expect(await commands()).toStrictEqual(["pnpm run lint"]);
  });
});
