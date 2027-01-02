import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { text } from "node:stream/consumers";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { createCommands, createRegistry } from "../src/index.ts";
import { cli, clock, closeCliFixtures, api as fakeApi, registerCliCleanup, type Wire } from "./cli-fixture.ts";
import { toolClient } from "./tool-client.ts";

type InstanceProjects = Awaited<ReturnType<ReturnType<typeof createClient>["listInstanceProjects"]>>;
type Row = Wire<InstanceProjects["projects"][number]>;
type Problem = NonNullable<Row["problem"]>;

const applied = JSON.parse(
  await readFile(
    new URL("../../../packages/contracts/fixtures/valid/commands/CommandReceipt/applied.json", import.meta.url),
    "utf8",
  ),
);
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const asked = { repository: "octo/docs", linearTeam: "Docs" };
const projectId = "00000000-0000-4000-8000-000000000001";
const EARLIER = "00000000-0000-4000-8000-00000000000a";
const since = "2026-01-02T03:04:05.000Z";

/** The receipt of a change: it was taken in, and nothing says more about it. */
const accepted = ({ commandId, schemaId }: { commandId?: string; schemaId?: string }) => {
  const { disposition: _applied, resultingRef: _ref, ...receipt } = applied.value;
  const id = { projectId, commandId, originalSchemaId: schemaId };
  return { ...receipt, ...id, operationName: "ChangeProject", disposition: "accepted" };
};

