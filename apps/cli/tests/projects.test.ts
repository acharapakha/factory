import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { toolClient } from "./tool-client.ts";

type InstanceProjects = Awaited<ReturnType<ReturnType<typeof createClient>["listInstanceProjects"]>>;
type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;

const source = (name: string) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const asked = { repository: "octo/docs", linearTeam: "Docs" };
const projectId = "00000000-0000-4000-8000-000000000001" as NonNullable<Row["projectId"]>;
const since = "2026-01-02T03:04:05.000Z" as NonNullable<Row["since"]>;

/** An API that keeps the last request. Each look at the list takes the next of `steps`, and the last one stays. */
async function api(
  t: TestContext,
  steps: readonly Partial<Row>[],
  {
    closedBecause,
    lose = 0,
    listed = [],
  }: { closedBecause?: InstanceProjects["closedBecause"]; lose?: number; listed?: readonly Partial<Row>[] } = {},
) {
  const sent: { requestId: string; name?: string }[] = [];
  let looks = 0;
  const server = createServer(async (request, response) => {
    const answer = (body: object, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (request.url === "/versions") return answer(versions);
    if (request.url === "/v1/capabilities")
      return answer({
        versions,
        authorizedChoices: [],
        operations: ["GetCapabilities", "GetVersions", "ListInstanceProjects", "RequestProject"],
      });
    if (request.method === "POST") {
      const body = JSON.parse(Buffer.concat(await request.toArray()).toString());
      sent.push(body);
      if (sent.length <= lose) return response.destroy();
      return answer({ requestId: body.requestId, name: "docs", state: "checking", since }, 202);
    }
    const last = sent.at(-1);
    const step = last && steps[Math.min(looks++, steps.length - 1)];
    const rows = last ? [{ requestId: last.requestId, ...step }] : listed;
    return answer({
      acceptsProjects: !closedBecause,
      ...(closedBecause && { closedBecause }),
      projects: rows.map((row) => ({ name: "docs", state: "checking", ...asked, ...row })),
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const state = await mkdtemp(join(tmpdir(), "factory-projects-"));
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await rm(state, { recursive: true, force: true });
  });
  const login = join(state, "login");
  await writeFile(login, "synthetic-chat\n", { mode: 0o600 });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const env = {
    FACTORY_API_URL: `http://127.0.0.1:${address.port}`,
    FACTORY_STATE_DIR: state,
    FACTORY_TOKEN_FILE: login,
  };
  const run = (...args: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, [source("main.ts"), ...args], { env, timeout: 40_000 }, (error, stdout, stderr) =>
        resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
    });
  async function call(name: string, input: Record<string, unknown> = {}) {
    const client = await toolClient(env);
    try {
      return await client.call(name, input);
    } finally {
      await client.close();
    }
  }
  return { run, call, sent };
}

const add = ["project", "add", asked.repository, "--team", asked.linearTeam];

// Why: a chat has to say what became of the user's wish without knowing how the factory works.
test("a request is followed until the project is ready, by the command and by the tool", async (t) => {
  const steps = [{}, { state: "setting_up", projectId }, { state: "ready", projectId }] as const;
  const shell = await api(t, steps);
  const { status, stdout, stderr } = await shell.run(...add);
  assert.equal(status, 0, stderr);
  assert.equal(stdout, "docs: The project is ready. Its tickets can be started.\n");

  const chat = await api(t, steps);
  const { isError, json } = await chat.call("project_add", {
    repository: asked.repository,
    team: "Docs",
    name: "manual",
  });
  assert.equal(isError, false);
  assert.equal(json.settled, true);
  assert.equal(json.project.projectId, projectId);
  assert.partialDeepStrictEqual(chat.sent, [{ repository: "octo/docs", linearTeam: "Docs", name: "manual" }]);
});

test("a refused request fails and says what to change", async (t) => {
  const matches = [
    { key: "DOC", name: "Docs" },
    { key: "DOCS", name: "Docs" },
  ] as Problem["matches"];
  const { run, call } = await api(t, [
    { state: "refused", problem: { step: "checking", code: "team_ambiguous", ...(matches && { matches }) } },
  ]);
  const { status, stderr } = await run(...add);
  assert.equal(status, 1);
  assert.match(stderr, /Ask again with the key of the right one: DOC \("Docs"\), DOCS \("Docs"\)\./);
  const refused = await call("project_add", { repository: asked.repository, team: "Docs" });
  assert.equal(refused.isError, true);
  assert.equal(refused.json.code, "team_ambiguous");
});

// Why: a second request with another ID would be refused as a duplicate of the first, which the caller never heard of.
test("a lost answer is asked for again under the same ID", async (t) => {
  const { run, sent } = await api(t, [{ state: "ready", projectId }], { lose: 1 });
  assert.equal((await run(...add)).status, 0);
  assert.equal(sent.length, 2);
  assert.equal(new Set(sent.map(({ requestId }) => requestId)).size, 1);
});

test("a closed factory gets no request and says when to come back", async (t) => {
  const { run, sent } = await api(t, [], { closedBecause: "maintenance" });
  const { status, stderr } = await run(...add);
  assert.equal(status, 1);
  assert.match(stderr, /updated or backed up.*Ask again later/);
  assert.equal(sent.length, 0);
});

test("what can't be a request isn't sent, and the caller learns its form", async (t) => {
  const { run, sent } = await api(t, []);
  const { status, stderr } = await run("project", "add", "docs", "--team", "Docs");
  assert.equal(status, 1);
  assert.match(stderr, /as owner\/name/);
  assert.equal(sent.length, 0);
});

test("every reason has a sentence of its own that names what it is about", async (t) => {
  const matches = Array.from({ length: 12 }, (_, i) => ({ key: `T${i}`, name: "Team" })) as Problem["matches"];
  const reasons: [Problem, RegExp][] = [
    [{ step: "checking", code: "repository_not_found" }, /octo\/docs.*no access/],
    [{ step: "checking", code: "repository_empty" }, /octo\/docs has no commit/],
    [{ step: "checking", code: "no_push_access" }, /may not push to octo\/docs/],
    [{ step: "checking", code: "github_login" }, /GitHub could not be asked/],
    [{ step: "checking", code: "linear_login" }, /Linear could not be asked/],
    [
      { step: "checking", code: "team_not_found", ...(matches && { matches }) },
      /"Docs"\. Similar.*T9 \("Team"\), and 2 more/,
    ],
    [{ step: "checking", code: "team_in_use" }, /"Docs" already belongs to another project\./],
    [{ step: "checking", code: "repository_in_use" }, /octo\/docs already belongs to another project\.$/],
    [{ step: "checking", code: "team_in_use", subject: "site" as NonNullable<Problem["subject"]> }, /"Docs".*site/],
    [
      { step: "checking", code: "repository_in_use", subject: "site" as NonNullable<Problem["subject"]> },
      /octo\/docs.*site/,
    ],
    [
      { step: "checking", code: "name_in_use", subject: "docs" as NonNullable<Problem["subject"]> },
      /name docs.*another name/,
    ],
    [{ step: "checking", code: "too_many_projects" }, /as many projects/],
    [{ step: "checking", code: "passthrough_on" }, /without approvals/],
    [{ step: "checking", code: "project_files_invalid" }, /project file/],
    [{ step: "checking", code: "factory_outdated" }, /changed since it started/],
    [{ step: "repository_copy", code: "setup_failed" }, /repository_copy/],
  ];
  const listed = reasons.map(([problem]) => ({ state: "refused", problem }) as const);
  const { call, run } = await api(t, [], { listed });
  const { projects } = (await call("projects")).json;
  for (const [index, [{ code }, says]] of reasons.entries()) assert.match(projects[index].now, says, code);
  assert.match((await run("project", "list")).stdout, /^- {2}"docs" {2}GitHub shows no repository octo\/docs/);
});
