// Asking for a project and listing projects, over HTTP. The database is a stand-in, the files are real.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import type { CommandId, InstanceProjects } from "@acharapakha/factory-contracts";
import { digest as digestOf } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { endsWithTest } from "@acharapakha/factory-testkit/leftovers";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import { boot } from "./fixtures/readiness.ts";

const [first, second] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const docs = { repository: "octo/docs", linearTeam: "Docs" };
const since = "2026-01-02T03:04:05.000Z";
const digest = `sha256:${"a".repeat(64)}`;
const found = {
  repository: docs.repository,
  account: "octo-dev",
  baseBranch: "trunk",
  team: { key: "DOC", name: "Docs" },
  profile: "main",
  model: "model-1",
  effort: "high",
  workType: "ticket_with_review",
  allowedHosts: [],
  skippedPaths: ["tools/release/**"],
};

const SERVICE = `
  ${endsWithTest}
  import { readdirSync, renameSync } from "node:fs";
  import { dirname, join } from "node:path";
  import { startHttp } from "./src/bindings/http.ts";
  import { instanceProjects } from "./src/bindings/instance-projects.ts";
  import { projectReadiness } from "./src/bindings/readiness.ts";
  import { chatOf, principal } from "./tests/fixtures/client-sessions.ts";
  const person = principal("holder");
  const chat = chatOf(person);
  const program = { ...chat, origin: "connector" };
  const elsewhere = { ...chat, actor: { ...chat.actor, instanceId: "elsewhere" } };
  const callers = {
    owner: person, chat, program, elsewhere,
    "second-chat": { ...chat, principalScopeId: "second-chat" },
    stranger: principal("stranger"),
    "chat-of-stranger": chatOf(principal("stranger")),
    leaving: person, "leaving-chat": chat,
    unverified: { ...person, origin: "connector", verifiedOwnerChannel: false, channel: undefined },
  };
  delete callers.unverified.channel;
  const readiness = projectReadiness(process.env);
  // Such a login is withdrawn as soon as its first request has begun.
  const known = (who) => {
    const caller = callers[who];
    if (who.startsWith("leaving")) delete callers[who];
    return caller ? { ok: true, value: caller } : { ok: false, error: "unauthenticated" };
  };
  const server = await startHttp({
    host: "127.0.0.1", port: 0,
    clientAuth: (token) => ({ authenticate: async () => known(token.slice(6)) }),
    checks: { protectedValues: ["protected-value"], scanner: { scan: async (bytes) =>
      ({ ok: true, value: Buffer.from(bytes).includes("synthetic-secret") ? [{ kind: "rule" }] : [] }) } },
  }, instanceProjects({
    owner: async () => person.actor, readiness, folder: process.env.FACTORY_PROJECT_REQUESTS,
    ownsInstance: async (who) => ("actor" in who ? who.actor : who).actorId === person.actor.actorId,
    listProjects: async () => {
      // What the launcher writes while the database is asked.
      for (const folder of [dirname(process.env.FACTORY_READINESS_FILE), process.env.FACTORY_PROJECT_REQUESTS])
        for (const name of folder ? readdirSync(folder) : [])
          if (name.endsWith(".next")) renameSync(join(folder, name), join(folder, name.slice(0, -5)));
      return process.env.VISIBLE?.split(",") ?? readiness.served().filter((id) => id !== process.env.HIDDEN);
    },
  }));
  console.log("http://127.0.0.1:" + server.address().port);
`;
// The launcher is the parent process of the service. This one ends when it is killed, and the service lives on.
const LAUNCHER = `
  const { spawn } = require("node:child_process");
  const child = spawn(process.execPath, ["--input-type=module", "--eval", process.env.SERVICE], { stdio: ["ignore", "inherit", "inherit"] });
  process.send(child.pid);
`;

interface Queue {
  readonly open: boolean;
  readonly because?: string;
  readonly busy?: boolean;
}

