import { afterEach, describe, expect, it, jest, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { chmodSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type ClientPrincipal,
  type InstanceProjects,
  validateCommandId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { digest as digestOf } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import * as projectsHost from "@acharapakha/factory-features/projects/activities/host";
import * as projectsApi from "@acharapakha/factory-features/projects/api";
import { machineDefaults, newProjectFile, setupHeader } from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { instanceProjects } from "../src/bindings/instance-projects.ts";
import { backgroundModelDiscovery, readProjectModelChoices } from "../src/bindings/project-models.ts";
import { projectReadiness } from "../src/bindings/readiness.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";

// Asking for a project and listing projects, over HTTP. The database is a stand-in, the files are real.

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
  approvedHosts: ["registry.npmjs.org"],
  skippedPaths: ["tools/release/**"],
};

interface Queue {
  readonly open: boolean;
  readonly because?: string;
  readonly busy?: boolean;
}

async function setup(
  extra: NodeJS.ProcessEnv = {},
  modelChoices?: NonNullable<Parameters<typeof instanceProjects>[0]["modelChoices"]>,
) {
  const root = privateRoot();
  const folder = join(root, "project-requests");
  mkdirSync(folder, { mode: 0o700 });
  const env = { FACTORY_READINESS_FILE: join(root, "ready"), FACTORY_BOOT_ID: randomUUID() };
  const publish = (
    additions: Queue | undefined,
    {
      served = [first],
      ready = served,
      names = { [first]: "factory", [second]: "docs" },
      down,
      file = "",
    }: {
      served?: string[];
      ready?: string[];
      names?: Record<string, string>;
      down?: Record<string, { notice: string; output?: string }>;
      /** An ending. A file that ends with .next takes its place during the next list. */
      file?: string;
    } = {},
  ) =>
    writeFileSync(
      env.FACTORY_READINESS_FILE + file,
      JSON.stringify({ bootId: env.FACTORY_BOOT_ID, served, ready, names, down, additions }),
      { mode: 0o600 },
    );
  publish({ open: true });
  const person = principal("holder");
  if (!person.verifiedOwnerChannel) throw new Error();
  const chat = chatOf(person);
  const program: ClientPrincipal = { ...chat, origin: "connector" };
  const { channel, ...unverified } = person;
  const elsewhere = { ...chat, actor: { ...chat.actor, instanceId: "elsewhere" } };
  const callers: Record<string, ClientPrincipal> = {
    owner: person,
    "second-owner": person,
    chat,
    agent: { ...chat, origin: "run" },
    program,
    elsewhere,
    "second-chat": { ...chat, principalScopeId: "second-chat" },
    stranger: principal("stranger"),
    "chat-of-stranger": chatOf(principal("stranger")),
    leaving: person,
    "leaving-chat": chat,
    unverified: { ...unverified, origin: "connector", verifiedOwnerChannel: false },
  };
  let gone = false;
  let scans = 0;
  const settings = { FACTORY_PROJECT_REQUESTS: folder, ...extra };
  const readiness = projectReadiness(env);
  // Such a login is withdrawn as soon as its first request has begun.
  const known = (who: string) => {
    const caller = callers[who];
    if (who.startsWith("leaving")) delete callers[who];
    return caller ? ({ ok: true, value: caller } as const) : ({ ok: false, error: "unauthenticated" } as const);
  };
  serveSdk(
    {
      clientAuth: (token) => ({ authenticate: async () => known(token.slice(6)) }),
      checks: {
        protectedValues: ["protected-value"],
        scanner: {
          scan: async (bytes) => {
            scans++;
            if (extra.SLOW_SCAN) await new Promise((resolve) => setTimeout(resolve, 40));
            return {
              ok: true,
              value: Buffer.from(bytes).includes("synthetic-secret")
                ? [{ kind: "rule", rule: "synthetic", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }]
                : [],
            };
          },
        },
      },
    },
    instanceProjects({
      ...(modelChoices && { modelChoices }),
      owner: async () => person.actor,
      data: root,
      tree: async (_program, args) => {
        if (args.includes("refs/heads/trunk^{commit}")) return { stdout: "a".repeat(40) };
        if (!args.includes("refs/heads/trunk")) throw new Error("Wrong branch");
        return { stdout: `100644 blob ${"a".repeat(40)}\t.devcontainer.json\0` };
      },
      readiness: { ...readiness, launcherGone: () => gone },
      folder: settings.FACTORY_PROJECT_REQUESTS,
      legacyAllowedHosts: extra.FACTORY_ALLOWED_HOSTS,
      ownsInstance: async (who) => ("actor" in who ? who.actor : who).actorId === person.actor.actorId,
      listProjects: async () => {
        // What the launcher writes while the database is asked.
        for (const folder of [dirname(env.FACTORY_READINESS_FILE), settings.FACTORY_PROJECT_REQUESTS])
          for (const name of folder ? readdirSync(folder) : [])
            if (name.endsWith(".next")) renameSync(join(folder, name), join(folder, name.slice(0, -5)));
        return (
          extra.VISIBLE?.split(",").filter(validateProjectId) ??
          readiness.served?.().filter((id) => id !== extra.HIDDEN) ??
          []
        );
      },
    }),
  );
  const as = (who: string, projectId = first) => createClient({ baseUrl, token: `token-${who}`, projectId });
  const files = () => readdirSync(folder).filter((name) => name.endsWith(".request.json"));
  return {
    folder,
    publish,
    scans: () => scans,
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
      expect.unreachable(`no request for ${name}`);
    },
    async endLauncher() {
      gone = true;
    },
  };
}

const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;
const row = (list: InstanceProjects, name: string) => list.projects.filter((project) => project.name === name);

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