/** An API that keeps the last request. Each look at the list takes the next of `steps`, and the last one stays. */
async function api(
  steps: readonly Partial<Row>[],
  {
    closedBecause,
    lose = 0,
    listed = [],
    stored = "checking",
    internet,
    silent = false,
    repeat,
    down,
  }: {
    closedBecause?: InstanceProjects["closedBecause"];
    lose?: number;
    listed?: readonly Partial<Row>[];
    /** The state in the answer to a request. */
    stored?: Row["state"];
    internet?: "open" | "listed";
    /** After a request the list never answers. */
    silent?: boolean;
    /** The code that refuses every attempt after the lost ones. */
    repeat?: string;
    /** The address that only ever answers 503. */
    down?: string;
  } = {},
) {
  const sent: { requestId: string; name?: string; commandId?: string; schemaId?: string; payload?: object }[] = [];
  let looks = 0;
  let polls = 0;
  const baseUrl = fakeApi(async (request, response) => {
    const answer = (body: object, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const refuse = (code: string, status = 503) =>
      response.writeHead(status, { "content-type": "application/problem+json" }).end(
        JSON.stringify({
          type: `urn:factory:problem:${code}`,
          title: "Refused",
          status,
          code,
          retryable: status === 503,
          correlationId: EARLIER,
        }),
      );
    // Setup closes the project within moments, and with it the receipt.
    if (request.url?.startsWith(`/v1/projects/${projectId}/commands/`)) return refuse("access_denied", 404);
    if (request.method === "GET" && request.url === down) return refuse("POLICY_STORE_UNAVAILABLE");
    if (request.url === "/versions") return answer(versions);
    if (request.url === "/v1/capabilities")
      return answer({
        versions,
        authorizedChoices: [projectId],
        operations: ["GetCapabilities", "GetVersions", "ListInstanceProjects", "RequestProject"],
      });
    if (request.url === `/v1/projects/${projectId}/capabilities`)
      return answer({
        projectId,
        versions,
        name: "one",
        operations: [
          "GetTicket",
          "SubmitIntake",
          ...(listed[0]?.revision ? ["GetCommand", "ControlProjectLifecycle", "ChangeProject"] : []),
        ],
        channels: [],
      });
    if (request.method === "POST") {
      const body = JSON.parse(Buffer.concat(await request.toArray()).toString());
      sent.push(body);
      if (request.url === `/v1/projects/${projectId}/lifecycle`) {
        const { commandId, schemaId } = body;
        const { resultingRef, ...receipt } = applied.value;
        return answer(
          {
            ...receipt,
            projectId,
            commandId,
            originalSchemaId: schemaId,
            operationName: "ControlProjectLifecycle",
            resultingRef: { ...resultingRef, projectId, kind: "project", id: projectId },
          },
          202,
        );
      }
      if (sent.length <= lose) return response.destroy();
      if (request.url === `/v1/projects/${projectId}/changes`) return answer(accepted(body), 202);
      if (repeat) return refuse(repeat);
      return answer({ requestId: body.requestId, name: "docs", state: stored, since, internet }, 202);
    }
    const last = sent.at(-1);
    if (last) polls += 1;
    if (last && silent) return;
    // A change isn't in the list at once, and it names neither a repository nor a team.
    if (last?.payload) {
      const row = { name: "docs", requestId: last.commandId, ...steps[Math.min(looks++, steps.length - 1)] };
      return answer({ acceptsProjects: true, projects: [row] });
    }
    const step = last && steps[Math.min(looks++, steps.length - 1)];
    const rows = last ? [{ requestId: last.requestId, ...step }] : listed;
    return answer({
      acceptsProjects: !closedBecause,
      ...(closedBecause && { closedBecause }),
      projects: rows.map((row) => ({ name: "docs", state: "checking", ...asked, ...row })),
    });
  });
  const state = await mkdtemp(join(tmpdir(), "factory-projects-"));
  registerCliCleanup(async () => {
    await rm(state, { recursive: true, force: true });
  });
  const login = join(state, "login");
  await writeFile(login, "synthetic-chat\n", { mode: 0o600 });
  const env = {
    FACTORY_API_URL: baseUrl,
    FACTORY_STATE_DIR: state,
    FACTORY_TOKEN_FILE: login,
  };
  const run = (...args: string[]) => cli(env, args);
  async function call(name: string, input: Record<string, unknown> = {}) {
    const client = await toolClient(env);
    try {
      return await client.call(name, input);
    } finally {
      await client.close();
    }
  }
  /** The command in this process, with a shorter time to look what comes of the request. */
  async function brief(requestId?: string, change?: object) {
    const { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir } = env;
    const commands = createCommands(() => ({ baseUrl, stateDir, token: "synthetic-chat" }), {
      projectMs: 1_500,
      clock: clock(),
    });
    const registry = createRegistry();
    registry.add({
      name: "add",
      summary: "",
      run: () =>
        change ? commands.changeProject("docs", undefined, change) : commands.addProject({ ...asked, requestId }),
    });
    const [out, err] = [new PassThrough(), new PassThrough()];
    const status = await registry.run(["add", "--json"], { input: Readable.from([]), out, err });
    out.end();
    err.end();
    return { status, json: JSON.parse((await text(out)) || (await text(err))) };
  }
  return { run, call, sent, brief, polls: () => polls };
}

const add = ["project", "add", asked.repository, "--team", asked.linearTeam];

describe("projects", () => {
  afterEach(closeCliFixtures);

  // Why: approval must send only the proposal the owner can see, and never guess one.
  it("requests tools and approves a listed setup", async () => {
    const ready = { projectId, state: "ready", revision: "4" } as const;
    const change = ["project", "change", "docs"];
    const tools = "Java 25, Maven";
    const first = await api([ready], { listed: [ready] });
    expect((await first.run(...change, "--tools", tools)).status).toBe(0);
    expect((await first.run(...change, "--approve-setup", "0000000000000000")).status).toBe(1);
    expect(first.sent).toMatchObject([{ payload: { environment: JSON.stringify({ tools }) } }]);
    const note = "# Found mvn. Versions and completeness were not checked. Read the lines before approving.";
    const proposedInstructions = `${note}\nUSER 10001:10001\nRUN command -v mvn`;
    const environment = JSON.stringify({ tools, proposedInstructions });
    const owner = await api([ready], { listed: [{ ...ready, environment }] });
    const listed = (await owner.run("project", "list")).stdout;
    expect(listed).toContain(`"${note}"\n  "USER 10001:10001"\n  "RUN command -v mvn"`);
    const digest = listed.match(/project change docs --approve-setup ([a-f0-9]{16})/)?.[1];
    if (!digest) expect.unreachable();
    expect((await owner.run(...change, "--approve-setup", digest)).status).toBe(0);
    expect(owner.sent).toMatchObject([
      { payload: { environment: JSON.stringify({ approveSetup: proposedInstructions }) } },
    ]);
  });

  it("refuses the listed approval command after the runner replaces the proposal", async () => {
    const ready = { projectId, state: "ready", revision: "4" } as const;
    const row = { ...ready, environment: JSON.stringify({ proposedInstructions: "RUN a" }) };
    const owner = await api([ready], { listed: [row] });
    const output = (await owner.run("project", "list")).stdout;
    const command = output.match(/project change docs --approve-setup [a-f0-9]+/)?.[0];
    if (!command) expect.unreachable();
    row.environment = JSON.stringify({ proposedInstructions: "RUN b" });
    expect((await owner.run(...command.split(" "))).status).toBe(1);
    expect(owner.sent).toHaveLength(0);
  });

  it("shows a failed saved build and quotes its output", async () => {
    const environmentBuild = {
      state: "failed",
      since,
      untrustedOutput: "Failed step — RUN false\nExited with status 1.",
    } as const;
    const owner = await api([], { listed: [{ projectId, state: "ready", environmentBuild }] });
    const output = (await owner.run("project", "list")).stdout;
    expect(output).toContain(`Environment build: failed since ${since}.`);
    expect(output).toContain("New tickets cannot start on this revision.");
    expect(output).toContain('"Failed step — RUN false"\n  "Exited with status 1."');
    const json = JSON.parse((await owner.run("project", "list", "--json")).stdout);
    expect(json.projects[0].environmentBuild).toEqual(environmentBuild);
  });

  // Why: "its next start tries again" would send the owner away from the one thing that they have to put right.
  it("the list says why a project's programs don't run", async () => {
    const downReason = "They ended again and again, so the factory stopped trying: worker ended";
    const served = { name: "docs", projectId, revision: "7", state: "down" } as const;
    const said = async (row: Partial<Row>) =>
      (await (await api([row], { listed: [row] })).run("project", "list")).stdout;
    expect(await said({ ...served, downReason })).toContain(`The project's programs don't run. ${downReason}`);
    expect(await said(served)).toContain("its next start tries again");
  });

  it("lists models, efforts and provider problems for the named project", async () => {
    const modelChoices = {
      checkedAt: since,
      models: [
        { id: "claude-opus-4", name: "Claude Opus 4", provider: "claude", efforts: ["medium"] },
        {
          id: "codex-sol",
          name: "Codex Sol",
          provider: "codex",
          efforts: ["high"],
          unavailable: "This project uses another provider.",
        },
      ],
      providerProblems: [{ provider: "agy", reason: "Sign in to the provider with a subscription." }],
    };
    const owner = await api([], { listed: [{ projectId, state: "ready", revision: "7", modelChoices }] });
    const output = await owner.run("project", "models", "docs");
    expect(output.status).toBe(0);
    expect(output.stdout).toContain(`Provider models checked at ${since}.`);
    expect(output.stdout).toContain("claude-opus-4  Claude Opus 4  [medium]");
    expect(output.stdout).toContain("codex-sol  Codex Sol  [high]  This project uses another provider.");
    expect(output.stdout).toContain("agy  Sign in to the provider with a subscription.");
    expect(JSON.parse((await owner.run("project", "models", "docs", "--json")).stdout)).toEqual(modelChoices);
  });

  it("lists installed settings and the values from the next setup", async () => {
    const row: Partial<Row> = {
      projectId,
      state: "ready",
      settings: {
        allowedTeamIds: { current: { value: ["DOC", "WEB"], source: "change" }, next: ["OPS"] },
        teams: {
          current: [{ id: "DOC", name: "Documentation" }, { id: "WEB" }],
          next: [{ id: "OPS", name: "Operations" }],
        },
        workType: { current: { value: "ticket_with_review", source: "file" } },
      },
    };
    const owner = await api([], { listed: [row] });
    const { stdout } = await owner.run("project", "list");
    expect(stdout).toContain('Teams: ["Documentation","WEB"] (project change).');
    expect(stdout).toContain('Teams after setup: ["Operations"] (project file).');
    expect(stdout).toContain('Work type: "ticket_with_review" (project file).');
    const json = await owner.run("project", "list", "--json");
    expect(JSON.parse(json.stdout).projects[0].settings).toStrictEqual(row.settings);
  });

  it("lists running internet policies, restricts host names when omitted and omits unknown policies", async () => {
    const secondId = "00000000-0000-4000-8000-000000000002";
    const thirdId = "00000000-0000-4000-8000-000000000003";
    const fourthId = "00000000-0000-4000-8000-000000000004";
    const fifthId = "00000000-0000-4000-8000-000000000005";
    const listed: Partial<Row>[] = [
      {
        name: "open-app",
        projectId,
        state: "ready",
        network: { internet: "open" },
      },
      {
        name: "listed-app",
        projectId: secondId,
        state: "ready",
        network: { internet: "listed", allowedHosts: ["registry.npmjs.org", "docs.example.org"] },
      },
      {
        name: "isolated",
        projectId: thirdId,
        state: "ready",
        network: { internet: "listed", allowedHosts: [] },
      },
      {
        name: "chat-view",
        projectId: fourthId,
        state: "ready",
        network: { internet: "listed" },
      },
      {
        name: "unknown-reach",
        projectId: fifthId,
        state: "ready",
      },
    ];
    const owner = await api([], { listed });
    const { status, stdout } = await owner.run("project", "list");
    expect(status).toBe(0);
    expect(stdout).toContain("Internet: open (any public internet address).");
    expect(stdout).toContain("Internet: listed (registry.npmjs.org, docs.example.org).");
    expect(stdout).toContain("Internet: listed (no hosts).");
    expect(stdout).toContain("Internet: listed (named hosts).");
    const unknownLine = stdout.split("\n").find((line) => line.includes('"unknown-reach"'));
    expect(unknownLine).toBeDefined();
    expect(unknownLine).not.toContain("Internet:");
    const json = JSON.parse((await owner.run("project", "list", "--json")).stdout);
    expect(json.projects.map((p: Row) => p.network)).toStrictEqual(listed.map((p) => p.network));
  });

  // Why: The offer on addition must be repeatable from the list and require an explicit owner change.
  it("offers a copyable devcontainer command and shows the chosen environment", async () => {
    const path = ".devcontainer/devcontainer.json";
    const ready = { projectId, state: "ready", revision: "4" } as const;
    const offer = { ...ready, environment: "null", proposedDevcontainer: path };
    const command = ["project", "change", "docs", "--devcontainer", path];
    const added = await api([offer]);
    expect((await added.run(...add)).stdout).toContain(command.join(" "));
    expect(added.sent[0]).not.toHaveProperty("environment");
    const environment = JSON.stringify({ devcontainer: path });
    const owner = await api([ready], { listed: [offer] });
    expect((await owner.run("project", "list")).stdout).toContain(command.join(" "));
    expect((await owner.run(...command)).status).toBe(0);
    expect(owner.sent).toMatchObject([{ payload: { environment } }]);
    const configured = await api([ready], { listed: [{ ...ready, environment }] });
    expect((await configured.run("project", "list")).stdout).toContain(environment);
    expect((await configured.run("project", "change", "docs", "--remove-environment")).status).toBe(0);
    expect(configured.sent).toMatchObject([{ payload: { environment: "null" } }]);
  });

  // Why: A lifecycle command must act on the named project at the revision just read.
  it("stop and start use the named project's revision and the owner command", async () => {
    for (const [action, variant] of [
      ["stop", "suspend"],
      ["start", "resume"],
    ] as const) {
      const { run, sent } = await api([], {
        listed: [{ projectId, state: action === "stop" ? "ready" : "paused", revision: "4" }],
      });
      const result = await run("project", action, "docs");
      expect(result.status, result.stderr).toBe(0);
      expect(sent).toMatchObject([{ expectedRevision: "4", payload: { variant } }]);
      expect(result.stdout).toMatch(/Applied/);
    }
  });

  // Why: the receipt says only that the factory has the change. Nobody may read it as "the new settings count".
  it("a change is followed to its end, and is never called done before", async () => {
    const listed = [{ projectId, state: "ready", revision: "4" }] as const;
    const change = ["project", "change", "docs", "--effort", "low", "--team", "Docs", "--team", "Web"];
    const going = { projectId, changeOf: projectId, state: "setting_up" } as const;
    const done = await api([going, { projectId, state: "ready" }], { listed });
    const { status, stdout, stderr } = await done.run(...change);
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/new settings count from the next ticket.*profile of its own.*p-00000000/s);
    expect(done.sent).toMatchObject([
      { expectedRevision: "4", payload: { effort: "low", linearTeams: ["Docs", "Web"] } },
    ]);

    const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
    const refused = await (await api([{ changeOf: projectId, state: "refused", problem }], { listed })).run(...change);
    if (refused.status !== 1) expect.unreachable();
    expect(refused.stderr).toMatch(/ticket DOC-12 is still open/);

    const waiting = await (await api([going], { listed })).brief(undefined, {});
    if (waiting.status !== 3) expect.unreachable();
    if (waiting.json.status !== "pending") expect.unreachable();
    expect(waiting.json.message).toMatch(/goes back to the earlier ones.*project list/);
  });

  it("sends a replacement model pool or resets it", async () => {
    const listed = [{ projectId, state: "ready", revision: "4" }] as const;
    const change = ["project", "change", "docs"];
    const chosen = await api([{ projectId, state: "ready" }], { listed });
    const output = await chosen.run(...change, "--pool-model", "codex/sol/high", "--pool-model", "claude/opus/medium");
    expect(output.status, output.stderr).toBe(0);
    expect(chosen.sent).toMatchObject([
      {
        payload: {
          modelSelection: [
            { provider: "codex", model: "sol", effort: "high" },
            { provider: "claude", model: "opus", effort: "medium" },
          ],
        },
      },
    ]);
    const reset = await api([{ projectId, state: "ready" }], { listed });
    expect((await reset.run(...change, "--reset-model-pool")).status).toBe(0);
    expect(reset.sent).toMatchObject([{ payload: { modelSelection: null } }]);

    const refused = await api(
      [
        {
          changeOf: projectId,
          state: "refused",
          problem: {
            step: "checking",
            code: "model_choice_unavailable",
            missingRoles: ["validator"],
          },
        },
      ],
      { listed },
    );
    expect((await refused.run(...change, "--pool-model", "codex/sol/high")).stderr).toContain(
      "The selection needs a usable model for validator.",
    );
  });

  // Why: Invalid settings must never reach the owner endpoint.
  it("what a change can't be isn't sent, and a sentence says who can do it", async () => {
    const { run, sent } = await api([], { listed: [{ projectId, state: "ready", revision: "4" }] });
    for (const option of [["--allowed-host", "example.org"], ["--passthrough"]]) {
      const { status, stderr } = await run("project", "change", "docs", "--effort", "low", ...option);
      if (status !== 1) expect.unreachable();
      expect(stderr).toMatch(/owner changes allowedHosts or passthrough in the project's file/);
    }
    if ((await run("project", "change", "docs")).status !== 2) expect.unreachable();
    if (sent.length !== 0) expect.unreachable();
  });

  // Why: a chat has to say what became of the user's wish without knowing how the factory works.
  it("a request is followed until the project is ready, by the command and by the tool", async () => {
    const steps = [{}, { state: "setting_up", projectId }, { state: "ready", projectId }] as const;
    const shell = await api(steps, { internet: "open" });
    const { status, stdout, stderr } = await shell.run(...add);
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/^docs: The project is ready\. Its tickets can be started\./);
    expect(stdout).toContain("any public internet address, so code can be sent out");
    expect(stdout).toContain('"internet: listed" limits access to named hosts');

    const chat = await api(steps, { internet: "listed" });
    const { isError, json } = await chat.call("project_add", {
      repository: asked.repository,
      team: "The folder of tickets: Notes",
      name: "manual",
      providers: ["codex", "claude"],
    });
    if (isError !== false) expect.unreachable();
    if (json.settled !== true) expect.unreachable();
    if (json.project.projectId !== projectId) expect.unreachable();
    expect(json.project.now).not.toContain("any public internet address");
    expect(chat.sent).toMatchObject([
      {
        repository: "octo/docs",
        linearTeam: "The folder of tickets: Notes",
        name: "manual",
        providers: ["codex", "claude"],
      },
    ]);
  });

  it("warns when a retry creates an open project and only when the server confirms open access", async () => {
    const ready = [{ state: "ready", projectId }] as const;
    const open = await api(ready, { internet: "open" });
    const retry = await open.run(...add, "--request-id", EARLIER);
    expect(retry.stdout).toContain("any public internet address");
    for (const server of [await api(ready, { internet: "listed" }), await api(ready)]) {
      const { status, stdout } = await server.run(...add);
      expect(status).toBe(0);
      expect(stdout).not.toContain("any public internet address");
    }
  });

  it("warns when an open project is down after its file was written", async () => {
    const problem = { step: "repository_copy", code: "setup_failed" };
    const { run } = await api([{ state: "down", projectId, problem }], { internet: "open" });
    const { status, stderr } = await run(...add);
    expect(status).toBe(1);
    expect(stderr).toContain("Setup failed");
    expect(stderr).toContain("any public internet address");
  });

  it("warns on a retry while an open project waits for the database", async () => {
    const problem = { step: "checking", code: "database_unavailable" };
    const { brief } = await api([{ state: "setting_up", projectId, problem }], { internet: "open" });
    const { status, json } = await brief(EARLIER);
    expect([status, json.status, json.requestId]).toStrictEqual([3, "pending", EARLIER]);
    expect(json.message).toContain("database does not answer");
    expect(json.message).toContain("any public internet address");
  });

  // Why: A refused setup needs a reason the requester can act on.
  it("a refused request fails and says what to change", async () => {
    const matches = [
      { key: "DOC", name: "Docs" },
      { key: "DOCS", name: "Docs" },
    ];
    const problem = { step: "checking", code: "team_ambiguous", matches };
    const { run, call } = await api([{ state: "refused", problem }], { internet: "open" });
    const { status, stderr } = await run(...add);
    if (status !== 1) expect.unreachable();
    expect(stderr).toMatch(/Ask again with the key of the right one: DOC \("Docs"\), DOCS \("Docs"\)\./);
    expect(stderr).not.toContain("any public internet address");
    const refused = await call("project_add", { repository: asked.repository, team: "Docs" });
    if (refused.isError !== true) expect.unreachable();
    if (refused.json.code !== "team_ambiguous") expect.unreachable();
  });

  // Why: a newer factory can have a problem that this program doesn't know. It must not call that a success.
  it("a ready project with an unknown problem is no success, for a request and for a change", async () => {
    const problem = { step: "checking", code: "added" } as const;
    const steps = [{ state: "ready", projectId, problem }] as const;
    const listed = [{ projectId, state: "ready", revision: "4" }] as const;
    for (const command of [add, ["project", "change", "docs", "--effort", "low"]]) {
      const { status, stdout, stderr } = await (await api(steps, { listed })).run(...command);
      expect([status, stdout]).toStrictEqual([1, ""]);
      expect(stderr).toMatch(/added.*a problem that this app doesn't know/);
    }
  });

  // Why: a newer factory's step is any text, and it must not write lines of its own into the list.
  it("an unknown step stays on its project's line", async () => {
    const problem = { step: "copy\n\u001b[2Jdocs  The project is ready", code: "setup_failed" } as const;
    const { run } = await api([], { listed: [{ state: "refused", problem }] });
    const { status, stdout } = await run("project", "list");
    if (status !== 0) expect.unreachable();
    expect(stdout).toMatch(/Setup failed at the step "copy.*The project is ready"\. The factory's log says why\./);
    expect(stdout.trimEnd().split("\n").length, stdout).toBe(1);
    if (stdout.includes("\u001b")) expect.unreachable();
  });

  // Why: a second request with another ID would be refused as a duplicate of the first, which the caller never heard of.
  it("a lost answer is asked for again under the same ID", async () => {
    const { run, sent } = await api([{ state: "ready", projectId }], { lose: 1 });
    if ((await run(...add)).status !== 0) expect.unreachable();
    if (sent.length !== 2) expect.unreachable();
    if (new Set(sent.map(({ requestId }) => requestId)).size !== 1) expect.unreachable();
  });

  // Why: with a new ID the repeat would be a second request. The first may be stored although nobody said so.
  it("an unknown outcome names the request's ID, and a repeat with it is the same request", async () => {
    const { run, call, sent } = await api([{ state: "ready", projectId }], { lose: 4, closedBecause: undefined });
    const lost = await run(...add, "--json");
    if (lost.status !== 3) expect.unreachable();
    const { status, requestId } = JSON.parse(lost.stdout);
    if (status !== "unknown") expect.unreachable();
    expect(requestId).toBe(sent[0]?.requestId);

    const input = { repository: asked.repository, team: "Docs", requestId };
    const again = await call("project_add", input);
    expect([again.isError, again.json.status, again.json.requestId]).toStrictEqual([false, "unknown", requestId]);
    if ((await call("project_add", input)).json.settled !== true) expect.unreachable();
    if ((await run(...add, "--request-id", String(requestId))).status !== 0) expect.unreachable();
    expect([sent.length, new Set(sent.map((each) => each.requestId)).size]).toStrictEqual([6, 1]);
  });

  // Why: the first attempt may be stored although its repeat was refused, for example because the factory closed meanwhile.
  it("a refused repeat leaves the outcome unknown, and a refused first attempt doesn't", async () => {
    const repeat = "login_unavailable";
    if ((await (await api([], { lose: 1, repeat })).brief()).json.status !== "unknown") expect.unreachable();
    if ((await (await api([], { repeat: "POLICY_STORE_UNAVAILABLE" })).brief()).json.status !== "unknown")
      expect.unreachable();
    const first = await (await api([], { repeat })).brief();
    expect([first.status, first.json.code]).toStrictEqual([1, repeat]);
  });

  // Why: A retry can recover a request accepted before maintenance.
  it("a request that the factory has is asked for again while it takes no new ones", async () => {
    const { run, sent } = await api([{ state: "ready", projectId }], { closedBecause: "restart_needed" });
    const refused = await run(...add);
    expect(refused.stderr).toMatch(/can't be added right now\. The owner has to update or restart/);
    if (sent.length !== 0) expect.unreachable();
    if ((await run(...add, "--request-id", EARLIER)).status !== 0) expect.unreachable();
    if (sent[0]?.requestId !== EARLIER) expect.unreachable();
  });

  // Why: the caller was told to repeat with this ID. "Refused" would make them give up or ask with a new one.
  it("a repeat keeps its ID while the factory can't list its projects or answers nothing", async () => {
    const known = await api([], { down: "/v1/instance/projects" });
    expect((await known.brief(EARLIER)).json.status).toStrictEqual("pending");
    if (known.sent.length !== 1) expect.unreachable();
    const early = await api([], { down: "/v1/capabilities" });
    const { status, json } = await early.brief(EARLIER);
    expect([status, json.status, json.requestId, early.sent.length]).toStrictEqual([3, "unknown", EARLIER, 0]);
  });

  // Why: "done" would send the agent on to a project that isn't there.
  it("a request that isn't settled in time is pending, also when the list doesn't answer", async () => {
    for (const silent of [false, true]) {
      const { brief, sent, polls } = await api([{ state: "setting_up", projectId }], { silent, internet: "open" });
      const { status, json } = await brief();
      expect([status, json.status, json.requestId]).toStrictEqual([3, "pending", sent[0]?.requestId]);
      expect(json.message).toMatch(/^The factory has the request\./);
      expect(json.message).toContain("any public internet address");
      if (!(polls() > 0)) expect.unreachable("the list was asked");
    }
  });

  // Why: A refused replay needs the reason recorded by the factory.
  it("a repeated request that was refused says why, or at least that it was refused", async () => {
    const problem = { step: "checking", code: "repository_empty" } as const;
    const known = await (await api([{ state: "refused", problem }], { lose: 1, stored: "refused" })).brief();
    expect([known.status, known.json.code]).toStrictEqual([1, "repository_empty"]);
    const silent = await (await api([], { lose: 1, stored: "refused", silent: true })).brief();
    expect([silent.status, silent.json.code]).toStrictEqual([1, "project_refused"]);
  });

  // Why: a chat passes on what it reads, and the source project's paths and other projects' names are not its business.
  it("the list keeps private paths and the names of projects that the login doesn't open", async () => {
    const found: NonNullable<Row["found"]> = {
      repository: asked.repository,
      account: "octo",
      baseBranch: "main",
      team: { key: "DOC", name: "Docs" },
      profile: "writer",
      model: "model-1",
      effort: "high",
      workType: "ticket",
      allowedHosts: [],
      skippedPaths: ["private/plan.md"],
    };
    const inUse = (subject: string): Problem => ({ step: "checking", code: "repository_in_use", subject });
    const { call, run } = await api([], {
      listed: [
        { name: "site", projectId, state: "ready", found },
        { state: "refused", problem: inUse("hidden-one") },
        { state: "refused", problem: inUse("site") },
        { state: "refused", problem: { ...inUse("hidden-one"), code: "name_in_use" } },
        { name: "hidden-two", state: "refused", problem: inUse("hidden-two") },
        { state: "refused", problem: { ...inUse("site"), code: "name_in_use" } },
      ],
    });
    const { json } = await call("projects");
    for (const said of [
      JSON.stringify(json),
      (await run("project", "list", "--json")).stdout,
      (await run("project", "list")).stdout,
    ])
      expect(said).not.toMatch(/private\/plan|hidden-one/);
    expect(json.projects[1].now).toMatch(/already belongs to another project\.$/);
    expect(json.projects[2].now).toMatch(/already belongs to the project site\.$/);
    // The caller's own word for the refused project doesn't confirm that another one has this name.
    expect(json.projects[4].now).toMatch(/already belongs to another project\.$/);
    expect(json.projects[5].now).toMatch(/^The name docs is already taken/);
  });

  // Why: A closed installation cannot accept new work.
  it("a closed factory gets no request and says when to come back", async () => {
    const { run, sent } = await api([], { closedBecause: "maintenance" });
    const { status, stderr } = await run(...add);
    if (status !== 1) expect.unreachable();
    expect(stderr).toMatch(/updated or backed up.*Ask again later/);
    if (sent.length !== 0) expect.unreachable();
  });

  // Why: Invalid project names must fail locally.
  it("what can't be a request isn't sent, and the caller learns its form", async () => {
    const { run, sent } = await api([]);
    const { status, stderr } = await run("project", "add", "docs", "--team", "Docs");
    if (status !== 1) expect.unreachable();
    expect(stderr).toMatch(/as owner\/name/);
    if (sent.length !== 0) expect.unreachable();
  });

  // Why: Distinct setup failures need distinct recovery advice.
  it("every reason has a sentence of its own that names what it is about", async () => {
    const matches = Array.from({ length: 12 }, (_, i) => ({ key: `T${i}`, name: "Team" }));
    const reasons: [Problem, RegExp][] = [
      [{ step: "checking", code: "repository_not_found" }, /octo\/docs.*no access/],
      [{ step: "checking", code: "repository_empty" }, /octo\/docs has no commit/],
      [{ step: "checking", code: "no_push_access" }, /may not push to octo\/docs/],
      [{ step: "checking", code: "github_login" }, /GitHub could not be asked/],
      [{ step: "checking", code: "linear_login" }, /Linear could not be asked/],
      [{ step: "ticket_tracker", code: "tracker_unreadable" }, /cannot read the ticket source "Docs"\./],
      [{ step: "checking", code: "provider_unavailable" }, /requested provider has no usable models/],
      [{ step: "checking", code: "team_not_found", matches }, /"Docs"\. Similar.*T9 \("Team"\), and 2 more/],
      [{ step: "checking", code: "team_in_use", subject: "site" }, /"Docs".*site/],
      [{ step: "checking", code: "repository_in_use", subject: "site" }, /octo\/docs.*site/],
      [{ step: "checking", code: "name_in_use", subject: "docs" }, /name docs.*another name/],
      [{ step: "checking", code: "too_many_projects" }, /as many projects/],
      [{ step: "checking", code: "passthrough_on" }, /At most one project.*passthrough: true/],
      [{ step: "checking", code: "project_files_invalid" }, /project file/],
      [{ step: "checking", code: "factory_outdated" }, /changed since it started/],
      [{ step: "checking", code: "ticket_open", ticket: "DOC-12" }, /DOC-12 is still/],
      [{ step: "checking", code: "ticket_open" }, /^A ticket is still open/],
      [{ step: "checking", code: "project_stopped" }, /Start it/],
      [{ step: "checking", code: "custom_profiles" }, /several models.*edit its file/],
      [{ step: "repository_copy", code: "setup_failed" }, /repository_copy/],
    ];
    const site = { name: "site", state: "ready", projectId } as const;
    const listed = [...reasons.map(([problem]) => ({ state: "refused", problem }) as const), site];
    const { call, run } = await api([], { listed });
    const { projects } = (await call("projects")).json;
    for (const [index, [{ code }, says]] of reasons.entries()) expect(projects[index].now, code).toMatch(says);
    expect((await run("project", "list")).stdout).toMatch(/^- {2}"docs" {2}GitHub shows no repository octo\/docs/);
  });
});