async function setup(t: TestContext, extra: NodeJS.ProcessEnv = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "instance-projects-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "project-requests");
  mkdirSync(folder, { mode: 0o700 });
  const { env } = boot(t);
  const publish = (
    additions: Queue | undefined,
    {
      served = [first],
      ready = served,
      names = { [first]: "factory", [second]: "docs" },
      file = "",
    }: {
      served?: string[];
      ready?: string[];
      names?: Record<string, string>;
      /** An ending. A file that ends with .next takes its place during the next list. */
      file?: string;
    } = {},
  ) =>
    writeFileSync(
      env.FACTORY_READINESS_FILE + file,
      JSON.stringify({ bootId: env.FACTORY_BOOT_ID, served, ready, names, additions }),
      { mode: 0o600 },
    );
  publish({ open: true });
  const launcher = spawn(process.execPath, ["--eval", LAUNCHER], {
    cwd: new URL("../", import.meta.url),
    env: { ...env, FACTORY_PROJECT_REQUESTS: folder, SERVICE, ...extra },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
    timeout: PROGRAM_LIMIT_MS,
  });
  const ended = once(launcher, "exit");
  const [service]: unknown[] = await once(launcher, "message");
  assert.ok(typeof service === "number");
  t.after(async () => {
    launcher.kill();
    await ended;
    // The service is no child of this process. It lives on without its launcher, unless it never started.
    try {
      process.kill(service);
    } catch {}
  });
  assert.ok(launcher.stdout);
  const [line]: unknown[] = await Promise.race([once(launcher.stdout, "data"), ended]);
  const baseUrl = String(line).trim();
  assert.match(baseUrl, /^http:/, "the service did not start");
  const as = (who: string, projectId = first) => createClient({ baseUrl, token: `token-${who}`, projectId });
  const files = () => readdirSync(folder).filter((name) => name.endsWith(".request.json"));
  return {
    folder,
    publish,
    /** As while the launcher's file can't be read. */
    unpublish: () => rmSync(env.FACTORY_READINESS_FILE),
    as,
    files,
    ask: (who: string, fields: object = {}) => as(who).requestProject({ requestId: randomUUID(), ...docs, ...fields }),
    /** What the launcher writes beside the newest request of this name. */
    progress(name: string, state: object | string, ending = "") {
      for (const file of files()) {
        if (JSON.parse(readFileSync(join(folder, file), "utf8")).name !== name) continue;
        const text = typeof state === "string" ? state : JSON.stringify({ since, draftDigest: digest, ...state });
        writeFileSync(join(folder, file.replace(".request.", ".state.") + ending), text, { mode: 0o600 });
        return;
      }
      assert.fail(`no request for ${name}`);
    },
    async endLauncher() {
      launcher.kill("SIGKILL");
      await ended;
    },
  };
}

const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;
const row = (list: InstanceProjects, name: string) => list.projects.filter((project) => project.name === name);

// Why: whoever may ask can bring the factory to a repository. The answer must also be true after a crash.
test("the owner and their chat ask for a project, and nobody else can", async (t) => {
  const { ask, as, files, folder } = await setup(t);
  for (const who of ["program", "elsewhere", "stranger", "chat-of-stranger", "unverified"]) {
    await assert.rejects(ask(who), problem("access_denied"), who);
    await assert.rejects(as(who).listInstanceProjects(), problem("access_denied"), who);
  }
  await assert.rejects(ask("revoked"), problem("unauthenticated"));
  assert.deepEqual(files(), []);

  const requestId = randomUUID();
  const answer = await ask("owner", { requestId });
  assert.equal(files().length, 1, "stored before the answer");
  assert.deepEqual({ ...answer, since: "" }, { requestId, name: "docs", state: "checking", since: "" });
  // The same ID from another login is another request, and the file says who asked.
  await ask("chat", { requestId, name: "site" });
  const stored = files().map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")));
  assert.deepEqual(stored.map(({ name, principalScopeId }) => [name, principalScopeId]).sort(), [
    ["docs", "holder"],
    ["site", "chat-of-holder"],
  ]);
});