describe("instance projects", () => {
  const base = `projectId: ${first}
configuration:
  configId: config
  repos: [{ repoId: main, codeHostInstanceId: host, externalRepoId: remote, baseRef: trunk }]
  connectors: []
  profileImports: []
`;

  it("proposes a devcontainer while the added project is still linked to its draft", async () => {
    const { as, folder, publish } = await setup();
    publish({ open: true }, { names: { [first]: "docs" } });
    const projects = join(dirname(folder), "projects");
    mkdirSync(projects, { mode: 0o700 });
    const draft = join(folder, `${"a".repeat(64)}.draft.yaml`);
    writeFileSync(draft, base, { mode: 0o600 });
    linkSync(draft, join(projects, "docs.yaml"));
    expect((await as("owner").listInstanceProjects()).projects[0]?.proposedDevcontainer).toBe(".devcontainer.json");
  });

  it("withholds a named project's environment with an unrelated link, even alongside its draft", async () => {
    const { as, folder, publish } = await setup();
    publish({ open: true }, { names: { [first]: "docs" } });
    const projects = join(dirname(folder), "projects");
    mkdirSync(projects, { mode: 0o700 });
    const file = join(projects, "docs.yaml");
    writeFileSync(file, base, { mode: 0o600 });
    linkSync(file, join(folder, "other"));
    writeFileSync(join(folder, `${"a".repeat(64)}.draft.yaml`), base, { mode: 0o600 });
    const list = async () => (await as("owner").listInstanceProjects()).projects[0];
    expect(await list()).not.toHaveProperty("environment");
    linkSync(file, join(folder, `${"b".repeat(64)}.draft.yaml`));
    expect(await list()).not.toHaveProperty("environment");
  });

  it("shows a readable legacy environment only while project.yaml is the sole project file", async () => {
    const { as, folder } = await setup();
    const file = join(dirname(folder), "project.yaml");
    writeFileSync(file, `${base}environment: { commands: { build: make } }`);
    chmodSync(file, 0o644);
    const list = async () => (await as("owner").listInstanceProjects()).projects[0];
    expect((await list())?.environment).toBe('{"run":"container","commands":{"build":"make"}}');
    const projects = join(dirname(folder), "projects");
    mkdirSync(projects, { mode: 0o700 });
    writeFileSync(join(projects, "docs.yaml"), base.replace(first, second), { mode: 0o600 });
    expect(await list()).not.toHaveProperty("environment");
  });

  // Why: Listing a repository may suggest a file, but must never override a choice or disclose private setup text.
  it("proposes only for an unset environment and shows the owner the checked file value", async () => {
    const { as, folder } = await setup();
    const file = join(dirname(folder), "project.yaml");
    const list = async (who = "owner") => (await as(who).listInstanceProjects()).projects[0];
    writeFileSync(file, base, { mode: 0o600 });
    expect(await list()).toMatchObject({ environment: "null", proposedDevcontainer: ".devcontainer.json" });
    expect(readFileSync(file, "utf8")).toBe(base);
    writeFileSync(file, `${base}environment: { commands: { build: make } }`);
    const current = await list();
    expect(current).not.toHaveProperty("proposedDevcontainer");
    expect(current?.environment).toBe('{"run":"container","commands":{"build":"make"}}');
    expect(await list("chat")).not.toHaveProperty("environment");
  });

  it("only shows a scanned build result for the environment in the saved project file", async () => {
    const { as, folder } = await setup();
    const file = join(dirname(folder), "project.yaml");
    const host = join(dirname(folder), first, "host");
    mkdirSync(host, { recursive: true, mode: 0o700 });
    writeFileSync(file, `${base}environment: { dockerfile: Dockerfile }`, { mode: 0o600 });
    const read = async (who = "owner") => (await as(who).listInstanceProjects()).projects[0];
    expect(await read()).toMatchObject({ environmentBuild: { state: "not_built" } });

    const record = join(host, "environment-build.json");
    const save = (output: string, baseRevision = "a".repeat(40)) =>
      writeFileSync(
        record,
        JSON.stringify({
          revision: digestOf([{ run: "container", dockerfile: "Dockerfile" }, "main", "trunk"]),
          baseRevision,
          status: { state: "failed", since, untrustedOutput: output },
        }),
        { mode: 0o600 },
      );
    save("Failed step — Step 2/5 : RUN false");
    expect(await read()).toMatchObject({
      environmentBuild: { state: "failed", since, untrustedOutput: "Failed step — Step 2/5 : RUN false" },
    });
    expect(await read("chat")).not.toHaveProperty("environmentBuild");

    save("synthetic-secret");
    expect(await read()).toMatchObject({ environmentBuild: { state: "failed", since } });
    expect((await read())?.environmentBuild).not.toHaveProperty("untrustedOutput");

    save("Failure from an older target", "b".repeat(40));
    expect(await read()).toMatchObject({ environmentBuild: { state: "not_built" } });

    save("Failed step — Step 2/5 : RUN false");
    writeFileSync(file, `${base}environment: { dockerfile: Dockerfile.fixed }`);
    expect(await read()).toMatchObject({ environmentBuild: { state: "not_built" } });
  });

  // Why: only a matching, scanned proposal may reach the owner for approval.
  it("shows a proposed setup only while the project asks for those tools", async () => {
    const { as, folder } = await setup();
    const host = join(dirname(folder), first, "host");
    mkdirSync(host, { recursive: true, mode: 0o700 });
    const file = join(dirname(folder), "project.yaml");
    const tools = "Maven";
    const proposal = join(host, "setup.dockerfile");
    const proposedInstructions = `${setupHeader({ run: "container", tools })}RUN mvn -v`;
    writeFileSync(file, `${base}environment: { tools: Maven }`, { mode: 0o600 });
    writeFileSync(proposal, proposedInstructions, { mode: 0o600 });
    const list = async () => (await as("owner").listInstanceProjects()).projects[0]?.environment;
    expect(JSON.parse((await list()) ?? "null")).toEqual({ run: "container", tools, proposedInstructions });
    writeFileSync(file, `${base}environment: { tools: Java }`);
    expect(await list()).not.toContain("mvn");
    writeFileSync(file, `${base}environment: { tools: Maven }`);
    writeFileSync(proposal, `${proposedInstructions} synthetic-secret`);
    expect(await list()).not.toContain("synthetic-secret");
  });

  it("explains a failed scan without disclosing the environment in the list or log", async () => {
    const { as, folder } = await setup();
    const file = join(dirname(folder), "project.yaml");
    writeFileSync(file, `${base}environment: { instructions: synthetic-secret }`, { mode: 0o600 });
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const list = await as("owner").listInstanceProjects();
      expect(list.projects[0]).not.toHaveProperty("environment");
      expect(JSON.stringify([list, log.mock.calls])).not.toContain("synthetic-secret");
      expect(log.mock.calls).toEqual([
        [`Withheld the environment of project ${first} because it did not pass the scan.`],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it("lists four projects while discovery runs and scans each changed text once", async () => {
    const ids = [first, second, randomUUID(), randomUUID()];
    const names = Object.fromEntries(ids.map((id, index) => [id, `docs-${index}`]));
    let lookups = 0;
    const complete = Promise.withResolvers<void>();
    const stop = new AbortController();
    const discover = backgroundModelDiscovery({}, stop.signal, {
      find: async ({ unavailable }) => {
        lookups++;
        await complete.promise;
        unavailable?.("codex", "not_signed_in");
        return [];
      },
    });
    const readChoices = readProjectModelChoices({}, discover);
    const { as, folder, publish, scans } = await setup({ SLOW_SCAN: "1" }, readChoices);
    jest.useRealTimers();
    publish({ open: true }, { served: ids, names });
    const projects = join(dirname(folder), "projects");
    mkdirSync(projects, { mode: 0o700 });
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
    const files = new Map(
      ids.map((projectId) => [
        projectId,
        newProjectFile(
          {
            projectId,
            codeHost: {
              connector: "connector-github",
              connectorInstanceId: "github:gh:github.com:octo",
              externalRepoId: "octo:docs",
              baseRef: "trunk",
            },
            tracker: {
              connector: "connector-linear",
              connectorInstanceId: "linear:agent:org:example",
              allowedTeamIds: ["docs"],
            },
          },
          defaults,
        ),
      ]),
    );
    const save = (id: string, index: number, version: string) =>
      writeFileSync(
        join(projects, `${names[id]}.yaml`),
        `${files.get(id)}environment: { instructions: "setup ${index} ${version}" }`,
        { mode: 0o600 },
      );
    for (const [index, id] of ids.entries()) save(id, index, "original");
    const list = () => as("owner").listInstanceProjects();
    const timed = async (label: string) => {
      const start = performance.now();
      const value = await list();
      const ms = performance.now() - start;
      if (process.env.MEASURE_PROJECT_LIST) console.info(`${label}: ${ms.toFixed(1)} ms`);
      return { value, ms };
    };
    const cold = await timed("four projects during discovery");
    const repeated = await timed("four projects unchanged");
    expect(cold.value.projects).toHaveLength(4);
    expect(cold.value.projects[0]?.modelChoices).toBeUndefined();
    expect(repeated.value.projects[0]?.modelChoices).toBeUndefined();
    expect(cold.ms).toBeLessThan(500);
    expect(repeated.ms).toBeLessThan(500);
    expect(scans()).toBe(4);
    complete.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const ready = await timed("four projects after discovery");
    stop.abort();
    expect(ready.value.projects[0]?.modelChoices).toMatchObject({
      checkedAt: expect.any(String),
      providerProblems: [{ provider: "codex", reason: "Sign in to the provider with a subscription." }],
    });
    expect(lookups).toBe(1);
    const before = scans();
    const warm = await timed("four projects unchanged after discovery");
    expect(warm.ms).toBeLessThan(500);
    expect(scans()).toBe(before);
    save(first, 0, "changed");
    expect((await list()).projects[0]?.environment).toContain("changed");
    expect(scans()).toBe(before + 1);
  });

  it("checks a new caller's bearer even when the rule scan is cached", async () => {
    const { as, publish, scans } = await setup();
    publish({ open: true }, { ready: [], down: { [first]: { notice: "Stopped", output: "token-second-owner" } } });
    const list = async (who: string) => (await as(who).listInstanceProjects()).projects[0]?.downReason;
    expect(await list("owner")).toContain("token-second-owner");
    expect(scans()).toBe(1);

    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await list("second-owner")).toContain("withheld");
      expect(await list("second-owner")).not.toContain("token-second-owner");
      expect(scans()).toBe(2); // One additional rule scan for the fallback notice.
    } finally {
      log.mockRestore();
    }
  });

  it("includes scanned model choices for the verified owner only", async () => {
    const choices = {
      models: [{ id: "claude-opus-4", name: "Claude Opus 4", provider: "claude", efforts: ["medium"] }],
      providerProblems: [],
    };
    let checkedAt = since;
    const { as, folder, scans } = await setup({}, async () => ({ ...choices, checkedAt }));
    writeFileSync(join(dirname(folder), "project.yaml"), base, { mode: 0o600 });
    const readChoices = async () => (await as("owner").listInstanceProjects()).projects[0]?.modelChoices;
    expect(await readChoices()).toEqual({ ...choices, checkedAt });
    expect(scans()).toBe(1);
    checkedAt = "2026-01-03T03:04:05.000Z";
    expect(await readChoices()).toEqual({ ...choices, checkedAt });
    expect(scans()).toBe(1);
    expect((await as("chat").listInstanceProjects()).projects[0]).not.toHaveProperty("modelChoices");
    await expect(as("leaving").listInstanceProjects()).rejects.toMatchObject({
      problem: { code: "unauthenticated" },
    });
  });

  afterEach(() => closeFixtures());
  // Why: the reason quotes a program's output, which can hold anything.
  it("says why a project is down to the owner only, and withholds only the output that looks like a secret", async () => {
    const { as, publish } = await setup();
    const list = async (who = "owner") => (await as(who).listInstanceProjects()).projects[0];
    const notice = "The factory stopped trying: worker ended with exit code 1";
    const down = { [first]: { notice, output: "no server" } };
    publish({ open: true }, { ready: [], down });
    expect(await list()).toMatchObject({ state: "down", downReason: `${notice}: no server` });
    expect(await list("chat")).not.toHaveProperty("downReason");
    publish({ open: true }, { down });
    expect(await list()).not.toHaveProperty("downReason");
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      publish({ open: true }, { ready: [], down: { [first]: { notice, output: "synthetic-secret" } } });
      const row = await list();
      expect(row?.state).toBe("down");
      expect(row?.downReason).toStartWith(`${notice}. What it said is withheld`);
      expect(JSON.stringify(log.mock.calls)).toContain("Withheld why project");
      expect(JSON.stringify(log.mock.calls)).not.toContain("synthetic-secret");
    } finally {
      log.mockRestore();
    }
  });

  // Why: whoever may ask can bring the factory to a repository. The answer must also be true after a crash.
  it("the owner and their chat ask for a project, and nobody else can", async () => {
    const { ask, as, files, folder } = await setup();
    for (const who of ["agent", "program", "elsewhere", "stranger", "chat-of-stranger", "unverified"]) {
      await expect(ask(who), who).rejects.toMatchObject({ problem: { code: "access_denied" } });
      await expect(as(who).listInstanceProjects(), who).rejects.toMatchObject({ problem: { code: "access_denied" } });
    }
    await expect(ask("revoked")).rejects.toMatchObject({ problem: { code: "unauthenticated" } });
    expect(files()).toStrictEqual([]);

    const requestId = randomUUID();
    const answer = await ask("owner", { requestId });
    expect(files().length, "stored before the answer").toBe(1);
    expect(answer).toStrictEqual({ requestId, name: "docs", state: "checking", since: answer.since, internet: "open" });
    // The same ID from another login is another request, and the file says who asked.
    expect((await ask("chat", { requestId, name: "site" })).internet).toBe("listed");
    const stored = files().map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")));
    expect(stored.map(({ name, principalScopeId: by, internet }) => [name, by, internet]).sort()).toStrictEqual([
      ["docs", "holder", "open"],
      ["site", "chat-of-holder", "listed"],
    ]);
  });

  it("an owner retry keeps the first decision, including a request from before the open default", async () => {
    const { ask, folder } = await setup();
    for (const internet of [undefined, "listed", "open"]) {
      const requestId = randomUUID();
      const identity = { instanceId: "instance-1", principalScopeId: "holder", requestId };
      const file = join(folder, `${digestOf(identity).slice(7)}.request.json`);
      const original = JSON.stringify({ ...identity, ...docs, name: "docs", since, internet });
      writeFileSync(file, original, { mode: 0o600 });
      expect(await ask("owner", { requestId })).toMatchObject({ since, internet: internet ?? "listed" });
      expect(readFileSync(file, "utf8")).toBe(original);
    }
  });

  it("only the verified owner can approve project hosts", async () => {
    const { ask, as, files, folder, progress } = await setup();
    const allowedHosts = ["registry.npmjs.org"];
    await expect(ask("chat", { allowedHosts })).rejects.toMatchObject({ problem: { code: "access_denied" } });
    expect(files()).toStrictEqual([]);

    await ask("chat");
    progress("docs", {
      state: "refused",
      projectId: second,
      problem: { code: "package_hosts_missing", step: "checking", missingHosts: allowedHosts },
    });
    const chat = row(await as("chat").listInstanceProjects(), "docs")[0];
    const owner = row(await as("owner").listInstanceProjects(), "docs")[0];
    expect(chat?.problem).toStrictEqual({ code: "package_hosts_missing", step: "checking" });
    expect(owner?.problem).toMatchObject({ missingHosts: allowedHosts });

    const approval = await ask("owner", { allowedHosts });
    expect(approval.internet).toBe("listed");
    expect((await ask("owner", { allowedHosts: [] })).internet).toBe("listed");
    const stored = files().map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")));
    expect(stored.find(({ requestId }) => requestId === approval.requestId)?.allowedHosts).toStrictEqual(allowedHosts);
    await expect(ask("owner", { requestId: approval.requestId, allowedHosts: [] })).rejects.toMatchObject({
      problem: { code: "IDEMPOTENCY_CONFLICT" },
    });
  });

  // Retrying after a lost reply must not enqueue a second setup.
  it("the same request gives the same answer, also while the queue is closed, and other content is a conflict", async () => {
    const { ask, files, publish, endLauncher } = await setup();
    const requestId = randomUUID();
    const answer = await ask("chat", { requestId });
    expect(await ask("chat", { requestId })).toStrictEqual(answer);
    expect(await ask("chat", { requestId, name: "docs" })).toStrictEqual(answer);
    publish({ open: false, because: "maintenance", busy: false });
    expect(await ask("chat", { requestId })).toStrictEqual(answer);
    for (const change of [
      { repository: "octo/site" },
      { linearTeam: "Site" },
      { name: "site" },
      { providers: ["codex"] },
    ])
      await expect(ask("chat", { requestId, ...change })).rejects.toMatchObject({
        problem: { code: "IDEMPOTENCY_CONFLICT" },
      });
    await endLauncher();
    expect(await ask("chat", { requestId })).toStrictEqual(answer);
    if (files().length !== 1) expect.unreachable();
  });

  // Why: a request can stand in line behind others. Whoever withdraws a login meanwhile must not find a project added.
  // Why: without the launcher's word a finished project can be running. "down" would send its owner after a fault.
  it("a finished request isn't called down while the launcher's word is missing", async () => {
    const { ask, publish, unpublish, progress, endLauncher } = await setup();
    const requestId = randomUUID();
    await ask("chat", { requestId });
    progress("docs", { state: "ready", projectId: second });
    publish({ open: true }, { served: [first, second] });
    if ((await ask("chat", { requestId })).state !== "ready") expect.unreachable();
    unpublish();
    await expect(ask("chat", { requestId })).rejects.toMatchObject({ problem: { code: "POLICY_STORE_UNAVAILABLE" } });
    // How far an unfinished one has come is in its own file.
    progress("docs", { state: "setting_up", projectId: second });
    if ((await ask("chat", { requestId })).state !== "setting_up") expect.unreachable();
    // What the launcher started can outlive it.
    progress("docs", { state: "ready", projectId: second });
    await endLauncher();
    await expect(ask("chat", { requestId })).rejects.toMatchObject({ problem: { code: "POLICY_STORE_UNAVAILABLE" } });
    publish({ open: true });
    if ((await ask("chat", { requestId })).state !== "down") expect.unreachable();
  });

  // A login can end while the request waits for the queue.
  it("a login withdrawn after its request began asks for nothing and learns nothing", async () => {
    const { ask, files } = await setup();
    await expect(ask("leaving")).rejects.toMatchObject({ problem: { code: "unauthenticated" } });
    expect(files()).toStrictEqual([]);
    // A repeat would tell it how far the project has come.
    const requestId = randomUUID();
    await ask("chat", { requestId });
    await expect(ask("leaving-chat", { requestId })).rejects.toMatchObject({ problem: { code: "unauthenticated" } });
  });

  // Neither a secret nor an invalid repository may reach the launcher.
  it("a secret or an unusable name stores nothing", async () => {
    const { ask, files } = await setup();
    for (const linearTeam of ["synthetic-secret", "protected-value", "token-chat"])
      await expect(ask("chat", { linearTeam }), linearTeam).rejects.toMatchObject({ problem: { code: "quarantined" } });
    await expect(ask("chat", { repository: "octo/123" })).rejects.toMatchObject({
      problem: { code: "invalid_request" },
    });
    if ((await ask("chat", { repository: "octo/123", name: "numbers" })).name !== "numbers") expect.unreachable();
    if (files().length !== 1) expect.unreachable();
  });

  // Why: a request that nobody takes up must not look accepted.
  it("a closed queue says why and takes nothing", async () => {
    const { ask, as, files, publish, endLauncher } = await setup();
    const closed = async (because: string) => {
      const { acceptsProjects, closedBecause } = await as("chat").listInstanceProjects();
      expect([acceptsProjects, closedBecause]).toStrictEqual([false, because]);
      await expect(ask("owner"), because).rejects.toMatchObject({ problem: { code: "POLICY_STORE_UNAVAILABLE" } });
    };
    for (const because of ["maintenance", "restart_needed"]) {
      publish({ open: false, because, busy: true });
      await closed(because);
    }
    // A launcher that knows no additions takes none.
    publish(undefined);
    await closed("restart_needed");
    publish({ open: true });
    if ((await as("chat").listInstanceProjects()).acceptsProjects !== true) expect.unreachable();
    await endLauncher();
    await closed("launcher_gone");
    expect(files()).toStrictEqual([]);
  });

  // Project discovery remains useful when the launcher is offline.
  it("without a folder for requests the list still works and says that nobody takes them", async () => {
    const { as, ask } = await setup({ FACTORY_PROJECT_REQUESTS: undefined });
    expect<unknown>(await as("owner").listInstanceProjects()).toStrictEqual({
      acceptsProjects: false,
      closedBecause: "launcher_gone",
      projects: [{ name: "factory", projectId: first, state: "ready" }],
    });
    await expect(ask("owner")).rejects.toMatchObject({ problem: { code: "POLICY_STORE_UNAVAILABLE" } });
  });

  // Concurrent additions must respect the same queue limit.
  it("at most ten requests are unfinished, also when they come at once", async () => {
    const { ask, files, progress } = await setup();
    const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => ask("chat", { name: `docs-${i}` })));
    const taken = all.flatMap((result) => (result.status === "fulfilled" ? [result.value.name] : []));
    if (taken.length !== 10) expect.unreachable();
    for (const result of all)
      if (result.status === "rejected") if (!problem("POLICY_STORE_UNAVAILABLE")(result.reason)) expect.unreachable();
    if (files().length !== 10) expect.unreachable();
    const [one, two] = taken;
    if (!(one && two)) expect.unreachable();
    progress(one, { projectId: second, state: "setting_up" });
    await expect(ask("owner")).rejects.toMatchObject({ problem: { code: "POLICY_STORE_UNAVAILABLE" } });
    progress(two, { projectId: second, state: "refused", problem: { step: "checking", code: "team_not_found" } });
    await ask("owner");
  });

  // Why: a chat could take another one's request for its own, or repeat to its reader what it was never told.
  it("the list shows each caller their own requests and only the projects they can open", async () => {
    const { ask, as, publish, progress } = await setup();
    const mine = await ask("chat");
    await ask("owner", { name: "site" });
    progress("docs", { projectId: second, state: "checking", found });
    const listed = await as("chat").listInstanceProjects();
    expect<unknown>(listed).toStrictEqual({
      acceptsProjects: true,
      projects: [
        { name: "factory", projectId: first, state: "ready" },
        { name: "docs", requestId: mine.requestId, projectId: second, state: "checking", since, ...docs },
      ],
    });
    const other = await as("second-chat").listInstanceProjects();
    expect(other.projects).toStrictEqual(listed.projects.slice(0, 1));
    // The chats act for the owner, who sees what they asked for. The ID still belongs to the one who sent it.
    const owners = await as("owner").listInstanceProjects();
    expect<unknown>(row(owners, "docs")).toStrictEqual([
      { name: "docs", projectId: second, state: "checking", since, found, ...docs },
    ]);
    if (!row(owners, "site")[0]?.requestId) expect.unreachable();

    // Once it is served, it is one entry. Others see the project and nothing of the request.
    const served = [first, second];
    progress("docs", { projectId: second, state: "starting", found });
    publish({ open: true }, { served, ready: [first] });
    expect<unknown>(row(await as("chat").listInstanceProjects(), "docs")).toStrictEqual([
      { name: "docs", requestId: mine.requestId, projectId: second, state: "starting", since, ...docs },
    ]);
    expect<unknown>(row(await as("second-chat").listInstanceProjects(), "docs")).toStrictEqual([
      { name: "docs", projectId: second, state: "starting" },
    ]);
    progress("docs", { projectId: second, state: "ready", found });
    if (row(await as("chat").listInstanceProjects(), "docs")[0]?.state !== "down") expect.unreachable();
    publish({ open: true }, { served });
    if ((await ask("chat", { requestId: mine.requestId })).state !== "ready") expect.unreachable();
    if (row(await as("chat").listInstanceProjects(), "docs")[0]?.state !== "ready") expect.unreachable();
  });

  // Why: a chat took a project that had just become ready for one that doesn't run, and gave up.
  it("a project that becomes ready while the list is read is not down", async () => {
    const { ask, as, publish, progress } = await setup();
    await ask("chat");
    const served = [first, second];
    progress("docs", { projectId: second, state: "starting", found });
    publish({ open: true }, { served, ready: [first] });
    publish({ open: true }, { served, file: ".next" });
    progress("docs", { projectId: second, state: "ready", found }, ".next");
    const state = async () => row(await as("chat").listInstanceProjects(), "docs")[0]?.state;
    expect(await state()).toBe("starting");
    expect(await state()).toBe("ready");
  });

  // Even a project name can disclose a private repository.
  it("a project the caller can't open isn't named", async () => {
    const { ask, as, publish, progress } = await setup({ HIDDEN: second });
    publish({ open: true }, { served: [first, second] });
    expect(row(await as("owner").listInstanceProjects(), "docs")).toStrictEqual([]);
    // Also when they asked for it themselves.
    await ask("owner");
    progress("docs", { projectId: second, state: "ready", found });
    expect(row(await as("owner").listInstanceProjects(), "docs")).toStrictEqual([]);
  });

  // A conflict must not reveal a project outside the caller's grants.
  it("a refusal names the project in the way only to a login that can open it", async () => {
    // The second project isn't served, as after it was archived. The login's own list decides, not the launcher's.
    for (const [visible, subject] of [
      [[first, second], "docs"],
      [[first], undefined],
    ] as const) {
      const { ask, as, progress } = await setup({ VISIBLE: visible.join() });
      await ask("chat", { name: "site" });
      const refuse = async (problem: object) => {
        progress("site", { projectId: randomUUID(), state: "refused", problem: { step: "checking", ...problem } });
        return row(await as("chat").listInstanceProjects(), "site")[0]?.problem;
      };
      for (const code of ["repository_in_use", "team_in_use"]) {
        const answer = await refuse({ code, subject: "docs", subjectId: second });
        expect(answer).toStrictEqual({ step: "checking", code, ...(subject && { subject }) });
        // Whose name it is isn't known, so nobody gets it.
        expect(await refuse({ code, subject: "docs" })).toStrictEqual({ step: "checking", code });
      }
      const taken = { step: "checking", code: "name_in_use", subject: "site" };
      expect(await refuse({ ...taken, subject: "docs", subjectId: second })).toStrictEqual(taken);
      expect(await refuse({ code: "team_in_use", subject: "docs", subjectId: "no ID" })).toBe(undefined);
    }
  });

  // Why: clients pass over what they don't know, so nothing would stop a private field on its way to them.
  it("a launcher's record with a field, a step or a reason of its own is not shown", async () => {
    const { ask, as, progress } = await setup();
    await ask("chat");
    const shown = async (state: object) => {
      progress("docs", { projectId: second, ...state });
      const list = await as("owner").listInstanceProjects();
      if (JSON.stringify(list).includes("private")) expect.unreachable();
      return row(list, "docs")[0];
    };
    const refused = (problem: object) => shown({ state: "refused", problem: { step: "checking", ...problem } });
    const match = { key: "DOC", name: "Docs" };
    const matches = [match, { ...match, key: "DOC2" }];
    expect((await shown({ state: "checking", found }))?.found).toStrictEqual(found);
    expect((await refused({ code: "team_ambiguous", matches }))?.problem?.matches).toStrictEqual(matches);
    const noted = { note: "private" };
    for (const state of [
      { state: "checking", found: { ...found, ...noted } },
      { state: "checking", found: { ...found, team: { ...match, ...noted } } },
    ])
      if ((await shown(state))?.found !== undefined) expect.unreachable();
    for (const problem of [
      { code: "team_ambiguous", matches: matches.map((each) => ({ ...each, ...noted })) },
      { code: "team_not_found", ...noted },
      { code: "private" },
      { code: "setup_failed", step: "private" },
    ])
      if ((await refused(problem))?.state !== "checking") expect.unreachable();

    // Each reason and each step that the contract names is still passed on.
    const contract = new URL("../../../packages/contracts/documents/openapi.instance.v1.json", import.meta.url);
    const { ProjectRequestProblemCode_v1: codes, InstanceProjects_v1: list } = JSON.parse(
      readFileSync(contract, "utf8"),
    ).components.schemas;
    const { step: steps } = list.properties.projects.items.properties.problem.properties;
    for (const code of codes["x-extensible-enum"]) {
      if (code === "database_unavailable") continue;
      const more = code === "team_ambiguous" ? { matches } : code === "name_in_use" ? { subject: "docs" } : {};
      if ((await refused({ code, ...more }))?.problem?.code !== code) expect.unreachable();
    }
    for (const step of steps["x-extensible-enum"])
      if ((await refused({ code: "setup_failed", step }))?.problem?.step !== step) expect.unreachable();
  });

  // Why: clients refuse a whole list for one bad row, so one odd file would hide every project.
  it("the list stays readable when files and launcher disagree", async () => {
    const { ask, as, publish, progress, folder } = await setup();
    await ask("chat");
    await ask("chat", { name: "site" });
    for (const name of ["docs", "site"]) progress(name, { projectId: second, state: "setting_up" });
    const withId = async () => {
      const { projects } = await as("chat").listInstanceProjects();
      return projects.filter(({ projectId }) => projectId === second).length;
    };
    expect(await withId(), "two requests name one project").toBe(1);
    publish({ open: true }, { served: [first, second], ready: [first] });
    expect(await withId(), "and it is served").toBe(1);

    // Served already, while its request still says that it is checked. This chat didn't ask for it.
    for (const name of ["docs", "site"]) progress(name, { projectId: second, state: "checking" });
    const other = await as("second-chat").listInstanceProjects();
    expect<unknown>(row(other, "docs")).toStrictEqual([{ name: "docs", projectId: second, state: "starting" }]);

    chmodSync(folder, 0o755);
    await expect(as("chat").listInstanceProjects()).rejects.toMatchObject({
      problem: { code: "POLICY_STORE_UNAVAILABLE" },
    });
  });

  // Only verified launcher data can explain a refusal.
  it("a refusal gives its reason, and a file that can't be read gives nothing away", async () => {
    const { ask, as, folder, files, progress, publish } = await setup();
    await ask("chat");
    const refusal = { step: "checking", code: "team_in_use", subject: "factory" };
    progress("docs", { projectId: second, state: "refused", problem: { ...refusal, subjectId: first } });
    const [refused] = row(await as("chat").listInstanceProjects(), "docs");
    expect([refused?.state, refused?.problem, refused?.projectId]).toStrictEqual(["refused", refusal, undefined]);
    // Shortly before the launcher says that it starts, the project is served: the earlier wait is over.
    const waits = { step: "access", code: "database_unavailable" };
    progress("docs", { projectId: second, state: "setting_up", problem: waits });
    expect(row(await as("chat").listInstanceProjects(), "docs")[0]?.problem).toStrictEqual(waits);
    publish({ open: true }, { served: [first, second], ready: [first] });
    const [starting] = row(await as("chat").listInstanceProjects(), "docs");
    expect([starting?.state, starting?.problem, starting?.linearTeam]).toStrictEqual(["starting", undefined, "Docs"]);
    publish({ open: true });
    progress("docs", `{"path":"${folder}"`);
    const text = JSON.stringify(await as("chat").listInstanceProjects());
    if (!(!text.includes(folder) && !text.includes("chat-of-holder") && !text.includes("holder"))) expect.unreachable();
    if (row(JSON.parse(text), "docs")[0]?.state !== "checking") expect.unreachable();
    const [file] = files();
    if (!file) expect.unreachable();
    chmodSync(join(folder, file), 0o644);
    expect(row(await as("chat").listInstanceProjects(), "docs")).toStrictEqual([]);
  });

  // Why: the receipt says only that the change was taken in, so the list is the one place that tells how it ended.
  it("the list follows a change, also while its setup closes the project", async () => {
    const { as, ask, progress, publish, folder } = await setup({ VISIBLE: first });
    const change = changes(folder);
    await ask("chat");
    progress("docs", { projectId: second, state: "ready", found });
    publish({ open: true }, { served: [first, second], ready: [first] });
    const listed = async (who = "owner") => row(await as(who).listInstanceProjects(), "docs");
    const base = { name: "docs", projectId: second };
    expect(await listed()).toStrictEqual([]);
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
      expect<unknown>(await listed()).toStrictEqual([{ ...base, requestId, changeOf: second, ...shown }]);
      expect(await listed("chat")).toStrictEqual([]);
      done();
    }
  });

  // Why: one row that breaks the contract hides every project. And what the owner does isn't the chat's own request.
  it("a chat doesn't take the owner's change of the project it added for its own addition", async () => {
    const { as, ask, progress, publish, folder } = await setup();
    const { requestId } = await ask("chat");
    const taken = { step: "checking", code: "name_in_use", subject: "docs" };
    progress("docs", { projectId: second, state: "down", problem: taken });
    publish({ open: true }, { served: [first, second], ready: [first] });
    const listed = async () => row(await as("chat").listInstanceProjects(), "docs");
    expect((await listed())[0]?.problem).toStrictEqual(taken);
    const { done } = changes(folder)({ state: "setting_up" });
    expect<unknown>(await listed()).toStrictEqual([
      { name: "docs", projectId: second, changeOf: second, state: "setting_up" },
    ]);
    done();
    if ((await listed())[0]?.requestId !== requestId) expect.unreachable();
  });

  // A failed change must not replace the identity of the last successful one.
  it("a finished change leaves its ID on the project, and a refused one is a row of its own", async () => {
    const { as, publish, folder } = await setup();
    const change = changes(folder);
    publish({ open: true }, { served: [first, second] });
    const listed = async (who = "owner") => row(await as(who).listInstanceProjects(), "docs");
    change({ state: "ready" });
    const { requestId } = change({ state: "ready" });
    const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
    const refused = change({ state: "refused", problem });
    expect<unknown>(await listed()).toStrictEqual([
      { name: "docs", projectId: second, requestId, state: "ready", since },
      { name: "docs", requestId: refused.requestId, changeOf: second, state: "refused", since, problem },
    ]);
    publish({ open: true }, { served: [first, second], ready: [first] });
    if ((await listed())[0]?.state !== "down") expect.unreachable();
    // A chat asks for no change. It sees the project and nothing of what the owner asked for.
    expect<unknown>(await listed("chat")).toStrictEqual([{ name: "docs", projectId: second, state: "down" }]);
  });

  // Why: a refusal that differs would tell a chat which projects exist.
  it("a chat that asks for a change learns nothing about the project it names", async () => {
    const { as, publish, files } = await setup({ VISIBLE: first });
    publish({ open: true }, { served: [first, second] });
    const refusal = async (projectId: string) => {
      const commandId = randomUUID();
      if (!validateCommandId(commandId)) throw new Error();
      const command = {
        commandId,
        schemaId: "urn:factory:projects:ChangeProjectCommand:1",
        expectedRevision: "1",
        payload: { effort: "low" },
      } as const;
      const error: unknown = await as("chat", projectId)
        .changeProject(command)
        .catch((reason) => reason);
      if (!(error instanceof ApiError)) expect.unreachable();
      return {
        ...error.problem,
        traceId: undefined,
        instance: undefined,
        requestId: undefined,
        correlationId: undefined,
      };
    };
    const open = await refusal(first);
    if (open.code !== "access_denied") expect.unreachable();
    // One that this chat can't open, and one that doesn't exist.
    expect(await refusal(second)).toStrictEqual(open);
    expect(await refusal(randomUUID())).toStrictEqual(open);
    expect(files()).toStrictEqual([]);
  });

  // Why: a ticket's key tells what somebody works on. Whoever lost the project must not learn it from an old request.
  it("a login that can't open the project learns no ticket", async () => {
    const { as, folder } = await setup({ VISIBLE: first });
    const change = changes(folder);
    const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
    const { requestId } = change({ state: "refused", problem });
    change({ state: "refused", problem }, { by: "somebody" });
    const refused = { name: "docs", requestId, state: "refused", since } as const;
    expect<unknown>(row(await as("owner").listInstanceProjects(), "docs")).toStrictEqual([
      // The project's ID is the one that this login sent itself.
      { ...refused, changeOf: second, problem: { step: "checking", code: "ticket_open" } },
    ]);
  });

  // Why: callers need the live outbound policy of each running project without guessing, leaking hosts or reparsing files.
  it("lists open, listed and unknown internet policies from each project's file once per request", async () => {
    const third = "00000000-0000-4000-8000-000000000003";
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
    const validFile = (projectId: string, tail: string) =>
      `${newProjectFile(
        {
          projectId,
          codeHost: {
            connector: "connector-github",
            connectorInstanceId: "github:gh:github.com:octo",
            externalRepoId: "octo:docs",
            baseRef: "trunk",
          },
          tracker: {
            connector: "connector-linear",
            connectorInstanceId: "linear:agent:org:example",
            allowedTeamIds: ["docs"],
          },
        },
        defaults,
      ).replace("internet: open\n", "")}${tail}`;

    const readChoices = readProjectModelChoices({}, () => ({
      models: [{ id: "claude-opus-4", name: "Claude Opus 4", provider: "claude", efforts: ["medium"] }],
      providerProblems: [],
      checkedAt: since,
      offered: [],
      retryOnRead: false,
    }));
    const choiceSources: string[] = [];
    const { as, folder, publish } = await setup(
      { FACTORY_ALLOWED_HOSTS: "legacy.example.org" },
      (source, projectId, installed) => {
        choiceSources.push(typeof source);
        return readChoices(source, projectId, installed);
      },
    );
    const home = dirname(folder);
    const projects = join(home, "projects");
    mkdirSync(projects, { mode: 0o700 });
    writeFileSync(
      join(home, "project.yaml"),
      validFile(first, 'internet: open\nenvironment: { instructions: "RUN true" }\n'),
      { mode: 0o600 },
    );
    writeFileSync(
      join(projects, "docs.yaml"),
      validFile(
        second,
        'allowedHosts: [registry.npmjs.org, docs.example.org, registry.npmjs.org]\nenvironment: { instructions: "RUN true" }\n',
      ),
      { mode: 0o600 },
    );
    // Missing or invalid project files omit `network` for that project only and never guess open or listed.

    const served = [first, second, third];
    const names = { [first]: "factory", [second]: "docs", [third]: "site" };
    publish({ open: true }, { served, names });

    const log = spyOn(console, "error").mockImplementation(() => {});
    const openSpy = spyOn(projectsHost, "readOwnerProjectFile");
    const summarySpy = spyOn(projectsApi, "summarizeProjectDocument");
    try {
      const ownerList = await as("owner").listInstanceProjects();
      expect(ownerList.projects.map(({ name, network: each }) => [name, each])).toStrictEqual([
        ["factory", { internet: "open" }],
        ["docs", { internet: "listed", allowedHosts: ["registry.npmjs.org", "docs.example.org"] }],
        ["site", undefined],
      ]);
      // Each candidate path is opened once per request and existing files are summarized once across network, modelChoices and environment.
      expect(openSpy).toHaveBeenCalledTimes(3);
      expect(summarySpy).toHaveBeenCalledTimes(2);
      expect(choiceSources).toStrictEqual(["object", "object"]);
      expect(ownerList.projects[0]?.modelChoices).toBeDefined();
      expect(ownerList.projects[0]?.environment).toContain("RUN true");

      // Logins that cannot read settings do not receive `network`, and nothing is read, parsed or rechecked for them.
      openSpy.mockClear();
      summarySpy.mockClear();
      const chatList = await as("chat").listInstanceProjects();
      expect(chatList.projects.map(({ name, network: each }) => [name, each])).toStrictEqual([
        ["factory", undefined],
        ["docs", undefined],
        ["site", undefined],
      ]);
      expect(openSpy).toHaveBeenCalledTimes(0);
      expect(summarySpy).toHaveBeenCalledTimes(0);
      expect((await as("leaving-chat").listInstanceProjects()).projects).toHaveLength(3);

      // Live edits take effect immediately; legacy project.yaml inherits FACTORY_ALLOWED_HOSTS, and a named projects/factory.yaml keeps its own policy.
      const fourth = "00000000-0000-4000-8000-000000000004";
      writeFileSync(join(home, "project.yaml"), validFile(first, "internet: listed\n"), { mode: 0o600 });
      writeFileSync(join(projects, "factory.yaml"), validFile(fourth, "allowedHosts: [named-factory.example.org]\n"), {
        mode: 0o600,
      });
      writeFileSync(
        join(projects, "docs.yaml"),
        validFile(second, "internet: open\nallowedHosts: [ignored.example.org]\n"),
        { mode: 0o600 },
      );
      publish(
        { open: true },
        {
          served: [first, fourth, second, third],
          names: { ...names, [fourth]: "factory" },
        },
      );
      openSpy.mockClear();
      expect(
        (await as("owner").listInstanceProjects()).projects.map(({ projectId: id, name, network: each }) => [
          id,
          name,
          each,
        ]),
      ).toStrictEqual([
        [first, "factory", { internet: "listed", allowedHosts: ["legacy.example.org"] }],
        [fourth, "factory", { internet: "listed", allowedHosts: ["named-factory.example.org"] }],
        [second, "docs", { internet: "open" }],
        [third, "site", undefined],
      ]);
      expect(openSpy).toHaveBeenCalledTimes(4);

      // Any file refused by the sandbox network reader omits `network` for that project only.
      publish({ open: true }, { served, names });
      rmSync(join(projects, "factory.yaml"));
      for (const bad of [
        `projectId: ${third}\ninternet: maybe\n`,
        `projectId: ${third}\nallowedHosts: [https://bad.example.org]\n`,
        `projectId: ${third}\ninternet: open\nnpmRegistry: { url: "https://pkg.example.org", credential: "../bad", privateNetwork: true }\n`,
        `projectId: ${third}\ninternet: open\nenvironment: { run: machine }\nnpmRegistry: { url: "https://pkg.example.org", credential: "team-read", privateNetwork: true }\n`,
      ]) {
        writeFileSync(join(projects, "site.yaml"), bad, { mode: 0o600 });
        expect(row(await as("owner").listInstanceProjects(), "site")[0]?.network).toBeUndefined();
      }
      writeFileSync(join(projects, "site.yaml"), validFile(third, "internet: listed\n"), { mode: 0o600 });
      expect(row(await as("owner").listInstanceProjects(), "site")[0]?.network).toStrictEqual({
        internet: "listed",
        allowedHosts: [],
      });
      chmodSync(join(projects, "site.yaml"), 0o622);
      expect(row(await as("owner").listInstanceProjects(), "site")[0]?.network).toBeUndefined();
      chmodSync(join(projects, "site.yaml"), 0o600);

      // Every listed project reports its file's reach across ready, held (with readiness.ready withdrawn), setting_up and down states.
      publish({ open: true }, { served, ready: [first], names });
      const change = changes(folder);
      const hold = change({ state: "checking" });
      expect(row(await as("owner").listInstanceProjects(), "docs")[0]).toMatchObject({
        state: "checking",
        changeOf: second,
        network: { internet: "open" },
      });
      hold.done();
      const settingUp = change({ state: "setting_up" });
      expect(row(await as("owner").listInstanceProjects(), "docs")[0]).toMatchObject({
        state: "setting_up",
        changeOf: second,
        network: { internet: "open" },
      });
      settingUp.done();

      expect(
        (await as("owner").listInstanceProjects()).projects.map(({ name, state, network: each }) => [
          name,
          state,
          each,
        ]),
      ).toStrictEqual([
        ["factory", "ready", { internet: "listed", allowedHosts: ["legacy.example.org"] }],
        ["docs", "down", { internet: "open" }],
        ["site", "down", { internet: "listed", allowedHosts: [] }],
      ]);
    } finally {
      summarySpy.mockRestore();
      openSpy.mockRestore();
      log.mockRestore();
    }

    await expect(as("leaving").listInstanceProjects()).rejects.toMatchObject({
      problem: { code: "unauthenticated" },
    });
  });
});
