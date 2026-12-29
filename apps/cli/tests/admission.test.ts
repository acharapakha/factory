import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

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
async function factory(initial: object = {}, faults: Faults = {}) {
  const state = { draining: false, mode: "manual", maxOpen: 7, ...initial };
  const requests: string[] = [];
  const commands: Sent[] = [];
  const baseUrl = fakeApi(async (request, response) => {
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

  const env = await factoryEnvironment(baseUrl);
  return {
    state,
    requests,
    commands,
    run: (...args: string[]) => cli(env, ["admission", ...args]),
  };
}

const sent = (commands: readonly Sent[]) => commands.map(({ schemaId, payload }) => ({ schemaId, payload }));
const SET = "urn:factory:intake:SetAdmission:1";

describe("admission", () => {
  afterEach(closeCliFixtures);

  // Why: The owner needs confirmation of the limit actually stored.
  it("auto sends one command with the limit and shows the new state", async () => {
    const { run, commands, requests } = await factory();
    const { status, stdout, stderr } = await run("auto", "--max-open", "3", "--command-id", "cmd-auto");
    expect(status, stderr).toBe(0);
    expect(sent(commands)).toStrictEqual([{ schemaId: SET, payload: { mode: "auto", maxOpen: 3 } }]);
    expect(commands[0]?.commandId).toBe("cmd-auto");
    expect(stdout).toBe(
      "Applied: cmd-auto (proj-1). This command set the mode to auto with a limit of 3. Mode: auto. Open items: 1 of 3. Admission is open.\n",
    );
    expect(requests.at(-1)).toBe(`GET ${PROJECT}/admission`);
  });

  // Why: The largest supported limit must survive integer parsing.
  it("auto takes the largest limit", async () => {
    const { run, commands } = await factory();
    expect((await run("auto", "--max-open", "2147483647")).status).toBe(0);
    expect(commands[0]?.payload.maxOpen).toBe(2_147_483_647);
  });

  // Why: Changing the mode alone must preserve capacity.
  it("manual keeps the limit that the server has", async () => {
    const { run, commands } = await factory({ mode: "auto", maxOpen: 5 });
    const { status, stdout, stderr } = await run("manual");
    expect(status, stderr).toBe(0);
    expect(sent(commands)).toStrictEqual([{ schemaId: SET, payload: { mode: "manual", maxOpen: 5 } }]);
    expect(stdout).toMatch(/Mode: manual\. Open items: 1 of 5\./);
  });

  // Why: Raising capacity must leave manual control in place.
  it("manual can raise the limit without enabling automatic starts", async () => {
    const { run, commands } = await factory();
    const { status, stderr } = await run("manual", "--max-open", "2");
    expect(status, stderr).toBe(0);
    expect(sent(commands)).toStrictEqual([{ schemaId: SET, payload: { mode: "manual", maxOpen: 2 } }]);
  });

  // Why: Invalid limits must fail before discovery.
  it("wrong usage sends nothing", async () => {
    const { run, requests } = await factory();
    const wrong = [
      ["auto"],
      ...["0", "1.5", "1e3", "three", "-1", "2147483648"].map((limit) => ["auto", `--max-open=${limit}`]),
      ["auto", "--max-open="],
      ...["status", "drain", "abort"].map((action) => [action, "--max-open", "3"]),
      ["--max-open", "3"],
    ];
    for (const args of wrong) {
      const { status, stderr } = await run(...args);
      expect(status, args.join(" ")).toBe(2);
      expect(stderr).toMatch(/admission auto --max-open <number>/);
    }
    expect(requests).toStrictEqual([]);
  });

  // Why: the command needs a limit, and a guessed one would replace the owner's.
  it("manual sends nothing when the limit can't be read", async () => {
    const { run, commands } = await factory({}, { unreadable: true });
    const { status, stdout, stderr } = await run("manual");
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/request_failed/);
    expect(commands).toStrictEqual([]);
  });

  // Why: Changing mode cannot reopen a drained project.
  it("auto during a drain says that new starts are closed", async () => {
    const { run } = await factory({ draining: true });
    const { status, stdout } = await run("auto", "--max-open", "3");
    expect(status).toBe(0);
    expect(stdout).toMatch(/New starts are closed by a drain: nothing starts until you run .* admission abort\n$/);
  });

  // Why: A denial must leave the previous mode and capacity intact.
  it("a refused command exits with 1 and claims no change", async () => {
    const { run, state } = await factory({}, { refuses: true });
    for (const args of [["auto", "--max-open", "3"], ["manual"]]) {
      const { status, stdout, stderr } = await run(...args);
      expect(status).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).toMatch(/refused: access_denied/);
    }
    expect(state).toStrictEqual({ draining: false, mode: "manual", maxOpen: 7 });
  });

  // Why: An owner needs to distinguish a drain from a change of mode.
  it("status, drain and abort keep their texts", async () => {
    const { run } = await factory();
    expect((await run()).stdout).toBe("Admission is open.\nMode: manual. Open items: 1 of 7.\nitem-1\n");
    expect((await run("drain", "--command-id", "cmd-drain")).stdout).toBe(
      "Applied: cmd-drain (proj-1). This command applied a drain. New starts are closed now.\n",
    );
    expect((await run("status")).stdout).toBe(
      "Draining. New starts are closed.\nMode: manual. Open items: 1 of 7.\nitem-1\n",
    );
    expect((await run("abort", "--command-id", "cmd-abort")).stdout).toBe(
      "Applied: cmd-abort (proj-1). This command set admission to open. Admission is open now.\n",
    );
  });
});