test("the same request gives the same answer, also while the queue is closed, and other content is a conflict", async (t) => {
  const { ask, files, publish, endLauncher } = await setup(t);
  const requestId = randomUUID();
  const answer = await ask("chat", { requestId });
  assert.deepEqual(await ask("chat", { requestId }), answer);
  assert.deepEqual(await ask("chat", { requestId, name: "docs" }), answer);
  publish({ open: false, because: "maintenance", busy: false });
  assert.deepEqual(await ask("chat", { requestId }), answer);
  for (const change of [{ repository: "octo/site" }, { linearTeam: "Site" }, { name: "site" }])
    await assert.rejects(ask("chat", { requestId, ...change }), problem("IDEMPOTENCY_CONFLICT"));
  await endLauncher();
  assert.deepEqual(await ask("chat", { requestId }), answer);
  assert.equal(files().length, 1);
});

// Why: a request can stand in line behind others. Whoever withdraws a login meanwhile must not find a project added.
// Why: without the launcher's word a finished project can be running. "down" would send its owner after a fault.
test("a finished request isn't called down while the launcher's word is missing", async (t) => {
  const { ask, publish, unpublish, progress, endLauncher } = await setup(t);
  const requestId = randomUUID();
  await ask("chat", { requestId });
  progress("docs", { state: "ready", projectId: second });
  publish({ open: true }, { served: [first, second] });
  assert.equal((await ask("chat", { requestId })).state, "ready");
  unpublish();
  await assert.rejects(ask("chat", { requestId }), problem("POLICY_STORE_UNAVAILABLE"));
  // How far an unfinished one has come is in its own file.
  progress("docs", { state: "setting_up", projectId: second });
  assert.equal((await ask("chat", { requestId })).state, "setting_up");
  // What the launcher started can outlive it.
  progress("docs", { state: "ready", projectId: second });
  await endLauncher();
  await assert.rejects(ask("chat", { requestId }), problem("POLICY_STORE_UNAVAILABLE"));
  publish({ open: true });
  assert.equal((await ask("chat", { requestId })).state, "down");
});

test("a login withdrawn after its request began asks for nothing and learns nothing", async (t) => {
  const { ask, files } = await setup(t);
  await assert.rejects(ask("leaving"), problem("unauthenticated"));
  assert.deepEqual(files(), []);
  // A repeat would tell it how far the project has come.
  const requestId = randomUUID();
  await ask("chat", { requestId });
  await assert.rejects(ask("leaving-chat", { requestId }), problem("unauthenticated"));
});

test("a secret or an unusable name stores nothing", async (t) => {
  const { ask, files } = await setup(t);
  for (const linearTeam of ["synthetic-secret", "protected-value", "token-chat"])
    await assert.rejects(ask("chat", { linearTeam }), problem("quarantined"), linearTeam);
  await assert.rejects(ask("chat", { repository: "octo/123" }), problem("invalid_request"));
  assert.equal((await ask("chat", { repository: "octo/123", name: "numbers" })).name, "numbers");
  assert.equal(files().length, 1);
});

// Why: a request that nobody takes up must not look accepted.
test("a closed queue says why and takes nothing", async (t) => {
  const { ask, as, files, folder, publish, endLauncher } = await setup(t);
  const closed = async (because: string) => {
    const { acceptsProjects, closedBecause } = await as("chat").listInstanceProjects();
    assert.deepEqual([acceptsProjects, closedBecause], [false, because]);
    await assert.rejects(ask("owner"), problem("POLICY_STORE_UNAVAILABLE"), because);
  };
  for (const because of ["maintenance", "restart_needed"]) {
    publish({ open: false, because, busy: true });
    await closed(because);
  }
  // A launcher that knows no additions takes none.
  publish(undefined);
  await closed("restart_needed");
  publish({ open: true });
  // An update or backup holds the queue before the launcher has said so. An unreadable hold counts too.
  const hold = join(folder, "hold.json");
  for (const text of [JSON.stringify({ kind: "update", since }), JSON.stringify({ kind: "backup", since }), "{"]) {
    writeFileSync(hold, text, { mode: 0o600 });
    await closed("maintenance");
  }
  rmSync(hold);
  assert.equal((await as("chat").listInstanceProjects()).acceptsProjects, true);
  await endLauncher();
  await closed("launcher_gone");
  assert.deepEqual(files(), []);
});

