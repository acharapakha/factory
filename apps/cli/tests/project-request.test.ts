import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { api, cli, closeCliFixtures, registerCliCleanup } from "./cli-fixture.ts";
import { toolClient } from "./tool-client.ts";

const [first, second] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"] as const;
const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const since = "2026-01-02T03:04:05.000Z";
const revision = `sha256:${"b".repeat(64)}`;
const labels = { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] };
type Client = ReturnType<typeof createClient>;
type Addition = Parameters<Client["requestProject"]>[0] & { name: string };

function factory(root: string) {
  const owner = "owner-login";
  const credentials = new Map<string, "owner" | "chat" | "program">([[owner, "owner"]]);
  let served: readonly string[] = [first];
  let ready: readonly string[] = [first];
  let addition: Addition | undefined;
  let state = "checking";
  const requested = Promise.withResolvers<Addition>();
  const completed = Promise.withResolvers<void>();
  const baseUrl = api(async (request, response) => {
    const send = (body: object, status = 200, contentType = "application/json") =>
      response
        .writeHead(status, { "content-type": contentType, "cache-control": "no-store" })
        .end(JSON.stringify(body));
    const problem = (code: string, status: number) =>
      send(
        { type: `urn:factory:problem:${code}`, title: code, code, status, retryable: false, correlationId: "corr-1" },
        status,
        "application/problem+json",
      );
    if (request.url === "/versions") return send(VERSIONS);
    const credential = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const role = credentials.get(credential);
    if (!role) return problem("unauthenticated", 401);
    if (request.url === "/v1/capabilities")
      return send({
        versions: VERSIONS,
        authorizedChoices: served,
        operations: ["ListInstanceProjects", "RequestProject"],
      });
    if (request.url === "/v1/instance/projects") {
      if (role === "program") return problem("access_denied", 404);
      const projects = served.map((projectId) => ({
        name: projectId === first ? "factory" : "docs",
        projectId,
        state: ready.includes(projectId) ? "ready" : "setting_up",
        ...(projectId === second && addition ? { ...addition, since } : {}),
      }));
      return send({ acceptsProjects: true, projects });
    }
    const input = async () => JSON.parse(Buffer.concat(await request.toArray()).toString());
    if (request.url === "/v1/instance/project-requests" && request.method === "POST") {
      if (role === "program") return problem("access_denied", 404);
      const body: Parameters<Client["requestProject"]>[0] = await input();
      const name = body.name ?? body.repository.split("/").at(-1) ?? "";
      addition = { ...body, name };
      const receipt = { requestId: body.requestId, name, state, since };
      requested.resolve(addition);
      await completed.promise;
      return send(receipt, 202);
    }
    const [, , , projectId, route, target] = request.url.split("/");
    if (projectId === undefined || !served.includes(projectId)) return problem("access_denied", 404);
    if (route === "capabilities")
      return send({
        versions: VERSIONS,
        projectId,
        name: `project-${projectId}`,
        channels: [],
        operations: ["GetTicket", "SubmitIntake", "GetCommand"],
      });
    if (route === "tickets") {
      const comment = target === "EX-LEAK" ? "PASTED" : "Last";
      return send({
        projectId,
        key: target,
        answer:
          role === "chat" && comment === "PASTED"
            ? { variant: "refusal", reason: "quarantined" }
            : { variant: "ticket", title: "Fix", description: "Body", comments: ["First", comment], labels, revision },
      });
    }
    if (route === "intakes" && request.method === "POST") {
      const command: Parameters<Client["submitIntake"]>[0] = await input();
      expect(projectId).toBe(second);
      expect(command.expectedRevision).toBe(revision);
      return send(
        {
          projectId,
          commandId: command.commandId,
          originalSchemaId: command.schemaId,
          operationName: "SubmitIntake",
          instanceId: "instance-1",
          principalScopeId: role,
          actor: { instanceId: "instance-1", actorId: role, kind: "human" },
          normalizedInputDigest: revision,
          servingBuild: "build-1",
          causation: { variant: "request", requestId: "req-1", correlationId: "corr-1" },
          disposition: "applied",
          acceptedAt: since,
          resultingRef: {
            projectId,
            kind: "item",
            id: "item-1",
            schemaId: "urn:factory:work:WorkItem:1",
            labels,
            provenanceRef: "prov-1",
          },
        },
        202,
      );
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  });
  return {
    owner,
    async login([action, name, channel]: string[], token = "") {
      if (!name) throw new Error("Missing device name");
      if (channel === "--chats" || action === "revoke") expect(token).toBe(owner);
      if (action === "revoke") {
        credentials.delete(name);
        return "";
      }
      credentials.set(name, channel === "--chats" ? "chat" : "program");
      return name;
    },
    publish(newServed: string[], newReady: string[]) {
      served = newServed;
      ready = newReady;
    },
    as(name: string, credential: string) {
      const file = join(root, name);
      writeFileSync(file, credential, { mode: 0o600 });
      return { FACTORY_API_URL: baseUrl, FACTORY_TOKEN_FILE: file };
    },
    async progress(next: string) {
      const request = await requested.promise;
      state = next;
      if (state === "ready") completed.resolve();
      return request;
    },
  };
}

describe("project request", () => {
  let project: ReturnType<typeof factory>;

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), "factory-project-request-"));
    registerCliCleanup(() => rmSync(root, { recursive: true, force: true }));
    project = factory(root);
  });
  afterEach(closeCliFixtures);

  // A chat follows the request using the public API and then starts work in the new project.
  it("a chat asks for a project, follows it and starts a ticket in it", async () => {
    const { owner, login, publish, as, progress } = project;
    const chat = await toolClient(as("chat", await login(["create", "chats", "--chats"], owner)));
    registerCliCleanup(() => chat.close());
    const before = (await chat.call("projects")).json;
    expect([before.acceptsProjects, before.projects.length]).toStrictEqual([true, 1]);

    const adding = chat.call("project_add", { repository: "octo/docs", team: "Docs" });
    expect(await progress("setting_up")).toMatchObject({
      repository: "octo/docs",
      linearTeam: "Docs",
      name: "docs",
    });
    publish([first, second], [first, second]);
    await progress("ready");
    const { isError, json } = await adding;
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json).toMatchObject({ settled: true, project: { name: "docs", projectId: second, state: "ready" } });
    const { projects } = (await chat.call("projects")).json;
    expect(projects).toMatchObject([
      { name: "factory", projectId: first, state: "ready" },
      { name: "docs", projectId: second, state: "ready" },
    ]);

    const inDocs = { ticket: "EX-1", project: second };
    const { digest } = (await chat.call("ticket", inDocs)).json;
    const started = (await chat.call("start", { ...inDocs, digest })).json;
    expect(started).toMatchObject({ status: "applied", project: second, result: { id: "item-1" } });

    // Why: a chat passes on what it reads. What the owner sees in the terminal stays as it is.
    const leak = await chat.call("ticket", { ticket: "EX-LEAK", project: second });
    expect([leak.isError, leak.json.code]).toStrictEqual([true, "quarantined"]);
    expect(leak.json.message).toMatch(/ticket or a comment.*looks like a login/);
    const own = ["ticket", "EX-LEAK", "--project", second];
    expect((await cli(as("owner", owner), own)).stdout).toMatch(/"PASTED"/);

    await login(["revoke", "chats"], owner);
    const late = await chat.call("project_add", { repository: "octo/site", team: "Site" });
    expect([late.isError, late.json.code]).toStrictEqual([true, "unauthenticated"]);
  });

  // Why: the API offers the installation's list to every program, and then refuses it to all but the owner and their chats.
  it("a program's login still lists the projects it opens", async () => {
    const { login, as } = project;
    const env = as("program", await login(["create", "helper", "--via", "helper"]));
    const { stdout } = await cli(env, ["project", "list", "--json"]);
    expect(JSON.parse(stdout)).toStrictEqual({ projects: [{ projectId: first, name: `project-${first}` }] });
  });
});
