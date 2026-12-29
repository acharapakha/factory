import { afterEach, describe, expect, it } from "bun:test";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi, registerCliCleanup } from "./cli-fixture.ts";
import { terminalServer } from "./scenario.ts";
import { connectTools } from "./tool-client.ts";

const source = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const OWNERS = "owner-login-canary";
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };

/** An agent started from the owner's terminal: the owner's login is in its environment, its own is in a file. */
async function agentEnvironment(baseUrl: string, login = "synthetic-chat", owner = OWNERS) {
  const { FACTORY_TOKEN: _, ...rest } = await factoryEnvironment(baseUrl);
  const file = join(rest.FACTORY_STATE_DIR, "login");
  await writeFile(file, `${login}\n`, { mode: 0o600 });
  return { ...rest, FACTORY_TOKEN: owner, FACTORY_TOKEN_FILE: file };
}

async function agent(scenario: string) {
  const server = terminalServer(scenario);
  const env = await agentEnvironment(server.baseUrl);
  const run = (...args: string[]) => cli(env, args);
  return { ...server, env, run };
}

async function connect(env: Record<string, string>) {
  const client = await connectTools(env);
  registerCliCleanup(() => client.close());
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name: `factory_${name}`, arguments: input });
    const [part] = content;
    if (!(part?.type === "text")) expect.unreachable();
    return { text: part.text, isError: isError === true };
  };
  return { client, call, json: async (...args: Parameters<typeof call>) => JSON.parse((await call(...args)).text) };
}

interface CapabilityLists {
  readonly instance: readonly string[];
  readonly projects: Readonly<Record<string, readonly string[]>>;
}

async function capabilityServer(lists: () => CapabilityLists) {
  const requests: (string | undefined)[] = [];
  const baseUrl = fakeApi((request, response) => {
    requests.push(request.url);
    const { instance, projects } = lists();
    const projectId = /^\/v1\/projects\/([^/]+)\/capabilities$/.exec(request.url ?? "")?.[1];
    const answer =
      request.url === "/versions"
        ? versions
        : request.url === "/v1/capabilities"
          ? { versions, authorizedChoices: Object.keys(projects), operations: instance }
          : projectId && {
              projectId,
              versions,
              name: "fixture",
              operations: projects[projectId],
              channels: [],
            };
    response.writeHead(answer ? 200 : 500, { "content-type": "application/json" }).end(JSON.stringify(answer));
  });

  return { requests, ...(await connect(await agentEnvironment(baseUrl))) };
}