test("without a folder for requests the list still works and says that nobody takes them", async (t) => {
  const { as, ask } = await setup(t, { FACTORY_PROJECT_REQUESTS: undefined });
  assert.deepEqual(await as("owner").listInstanceProjects(), {
    acceptsProjects: false,
    closedBecause: "launcher_gone",
    projects: [{ name: "factory", projectId: first, state: "ready" }],
  });
  await assert.rejects(ask("owner"), problem("POLICY_STORE_UNAVAILABLE"));
});

test("at most ten requests are unfinished, also when they come at once", async (t) => {
  const { ask, files, progress } = await setup(t);
  const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => ask("chat", { name: `docs-${i}` })));
  const taken = all.flatMap((result) => (result.status === "fulfilled" ? [result.value.name] : []));
  assert.equal(taken.length, 10);
  for (const result of all)
    if (result.status === "rejected") assert.ok(problem("POLICY_STORE_UNAVAILABLE")(result.reason));
  assert.equal(files().length, 10);
  const [one, two] = taken;
  assert.ok(one && two);
  progress(one, { projectId: second, state: "setting_up" });
  await assert.rejects(ask("owner"), problem("POLICY_STORE_UNAVAILABLE"));
  progress(two, { projectId: second, state: "refused", problem: { step: "checking", code: "team_not_found" } });
  await ask("owner");
});

// Why: a chat could take another one's request for its own, or repeat to its reader what it was never told.
test("the list shows each caller their own requests and only the projects they can open", async (t) => {
  const { ask, as, publish, progress } = await setup(t);
  const mine = await ask("chat");
  await ask("owner", { name: "site" });
  progress("docs", { projectId: second, state: "checking", found });
  const listed = await as("chat").listInstanceProjects();
  assert.deepEqual(listed, {
    acceptsProjects: true,
    projects: [
      { name: "factory", projectId: first, state: "ready" },
      { name: "docs", requestId: mine.requestId, projectId: second, state: "checking", since, ...docs },
    ],
  });
  const other = await as("second-chat").listInstanceProjects();
  assert.deepEqual(other.projects, listed.projects.slice(0, 1));
  // The chats act for the owner, who sees what they asked for. The ID still belongs to the one who sent it.
  const owners = await as("owner").listInstanceProjects();
  assert.deepEqual(row(owners, "docs"), [
    { name: "docs", projectId: second, state: "checking", since, found, ...docs },
  ]);
  assert.ok(row(owners, "site")[0]?.requestId);

  // Once it is served, it is one entry. Others see the project and nothing of the request.
  const served = [first, second];
  progress("docs", { projectId: second, state: "starting", found });
  publish({ open: true }, { served, ready: [first] });
  assert.deepEqual(row(await as("chat").listInstanceProjects(), "docs"), [
    { name: "docs", requestId: mine.requestId, projectId: second, state: "starting", since, ...docs },
  ]);
  assert.deepEqual(row(await as("second-chat").listInstanceProjects(), "docs"), [
    { name: "docs", projectId: second, state: "starting" },
  ]);
  progress("docs", { projectId: second, state: "ready", found });
  assert.equal(row(await as("chat").listInstanceProjects(), "docs")[0]?.state, "down");
  publish({ open: true }, { served });
  assert.equal((await ask("chat", { requestId: mine.requestId })).state, "ready");
  assert.equal(row(await as("chat").listInstanceProjects(), "docs")[0]?.state, "ready");
});

// Why: a chat took a project that had just become ready for one that doesn't run, and gave up.
test("a project that becomes ready while the list is read is not down", async (t) => {
  const { ask, as, publish, progress } = await setup(t);
  await ask("chat");
  const served = [first, second];
  progress("docs", { projectId: second, state: "starting", found });
  publish({ open: true }, { served, ready: [first] });
  publish({ open: true }, { served, file: ".next" });
  progress("docs", { projectId: second, state: "ready", found }, ".next");
  const state = async () => row(await as("chat").listInstanceProjects(), "docs")[0]?.state;
  assert.equal(await state(), "starting");
  assert.equal(await state(), "ready");
});

