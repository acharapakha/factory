import { afterEach, describe, expect, it } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";
import { toolClient } from "./tool-client.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "00000000-0000-4000-8000-000000000001";
const HOST = "registry.npmjs.org";
const ADD = ["project", "add", "octo/docs", "--team", "Docs"];

/** A factory in which every request for a project comes to the given outcome. */
async function factory(outcome: object) {
  let requestId: string | undefined;
  const sent: unknown[] = [];
  const baseUrl = fakeApi(async (request, response) => {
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
      const input = JSON.parse(Buffer.concat(await request.toArray()).toString());
      sent.push(input);
      requestId = input.requestId;
      return send({ ...row, requestId, state: "checking" }, 202);
    }
    const asked = { ...row, requestId, repository: "octo/docs", linearTeam: "Docs", ...outcome };
    return send({ acceptsProjects: true, projects: requestId ? [asked] : [] });
  });

  const env = await factoryEnvironment(baseUrl);
  const login = join(env.FACTORY_STATE_DIR, "login");
  await writeFile(login, "synthetic-chat\n", { mode: 0o600 });
  return {
    run: (...args: string[]) => cli(env, args),
    sent,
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

describe("project network", () => {
  afterEach(closeCliFixtures);

  // A submitted grant belongs to the add request, including a retry of the same request.
  it("the owner can send host approvals with the add command", async () => {
    const { run, sent } = await factory({ state: "ready", projectId: PROJECT });
    const result = await run(...ADD, "--allowed-host", HOST);
    expect(result.status, result.stderr).toBe(0);
    expect(sent).toMatchObject([{ allowedHosts: [HOST] }]);
  });

  // Why: An owner who reads that nothing is allowed looks for a fault or allows the address again.
  it("the answer after adding a project and the list name the same allowed hosts", async () => {
    const found = {
      repository: "octo/docs",
      account: "octo",
      baseBranch: "main",
      team: { key: "DOC", name: "Docs" },
      profile: "main",
      model: "model-1",
      effort: "high",
      workType: "ticket",
      allowedHosts: [],
      skippedPaths: [],
    };
    const answers = async (hosts: object, state = "ready") => {
      const { run } = await factory({ state, projectId: PROJECT, found: { ...found, ...hosts } });
      const { stdout } = await run(...ADD);
      const { projects } = JSON.parse((await run("project", "list", "--json")).stdout);
      expect(projects[0].found).not.toHaveProperty("allowedHosts");
      return { added: stdout, listed: (await run("project", "list")).stdout, hosts: projects[0].found.approvedHosts };
    };
    const approvedHosts = [HOST, "docs.example.org"];
    const some = await answers({ approvedHosts, packageHosts: [HOST] });
    const none = await answers({ approvedHosts: [] });
    const older = await answers({});
    expect([some.hosts, none.hosts, older.hosts]).toStrictEqual([approvedHosts, [], undefined]);
    for (const said of [some.added, some.listed])
      expect(said).toContain(`Network addresses allowed when it was added: ${HOST}, docs.example.org.`);
    for (const said of [none.added, none.listed])
      expect(said).toContain("No network address was allowed when it was added.");
    // An older record doesn't tell what was allowed.
    for (const said of [older.added, older.listed]) expect(said).not.toMatch(/network address/i);
    // Setup can still fail, so nothing is allowed yet.
    const pending = await answers({ approvedHosts }, "setting_up");
    for (const said of [pending.added, pending.listed]) {
      expect(said).toContain(`Network addresses that will be allowed once it is set up: ${HOST}, docs.example.org.`);
      expect(said).not.toContain("allowed when it was added");
    }
  });

  it("an addition missing a package host tells the owner how to approve it", async () => {
    const { run } = await factory({
      state: "refused",
      problem: { step: "checking", code: "package_hosts_missing", missingHosts: [HOST] },
    });
    const { status, stdout, stderr } = await run(...ADD);
    expect([status, stdout]).toStrictEqual([1, ""]);
    expect(stderr).toContain(`--allowed-host ${HOST}`);
    const listed = await run("project", "list");
    expect(listed.stdout).toContain(`Package setup needs ${HOST}`);
    expect(listed.stdout).not.toContain("tickets can be started");
  });

  // Why: Network instructions for a refused project would imply that setup succeeded.
  it("a refused request says nothing about hosts", async () => {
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
});