describe("agent", () => {
  afterEach(closeCliFixtures);

  // Why: a chat without a shell has only these tools. They must carry a ticket from the queue to the owner's decision, and
  // none of them may take that decision.
  it("an agent goes from the queue to what waits for the owner over MCP", async () => {
    const owner = "synthetic-alice",
      chat = "synthetic-chat";
    const { baseUrl, observed } = terminalServer("asks");
    const env = await agentEnvironment(baseUrl, owner, owner);
    const { client, call, json } = await connect(env);
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name.replace("factory_", ""))).toStrictEqual([
      "projects",
      "project_add",
      "queue",
      "ticket",
      "start",
      "status",
      "waiting",
      "change",
      "result",
      "connector_guide",
      "connector_check",
      "own_list",
      "own_add",
      "own_undo",
    ]);
    expect(client.getInstructions() ?? "").toMatch(/login create <device> --chats/);
    for (const { name, inputSchema } of tools) {
      if (name.startsWith("factory_own_")) expect(Object.hasOwn(inputSchema.properties ?? {}, "project")).toBe(false);
    }
    expect(tools.find(({ name }) => name === "factory_start")?.description ?? "").toMatch(/chat login/);

    const capabilities = ["/v1/capabilities", "/v1/projects/proj-1/capabilities"];
    const badLogin = await call("start", { ticket: "EX-1", digest: `sha256:${"b".repeat(64)}` });
    if (badLogin.isError !== true) expect.unreachable();
    if (JSON.parse(badLogin.text).code !== "agent_login_required") expect.unreachable();
    expect(badLogin.text).toMatch(/login create <device> --chats/);
    if (badLogin.text.includes(owner)) expect.unreachable();
    expect((await observed()).requests).toStrictEqual(capabilities);

    await writeFile(env.FACTORY_TOKEN_FILE, chat);
    for (const commandId of ["unsent-1", "unsent-2"]) {
      if ((await json("status", { commandId })).status !== "unknown") expect.unreachable();
    }
    expect((await observed()).requests).toStrictEqual([...capabilities, ...capabilities]);

    expect((await json("projects")).projects).toStrictEqual([{ projectId: "proj-1", name: "one" }]);
    const { ready, waiting } = await json("queue");
    expect([ready.length, ready[0].key, waiting[0].waitsFor.length]).toStrictEqual([1, "EX-1", 3]);
    const { digest } = await json("ticket", { ticket: "EX-1" });
    expect((await call("start", { ticket: "EX-1" })).isError, "a start needs the digest of what was read").toBe(true);
    if ((await json("start", { ticket: "EX-1", digest })).result.id !== "item-1") expect.unreachable();
    const status = await json("status", { item: "item-1" });
    expect(status.next).toMatch(/approved or rejected/);
    const { after } = await json("status");
    const [active] = (await json("status", { after })).items;
    if (active.itemId !== "item-2") expect.unreachable();
    expect(active.next).not.toMatch(/Nobody has to/);
    expect(active.next).toMatch(/Writer questions were not checked/);

    // The question holds a sign that turns text around.
    expect((await call("waiting")).text).not.toMatch(/\p{Cf}/u);
    const { approvals, questions, unknown, more } = await json("waiting");
    if (more !== false) expect.unreachable();
    expect(approvals[0].ownerDecides[0]).toStrictEqual("node apps/cli/src/main.ts approve appr-1");
    expect([questions[0].itemId, questions[0].options, unknown]).toStrictEqual(["item-2", ["Old", "New"], []]);
    expect(
      (await observed()).writes.map(({ operationName, expectedRevision }) => [operationName, expectedRevision]),
    ).toStrictEqual([["SubmitIntake", digest]]);

    await writeFile(env.FACTORY_TOKEN_FILE, owner);
    const before = (await observed()).requests.length;
    if (JSON.parse((await call("projects")).text).code !== "agent_login_required") expect.unreachable();
    expect((await observed()).requests.slice(before)).toStrictEqual(capabilities);
  });

  for (const { instance, projects, refused } of [
    { instance: ["UpdateMachineSettings"], projects: {}, refused: true },
    { instance: [], projects: { "proj-1": [], "proj-2": ["UploadEnrollmentSecret"] }, refused: true },
    { instance: ["FutureOperation"], projects: {}, refused: true },
    { instance: ["RequestProject"], projects: { "proj-1": [] }, refused: false },
  ] as const) {
    const projectOperations: Readonly<Record<string, readonly string[]>> = projects;
    const authorizedChoices = Object.keys(projectOperations);
    const operation = [...instance, ...Object.values(projectOperations).flat()][0];
    // Why: One unsafe capability on any project disqualifies a chat credential.
    it(`the login check ${refused ? "refuses" : "accepts"} ${operation}`, async () => {
      const { call, requests } = await capabilityServer(() => ({ instance, projects: projectOperations }));
      const result = await call("status", {
        commandId: "unsent",
        ...(authorizedChoices.length && { project: "proj-1" }),
      });
      if (result.isError !== refused) expect.unreachable();
      expect(refused ? JSON.parse(result.text).code : JSON.parse(result.text).status).toBe(
        refused ? "agent_login_required" : "unknown",
      );
      if (requests[0] !== "/v1/capabilities") expect.unreachable();
      expect(requests.slice(1).sort()).toStrictEqual(authorizedChoices.map((id) => `/v1/projects/${id}/capabilities`));
    });
  }

  // Why: without a project an owner's login looks like a chat's. The tool would ask for projects as the owner.
  it("a login that opens no project is refused, and checked again when it opens one", async () => {
    let projects: CapabilityLists["projects"] = {};
    const { call, json } = await capabilityServer(() => ({ instance: ["GetCapabilities", "GetVersions"], projects }));
    if ((await json("projects")).code !== "agent_login_unproven") expect.unreachable();
    // A repeat of an earlier request keeps its ID, because that request may be stored all the same.
    const requestId = "00000000-0000-4000-8000-00000000000a";
    const repeated = await json("project_add", { repository: "octo/docs", team: "Docs", requestId });
    expect([repeated.status, repeated.requestId]).toStrictEqual(["unknown", requestId]);
    projects = { "proj-1": ["SubmitApprovalDecision"] };
    // An unsent receipt has no discovery of its own.
    const result = await call("status", { commandId: "unsent" });
    if (result.isError !== true) expect.unreachable();
    if (JSON.parse(result.text).code !== "agent_login_required") expect.unreachable();
  });

  // Why: Privileges may change while a chat keeps the same credential.
  it("changed capabilities are checked after a login has been accepted", async () => {
    let instance: readonly string[] = ["GetCapabilities", "GetVersions"];
    let projects: CapabilityLists["projects"] = { "proj-1": ["GetTicket", "SubmitIntake"] };
    const { call, json, requests } = await capabilityServer(() => ({ instance, projects }));
    if ((await json("status", { commandId: "unsent" })).status !== "unknown") expect.unreachable();
    const before = requests.length;
    projects = { "proj-1": ["GetTicket", "SubmitIntake", "SubmitApprovalDecision"] };
    if ((await json("ticket", { ticket: "EX-1" })).code !== "agent_login_required") expect.unreachable();
    if ((await json("projects")).code !== "agent_login_required") expect.unreachable();
    projects = { "proj-1": ["GetTicket", "SubmitIntake"] };
    instance = ["GetCapabilities", "GetVersions", "FutureOperation"];
    const result = await call("projects");
    if (result.isError !== true) expect.unreachable();
    if (JSON.parse(result.text).code !== "agent_login_required") expect.unreachable();
    const discovery = ["/versions", "/v1/capabilities"];
    const project = "/v1/projects/proj-1/capabilities";
    expect(requests.slice(before)).toStrictEqual([...discovery, project, ...discovery, project, ...discovery]);
  });

  // Why: a change that is cut without a word would be taken for the whole one.
  it("a long change comes in pages that say where the next one starts", async () => {
    const { env } = await agent("diff-large");
    const { json } = await connect(env);
    const first = await json("change", { approval: "appr-1" });
    if (first.next !== 16_000) expect.unreachable();
    expect(first.untrustedText.length).toBe(first.next);
    const last = await json("change", { approval: "appr-1", from: first.length - 500 });
    if (last.untrustedText.length !== 500) expect.unreachable();
    if (last.next !== undefined) expect.unreachable();
    expect(JSON.stringify(last)).not.toMatch(/Decide with:/);
  });

  // Why: a new ending and digest must never be attached to a different beginning.
  it("every ticket continuation requires the original revision", async () => {
    const { env } = await agent("paged-ticket");
    const { call, json } = await connect(env);
    const ticket = "EX-1";
    const first = await json("ticket", { ticket });
    if (!first.untrustedText.includes("Title")) expect.unreachable();
    if (first.digest !== undefined) expect.unreachable();
    const from = first.next;
    if (from !== 16_000) expect.unreachable();
    const last = await json("ticket", { ticket, from, revision: first.revision });
    expect(last.untrustedText).toMatch(/original/);
    expect(last.digest).toBe(first.revision);
    for (const args of [
      { ticket, from, revision: first.revision },
      { ticket, from },
    ]) {
      const result = await call("ticket", args);
      if (result.isError !== true) expect.unreachable();
      if (JSON.parse(result.text).code !== "stale_revision") expect.unreachable();
      expect(result.text).not.toMatch(/untrustedText|sha256:/);
    }
  });

  // Why: A temporary refusal must not be presented as ticket content.
  it("a transient ticket refusal stays a refusal", async () => {
    const { env } = await agent("transient-ticket");
    const result = await (await connect(env)).call("ticket", { ticket: "EX-1" });
    if (result.isError !== true) expect.unreachable();
    if (JSON.parse(result.text).code !== "timeout") expect.unreachable();
  });

  // Why: Expired credentials make an empty waiting list misleading.
  it("a login expiring during the mark read stops waiting", async () => {
    const { run } = await agent("mark-expired");
    const result = await run("waiting", "--json");
    if (result.status !== 1) expect.unreachable();
    if (JSON.parse(result.stderr).code !== "unauthenticated") expect.unreachable();
  });

  // Why: The tool must disclose when the terminal skipped the human step check.
  it("status JSON skips the terminal's steps and summary", async () => {
    const { run, observed, env } = await agent("received");
    const data = JSON.parse((await run("status", "item-1", "--json")).stdout);
    if (data.status !== "received") expect.unreachable();
    if ((await observed()).stepReads !== 0) expect.unreachable();
    if ("now" in data || "next" in data) expect.unreachable();
    const status = await (await connect(env)).json("status", { item: "item-1" });
    expect(status.next).toMatch(/Steps for the owner were not checked/);
    expect(status.next).not.toMatch(/Nobody has to/);
  });

  // Why: a chat passes "nobody has to act" on to the owner, whose answer the writer may be waiting for.
  it("the tool says that a question is unknown when the conversation can't be read", async () => {
    const { env } = await agent("talk-denied");
    const status = await (await connect(env)).json("status", { item: "item-1" });
    if (status.openQuestion !== null) expect.unreachable();
    expect(status.next).not.toMatch(/Nobody has to/);
    const { env: readable } = await agent("agent-at-work");
    const checked = await (await connect(readable)).json("status", { item: "item-1" });
    if (checked.openQuestion !== false) expect.unreachable();
    expect(checked.next).toMatch(/Nobody has to/);
  });

  // Why: discovery can still dispatch a start after its caller gives up.
  it("cancelling a start closes only its own discovery request", async () => {
    const first = Promise.withResolvers<AbortSignal>(),
      second = Promise.withResolvers<void>(),
      answer = Promise.withResolvers<void>();
    let calls = 0;
    const env = await agentEnvironment(
      fakeApi(async (req, res) => {
        if (++calls === 1) {
          first.resolve(req.signal);
          await new Promise<void>((resolve) => req.signal.addEventListener("abort", () => resolve(), { once: true }));
          return res.destroy();
        }
        second.resolve();
        await answer.promise;
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ versions, authorizedChoices: [], operations: [] }));
      }),
    );
    const { client, json } = await connect(env);
    const controller = new AbortController();

    const args = { ticket: "EX-1", digest: `sha256:${"b".repeat(64)}` };
    const failed = expect(
      client.callTool({ name: "factory_start", arguments: args }, { signal: controller.signal }),
    ).rejects.toThrow();
    const signal = await first.promise;
    const other = json("status", { commandId: "unsent" });
    // Observe the second request while the first is still outstanding.
    await second.promise;
    controller.abort();
    await failed;
    expect(signal.aborted).toBe(true);
    answer.resolve();
    expect((await other).code, "the second call got its own answer").toBe("agent_login_unproven");
  });

  // Why: the server inherits the owner's environment. With the owner's login a chat could do everything the owner can.
  it("the tools never use FACTORY_TOKEN, and no answer holds a login", async () => {
    const { FACTORY_TOKEN_FILE: file, ...env } = (await agent("pending")).env;
    const missing = await (await connect({ ...env, FACTORY_TOKEN: "synthetic-alice" })).call("projects");
    if (missing.isError !== true) expect.unreachable();
    if (JSON.parse(missing.text).code !== "agent_login_missing") expect.unreachable();
    await chmod(file, 0o644);
    const open = await (await connect({ ...env, FACTORY_TOKEN_FILE: file })).call("projects");
    if (JSON.parse(open.text).code !== "unauthenticated") expect.unreachable();
    expect(missing.text + open.text).not.toMatch(/synthetic-alice|synthetic-chat|owner-login-canary|login create/);
  });

  // Why: an agent in the owner's terminal must act under its own name, and silence must never look like "nothing waits".
  it("the command uses the login file first and says what it can't read", async () => {
    const { run } = await agent("pending");
    const { status, stdout, stderr } = await run("waiting");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/^Approval appr-1 of item-1: .* Critical: unknown$/m);
    expect(stdout).toMatch(/^Unknown, because it can't be read: steps\.$/m);
    const denied = JSON.parse((await run("--project", "unopened", "queue", "--json")).stderr);
    if (denied.code !== "access_denied") expect.unreachable();
    expect(denied.message).toMatch(/A chat login can read and start tickets/);
    for (const { now, next } of JSON.parse((await run("list", "--json")).stdout).items)
      if (!(now && next)) expect.unreachable();
    const guide = (await run("guide")).stdout;
    if (guide.includes(source("../../../"))) expect.unreachable();
    expect(guide).toMatch(/login create <device> --chats/);
    expect(JSON.parse((await run("guide", "--json")).stdout).guide).toBe(guide.trimEnd());
  });

  // Why: a chat that is asked for a report must not start a change instead.
  it("a chat starts the kind of work that the user asked for", async () => {
    const { env, observed } = await agent("asks");
    const { json } = await connect(env);
    const { digest } = await json("ticket", { ticket: "EX-1" });
    await json("start", { ticket: "EX-1", digest, workType: "research" });
    expect(
      (await observed()).writes.map(({ operationName, expectedRevision, payload }) => ({
        operationName,
        expectedRevision,
        payload,
      })),
    ).toStrictEqual([
      { operationName: "SubmitIntake", expectedRevision: digest, payload: { ticketRef: "EX-1", workType: "research" } },
    ]);
  });
});