test("a project the caller can't open isn't named", async (t) => {
  const { ask, as, publish, progress } = await setup(t, { HIDDEN: second });
  publish({ open: true }, { served: [first, second] });
  assert.deepEqual(row(await as("owner").listInstanceProjects(), "docs"), []);
  // Also when they asked for it themselves.
  await ask("owner");
  progress("docs", { projectId: second, state: "ready", found });
  assert.deepEqual(row(await as("owner").listInstanceProjects(), "docs"), []);
});

test("a refusal names the project in the way only to a login that can open it", async (t) => {
  // The second project isn't served, as after it was archived. The login's own list decides, not the launcher's.
  for (const [visible, subject] of [
    [[first, second], "docs"],
    [[first], undefined],
  ] as const) {
    const { ask, as, progress } = await setup(t, { VISIBLE: visible.join() });
    await ask("chat", { name: "site" });
    const refuse = async (problem: object) => {
      progress("site", { projectId: randomUUID(), state: "refused", problem: { step: "checking", ...problem } });
      return row(await as("chat").listInstanceProjects(), "site")[0]?.problem;
    };
    for (const code of ["repository_in_use", "team_in_use"]) {
      const answer = await refuse({ code, subject: "docs", subjectId: second });
      assert.deepEqual(answer, { step: "checking", code, ...(subject && { subject }) });
      // Whose name it is isn't known, so nobody gets it.
      assert.deepEqual(await refuse({ code, subject: "docs" }), { step: "checking", code });
    }
    const taken = { step: "checking", code: "name_in_use", subject: "site" };
    assert.deepEqual(await refuse({ ...taken, subject: "docs", subjectId: second }), taken);
    assert.equal(await refuse({ code: "team_in_use", subject: "docs", subjectId: "no ID" }), undefined);
  }
});

// Why: clients pass over what they don't know, so nothing would stop a private field on its way to them.
test("a launcher's record with a field, a step or a reason of its own is not shown", async (t) => {
  const { ask, as, progress } = await setup(t);
  await ask("chat");
  const shown = async (state: object) => {
    progress("docs", { projectId: second, ...state });
    const list = await as("owner").listInstanceProjects();
    assert.ok(!JSON.stringify(list).includes("private"));
    return row(list, "docs")[0];
  };
  const refused = (problem: object) => shown({ state: "refused", problem: { step: "checking", ...problem } });
  const match = { key: "DOC", name: "Docs" };
  const matches = [match, { ...match, key: "DOC2" }];
  assert.deepEqual((await shown({ state: "checking", found }))?.found, found);
  assert.deepEqual((await refused({ code: "team_ambiguous", matches }))?.problem?.matches, matches);
  const noted = { note: "private" };
  for (const state of [
    { state: "checking", found: { ...found, ...noted } },
    { state: "checking", found: { ...found, team: { ...match, ...noted } } },
  ])
    assert.equal((await shown(state))?.found, undefined);
  for (const problem of [
    { code: "team_ambiguous", matches: matches.map((each) => ({ ...each, ...noted })) },
    { code: "team_not_found", ...noted },
    { code: "private" },
    { code: "setup_failed", step: "private" },
  ])
    assert.equal((await refused(problem))?.state, "checking");

  // Each reason and each step that the contract names is still passed on.
  const contract = new URL("../../../packages/contracts/documents/openapi.instance.v1.json", import.meta.url);
  const { ProjectRequestProblemCode_v1: codes, InstanceProjects_v1: list } = JSON.parse(readFileSync(contract, "utf8"))
    .components.schemas;
  const { step: steps } = list.properties.projects.items.properties.problem.properties;
  for (const code of codes["x-extensible-enum"]) {
    if (code === "database_unavailable") continue;
    const more = code === "team_ambiguous" ? { matches } : code === "name_in_use" ? { subject: "docs" } : {};
    assert.equal((await refused({ code, ...more }))?.problem?.code, code);
  }
  for (const step of steps["x-extensible-enum"])
    assert.equal((await refused({ code: "setup_failed", step }))?.problem?.step, step);
});

