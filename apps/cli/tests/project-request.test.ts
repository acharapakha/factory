// The agents' tool against the API's own login, HTTP and project requests. The tickets and the launcher are stand-ins.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import "./ends-with-runner.ts";
import { toolClient } from "./tool-client.ts";

const api = new URL("../../api/", import.meta.url);
const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const [first, second] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];

// The fixture's tickets belong to "proj-1". Here they belong to the project that the request names.
const SERVICE = `
  import { startHttp } from "./src/bindings/http.ts";
  import { instanceProjects } from "./src/bindings/instance-projects.ts";
  import { clientAuth, logins } from "./src/bindings/logins.ts";
  import { projectReadiness } from "./src/bindings/readiness.ts";
  import { terminalFixture } from "./tests/fixtures/terminal-service.ts";
  const readiness = projectReadiness(process.env);
  const tickets = terminalFixture("pending").bindings
    .filter(([name]) => ["GetTicket", "SubmitIntake", "GetCommand"].includes(name))
    .map(([name, run]) => [name, async (caller, input, params, ...rest) =>
      JSON.parse(JSON.stringify(await run(caller, input, params, ...rest)).replaceAll("proj-1", params.projectId).replace("Last", params.id === "EX-LEAK" ? "PASTED" : "Last"))]);
  const owner = await logins.owner();
  const server = await startHttp({
    host: "127.0.0.1", port: 0, clientAuth,
    checks: { protectedValues: [], scanner: { scan: async (bytes) => ({ ok: true, value: bytes.includes("PASTED") ? [{}] : [] }) } },
    visibleProjects: () => readiness.served().map((projectId) => ({ projectId, name: "project-" + projectId })),
  }, [...tickets, ...instanceProjects({
    owner: logins.owner, readiness, folder: process.env.FACTORY_PROJECT_REQUESTS,
    ownsInstance: async (who) => ("actor" in who ? who.actor : who).actorId === owner.actorId,
    listProjects: async () => readiness.served(),
  })]);
  // The test process is gone, however it ended.
  process.on("disconnect", () => process.exit());
  process.send("http://127.0.0.1:" + server.address().port);
`;

async function factory(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-project-request-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "requests");
  const loginRoot = join(root, "logins");
  for (const path of [folder, loginRoot]) mkdirSync(path, { mode: 0o700 });
  const replace = (file: string, value: object) => {
    writeFileSync(join(root, "next"), JSON.stringify(value), { mode: 0o600 });
    renameSync(join(root, "next"), file);
  };
  const login = (args: string[], owner?: string) =>
    execFileSync(process.execPath, ["src/main.ts", "login", ...args], {
      cwd: api,
      env: { FACTORY_LOGIN_ROOT: loginRoot, ...(owner && { FACTORY_TOKEN: owner }) },
      encoding: "utf8",
      timeout: 10_000,
    }).trim();
  const owner = login(["create", "owner"]);
  const env = { FACTORY_BOOT_ID: randomUUID(), FACTORY_READINESS_FILE: join(root, "ready") };
  const publish = (served: string[], ready: string[]) =>
    replace(env.FACTORY_READINESS_FILE, {
      bootId: env.FACTORY_BOOT_ID,
      served,
      ready,
      names: { [first]: "factory", [second]: "docs" },
      additions: { open: true },
    });
  publish([first], [first]);
  const child = spawn(process.execPath, ["--input-type=module", "--eval", SERVICE], {
    cwd: api,
    env: { ...env, FACTORY_LOGIN_ROOT: loginRoot, FACTORY_PROJECT_REQUESTS: folder },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof baseUrl === "string", "the service did not start");
  return {
    owner,
    login,
    publish,
    /** The environment of a program with this login. */
    as(name: string, credential: string) {
      const file = join(root, name);
      writeFileSync(file, credential, { mode: 0o600 });
      return { FACTORY_API_URL: baseUrl, FACTORY_TOKEN_FILE: file };
    },
    /** What the launcher writes beside the one request, once that is there. */
    async progress(state: string): Promise<object> {
      for (let i = 0; i < 200; i++) {
        const file = readdirSync(folder).find((name) => /^[0-9a-f]+\.request\.json$/.test(name));
        if (file) {
          const draftDigest = `sha256:${"a".repeat(64)}`;
          const since = new Date().toISOString();
          replace(join(folder, file.replace(".request.", ".state.")), { state, projectId: second, since, draftDigest });
          return JSON.parse(readFileSync(join(folder, file), "utf8"));
        }
        await pause(50);
      }
      return assert.fail("no request arrived");
    },
  };
}

// Why: the tool, the login and the API are built apart. Only together do they show that a chat can do all of it.
test("a chat asks for a project, follows it and starts a ticket in it", async (t) => {
  const { owner, login, publish, as, progress } = await factory(t);
  const chat = await toolClient(as("chat", login(["create", "chats", "--chats"], owner)));
  t.after(() => chat.close());
  const before = (await chat.call("projects")).json;
  assert.deepEqual([before.acceptsProjects, before.projects.length], [true, 1]);

  const adding = chat.call("project_add", { repository: "octo/docs", team: "Docs" });
  assert.partialDeepStrictEqual(await progress("setting_up"), {
    repository: "octo/docs",
    linearTeam: "Docs",
    name: "docs",
  });
  publish([first, second], [first, second]);
  await progress("ready");
  const { isError, json } = await adding;
  assert.equal(isError, false, JSON.stringify(json));
  assert.partialDeepStrictEqual(json, { settled: true, project: { name: "docs", projectId: second, state: "ready" } });
  const { projects } = (await chat.call("projects")).json;
  assert.partialDeepStrictEqual(projects, [
    { name: "factory", projectId: first, state: "ready" },
    { name: "docs", projectId: second, state: "ready" },
  ]);

  const inDocs = { ticket: "EX-1", project: second };
  const { digest } = (await chat.call("ticket", inDocs)).json;
  const started = (await chat.call("start", { ...inDocs, digest })).json;
  assert.partialDeepStrictEqual(started, { status: "applied", project: second, result: { id: "item-1" } });

  // Why: a chat passes on what it reads. What the owner sees in the terminal stays as it is.
  const leak = await chat.call("ticket", { ticket: "EX-LEAK", project: second });
  assert.deepEqual([leak.isError, leak.json.code], [true, "quarantined"]);
  assert.match(leak.json.message, /ticket or a comment.*looks like a login/);
  const own = [main, "ticket", "EX-LEAK", "--project", second];
  assert.match((await promisify(execFile)(process.execPath, own, { env: as("owner", owner) })).stdout, /"PASTED"/);

  login(["revoke", "chats"], owner);
  const late = await chat.call("project_add", { repository: "octo/site", team: "Site" });
  assert.deepEqual([late.isError, late.json.code], [true, "unauthenticated"]);
});

// Why: the API offers the installation's list to every program, and then refuses it to all but the owner and their chats.
test("a program's login still lists the projects it opens", async (t) => {
  const { login, as } = await factory(t);
  const env = as("program", login(["create", "helper", "--via", "helper"]));
  const { stdout } = await promisify(execFile)(process.execPath, [main, "project", "list", "--json"], { env });
  assert.deepEqual(JSON.parse(stdout), { projects: [{ projectId: first, name: `project-${first}` }] });
});