// Why: clients refuse a whole list for one bad row, so one odd file would hide every project.
test("the list stays readable when files and launcher disagree", async (t) => {
  const { ask, as, publish, progress, folder } = await setup(t);
  await ask("chat");
  await ask("chat", { name: "site" });
  for (const name of ["docs", "site"]) progress(name, { projectId: second, state: "setting_up" });
  const withId = async () => {
    const { projects } = await as("chat").listInstanceProjects();
    return projects.filter(({ projectId }) => projectId === second).length;
  };
  assert.equal(await withId(), 1, "two requests name one project");
  publish({ open: true }, { served: [first, second], ready: [first] });
  assert.equal(await withId(), 1, "and it is served");

  // Served already, while its request still says that it is checked. This chat didn't ask for it.
  for (const name of ["docs", "site"]) progress(name, { projectId: second, state: "checking" });
  const other = await as("second-chat").listInstanceProjects();
  assert.deepEqual(row(other, "docs"), [{ name: "docs", projectId: second, state: "starting" }]);

  chmodSync(folder, 0o755);
  await assert.rejects(as("chat").listInstanceProjects(), problem("POLICY_STORE_UNAVAILABLE"));
});

test("a refusal gives its reason, and a file that can't be read gives nothing away", async (t) => {
  const { ask, as, folder, files, progress, publish } = await setup(t);
  await ask("chat");
  const refusal = { step: "checking", code: "team_in_use", subject: "factory" };
  progress("docs", { projectId: second, state: "refused", problem: { ...refusal, subjectId: first } });
  const [refused] = row(await as("chat").listInstanceProjects(), "docs");
  assert.deepEqual([refused?.state, refused?.problem, refused?.projectId], ["refused", refusal, undefined]);
  // Shortly before the launcher says that it starts, the project is served: the earlier wait is over.
  const waits = { step: "access", code: "database_unavailable" };
  progress("docs", { projectId: second, state: "setting_up", problem: waits });
  assert.deepEqual(row(await as("chat").listInstanceProjects(), "docs")[0]?.problem, waits);
  publish({ open: true }, { served: [first, second], ready: [first] });
  const [starting] = row(await as("chat").listInstanceProjects(), "docs");
  assert.deepEqual([starting?.state, starting?.problem, starting?.linearTeam], ["starting", undefined, "Docs"]);
  publish({ open: true });
  progress("docs", `{"path":"${folder}"`);
  const text = JSON.stringify(await as("chat").listInstanceProjects());
  assert.ok(!text.includes(folder) && !text.includes("chat-of-holder") && !text.includes("holder"));
  assert.equal(row(JSON.parse(text), "docs")[0]?.state, "checking");
  const [file] = files();
  assert.ok(file);
  chmodSync(join(folder, file), 0o644);
  assert.deepEqual(row(await as("chat").listInstanceProjects(), "docs"), []);
});

/** A change as the API keeps it. Only a database can take one in over HTTP, so that is proved with PostgreSQL. */
function changes(folder: string) {
  let number = 0;
  return (state?: object, { by = "holder", project = second } = {}) => {
    const requestId = randomUUID();
    const identity = { instanceId: "instance-1", principalScopeId: by, requestId };
    const path = join(folder, digestOf(identity).slice(7));
    const asked = new Date(Date.parse(since) + number++).toISOString();
    const request = { ...identity, name: "docs", change: { projectId: project, effort: "low" }, since: asked };
    writeFileSync(`${path}.request.json`, JSON.stringify(request), { mode: 0o600 });
    if (state) {
      const text = JSON.stringify({ projectId: project, since, draftDigest: digest, ...state });
      writeFileSync(`${path}.state.json`, text, { mode: 0o600 });
    }
    return { requestId, done: () => rmSync(`${path}.request.json`) };
  };
}

// Why: the receipt says only that the change was taken in, so the list is the one place that tells how it ended.
test("the list follows a change, also while its setup closes the project", async (t) => {
  const { as, ask, progress, publish, folder } = await setup(t, { VISIBLE: first });
  const change = changes(folder);
  await ask("chat");
  progress("docs", { projectId: second, state: "ready", found });
  publish({ open: true }, { served: [first, second], ready: [first] });
  const listed = async (who = "owner") => row(await as(who).listInstanceProjects(), "docs");
  const base = { name: "docs", projectId: second };
  assert.deepEqual(await listed(), []);
  for (const [state, shown] of [
    [undefined, { state: "checking" }],
    [{ state: "setting_up" }, { state: "setting_up", since }],
    // Why it goes back is told once it is over.
    [
      { state: "setting_up", restoring: true, problem: { step: "repository_copy", code: "setup_failed" } },
      { state: "setting_up", since },
    ],
    [{ state: "starting" }, { state: "starting", since }],
  ] as const) {
    const { requestId, done } = change(state);
    assert.deepEqual(await listed(), [{ ...base, requestId, changeOf: second, ...shown }]);
    assert.deepEqual(await listed("chat"), []);
    done();
  }
});

// Why: one row that breaks the contract hides every project. And what the owner does isn't the chat's own request.
test("a chat doesn't take the owner's change of the project it added for its own addition", async (t) => {
  const { as, ask, progress, publish, folder } = await setup(t);
  const { requestId } = await ask("chat");
  const taken = { step: "checking", code: "name_in_use", subject: "docs" };
  progress("docs", { projectId: second, state: "down", problem: taken });
  publish({ open: true }, { served: [first, second], ready: [first] });
  const listed = async () => row(await as("chat").listInstanceProjects(), "docs");
  assert.deepEqual((await listed())[0]?.problem, taken);
  const { done } = changes(folder)({ state: "setting_up" });
  assert.deepEqual(await listed(), [{ name: "docs", projectId: second, changeOf: second, state: "setting_up" }]);
  done();
  assert.equal((await listed())[0]?.requestId, requestId);
});

test("a finished change leaves its ID on the project, and a refused one is a row of its own", async (t) => {
  const { as, publish, folder } = await setup(t);
  const change = changes(folder);
  publish({ open: true }, { served: [first, second] });
  const listed = async (who = "owner") => row(await as(who).listInstanceProjects(), "docs");
  change({ state: "ready" });
  const { requestId } = change({ state: "ready" });
  const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
  const refused = change({ state: "refused", problem });
  assert.deepEqual(await listed(), [
    { name: "docs", projectId: second, requestId, state: "ready", since },
    { name: "docs", requestId: refused.requestId, changeOf: second, state: "refused", since, problem },
  ]);
  publish({ open: true }, { served: [first, second], ready: [first] });
  assert.equal((await listed())[0]?.state, "down");
  // A chat asks for no change. It sees the project and nothing of what the owner asked for.
  assert.deepEqual(await listed("chat"), [{ name: "docs", projectId: second, state: "down" }]);
});

// Why: a refusal that differs would tell a chat which projects exist.
test("a chat that asks for a change learns nothing about the project it names", async (t) => {
  const { as, publish, files } = await setup(t, { VISIBLE: first });
  publish({ open: true }, { served: [first, second] });
  const refusal = async (projectId: string) => {
    const command = {
      commandId: randomUUID() as string as CommandId,
      schemaId: "urn:factory:projects:ChangeProjectCommand:1",
      expectedRevision: "1",
      payload: { effort: "low" },
    } as const;
    const error: unknown = await as("chat", projectId)
      .changeProject(command)
      .catch((reason) => reason);
    assert.ok(error instanceof ApiError);
    return {
      ...error.problem,
      traceId: undefined,
      instance: undefined,
      requestId: undefined,
      correlationId: undefined,
    };
  };
  const open = await refusal(first);
  assert.equal(open.code, "access_denied");
  // One that this chat can't open, and one that doesn't exist.
  assert.deepEqual(await refusal(second), open);
  assert.deepEqual(await refusal(randomUUID()), open);
  assert.deepEqual(files(), []);
});

// Why: a ticket's key tells what somebody works on. Whoever lost the project must not learn it from an old request.
test("a login that can't open the project learns no ticket", async (t) => {
  const { as, folder } = await setup(t, { VISIBLE: first });
  const change = changes(folder);
  const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
  const { requestId } = change({ state: "refused", problem });
  change({ state: "refused", problem }, { by: "somebody" });
  const refused = { name: "docs", requestId, state: "refused", since } as const;
  assert.deepEqual(row(await as("owner").listInstanceProjects(), "docs"), [
    // The project's ID is the one that this login sent itself.
    { ...refused, changeOf: second, problem: { step: "checking", code: "ticket_open" } },
  ]);
});
