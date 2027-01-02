import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import type { ClientPrincipal, SwitchProjectPlaceInput } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { switchPlace } from "@acharapakha/factory-features/projects/api";
import { readRunPlace } from "@acharapakha/factory-platform-db";
import {
  memoryRepositories,
  openMemoryProject,
  setUpMemoryProject,
} from "@acharapakha/factory-platform-db/started-service-store";
import { instanceProjects } from "../src/bindings/instance-projects.ts";
import { servedProjects } from "../src/bindings/items.ts";
import { placeSources } from "../src/bindings/project-change.ts";
import { controlProject } from "../src/bindings/project-control.ts";
import { proveProjectChange } from "../src/bindings/project-proof.ts";
import { type PlaceControl, readControl, storeControl } from "../src/bindings/project-requests.ts";
import { projectReadiness } from "../src/bindings/readiness.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";

// Moving a project between the sandbox and the Mac over HTTP. The database is a stand-in, the files are real.

const digest = `sha256:${"a".repeat(64)}` as const;
const snapshot = JSON.parse(
  readFileSync(
    new URL("../../../packages/contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
    "utf8",
  ),
).value;

const silent = { isTTY: false, write() {}, readHidden: async () => expect.unreachable("no terminal") };

function setup({ approvalCode = false, platform = "darwin" as NodeJS.Platform } = {}) {
  const root = privateRoot();
  const folder = join(root, "project-requests");
  for (const path of [folder, join(root, "projects")]) mkdirSync(path, { mode: 0o700 });
  const project = openMemoryProject();
  const { projectId } = project;
  setUpMemoryProject(project, "holder", snapshot);
  const { database, directory, grant, grantInstance } = memoryRepositories("holder", project, []);
  grant(1);
  grantInstance();
  writeFileSync(
    join(root, "projects/docs.yaml"),
    `projectId: ${projectId}
provider: claude
profileId: main
model: a-model
effort: high
workType: ticket_without_validation
allowedTeamIds: [team]
approvalCode: ${approvalCode}
environment: { commands: { test: make test } }
configuration:
  configId: config
  repos: [{ repoId: main, codeHostInstanceId: host, externalRepoId: remote, baseRef: trunk }]
  connectors:
    - { port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: host, enrollmentGeneration: 1, configDigest: "${digest}" }
    - { port: work-source, connector: connector-linear, slot: main, requiredCapabilities: [], connectorInstanceId: linear, enrollmentGeneration: 1, configDigest: "${digest}" }
  profileImports: []
settings: {}
`,
    { mode: 0o600 },
  );
  const env = { FACTORY_READINESS_FILE: join(root, "ready"), FACTORY_BOOT_ID: randomUUID() };
  const published = { served: [projectId], ready: [projectId], names: { [projectId]: "docs" } };
  writeFileSync(
    env.FACTORY_READINESS_FILE,
    JSON.stringify({ bootId: env.FACTORY_BOOT_ID, ...published, additions: { open: true } }),
    { mode: 0o600 },
  );
  const owner = principal("holder");
  const { channel, ...bare } = owner as Extract<ClientPrincipal, { channel: string }>;
  const chat = chatOf(owner);
  const callers: Record<string, ClientPrincipal> = {
    owner,
    chat,
    agent: { ...chat, origin: "run" },
    unverified: { ...bare, origin: "connector", verifiedOwnerChannel: false },
    stranger: principal("stranger"),
  };
  serveSdk(
    {
      clientAuth: (token) => ({
        async authenticate() {
          const caller = callers[token.slice(6)];
          return caller ? { ok: true, value: caller } : { ok: false, error: "unauthenticated" };
        },
      }),
      checks: { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } },
    },
    instanceProjects({
      db: servedProjects(database, () => [projectId]),
      owned: database,
      data: root,
      bootId: env.FACTORY_BOOT_ID,
      placeSources: (file) => placeSources({ FACTORY_PROJECT_FILE: file }, platform),
      owner: async () => owner.actor,
      readiness: { ...projectReadiness(env), launcherGone: () => false },
      folder,
      ownsInstance: async (who) => ("actor" in who ? who.actor : who).actorId === owner.actor.actorId,
      listProjects: async () => [projectId],
    }),
  );
  const controls = () => readdirSync(folder).filter((name) => name.endsWith(".control.json"));
  return {
    as: (who: string) => createClient({ baseUrl, token: `token-${who}`, projectId }),
    controls,
    async place() {
      const scope = await database.resolveScope(owner.actor, projectId);
      if (!scope.ok) expect.unreachable();
      return readRunPlace(scope.value);
    },
    /** The launcher's operator: it builds the words again and takes only the digest that the owner confirmed. */
    async carryOut() {
      while (!controls().length) await new Promise((resolve) => setImmediate(resolve));
      const file = join(folder, controls()[0] ?? "");
      const control = readControl(file);
      if (control?.variant !== "place") expect.unreachable();
      const { principal, choice, commandId, digest, challengeId } = control;
      const { file: read, computer } = placeSources(
        { FACTORY_PROJECT_FILE: join(root, "projects/docs.yaml") },
        platform,
      );
      const moving = switchPlace(
        database,
        directory,
        principal,
        { projectId, commandId, ...choice },
        async (change) => {
          const confirmed = { approvalCode: false, yes: digest, challengeId };
          return { proof: await proveProjectChange(change, database, {}, confirmed, silent), approvalCode: false };
        },
        read,
        computer,
      );
      await moving.finally(() => rmSync(file));
    },
  };
}

const problem = (code: string, detail?: RegExp) =>
  expect.toSatisfy(
    (error: unknown) =>
      error instanceof ApiError &&
      error.problem.code === code &&
      (!detail || detail.test(JSON.stringify(error.problem))),
  );

describe("project place", () => {
  afterEach(closeFixtures);

  it("the owner reads the words, confirms exactly them, and the entry then says who chose the place", async () => {
    const { as, carryOut, controls, place } = setup();
    const owner = as("owner");
    const wish: SwitchProjectPlaceInput = { requestId: randomUUID(), place: "machine", readable: ["/usr/bin"] };
    const shown = await owner.switchProjectPlace(wish);
    expect(shown).toMatchObject({ state: "review", requestId: wish.requestId });
    expect(shown.text).toContain('"/usr/bin"');
    expect(shown.text).toContain('test: "make test"');
    expect([controls(), (await place())?.choices]).toStrictEqual([[], 0]);

    const confirmed = { ...wish, expectedDigest: shown.digest ?? expect.unreachable() };
    for (const other of [
      { ...confirmed, readable: ["/usr"] },
      { ...confirmed, expectedDigest: digest },
    ])
      await expect(owner.switchProjectPlace(other)).rejects.toThrow(problem("stale_revision"));
    expect(controls()).toStrictEqual([]);

    const moved = owner.switchProjectPlace(confirmed);
    await carryOut();
    expect(await moved).toStrictEqual({ requestId: wish.requestId, state: "switched" });
    const entry = (await owner.listInstanceProjects()).projects[0];
    expect(entry?.place).toStrictEqual({
      current: "machine",
      source: "owner",
      file: "sandbox",
      readable: ["/usr/bin"],
      commands: { test: "make test" },
    });
    // A repeat after a lost answer moves nothing again.
    expect((await owner.switchProjectPlace(confirmed)).state).toBe("switched");
    expect((await place())?.choices).toBe(1);
  });

  // Why: a digest that was kept would otherwise confirm a move days later, when nobody has the words before them.
  it("a confirmation counts for five minutes after the words were shown, and only for the login that saw them", async () => {
    const { as, controls } = setup();
    const owner = as("owner");
    const wish: SwitchProjectPlaceInput = { requestId: randomUUID(), place: "machine" };
    const shown = await owner.switchProjectPlace(wish);
    const confirmed = { ...wish, expectedDigest: shown.digest ?? expect.unreachable() };
    await expect(owner.switchProjectPlace({ ...confirmed, requestId: randomUUID() })).rejects.toThrow(
      problem("stale_revision"),
    );
    try {
      setSystemTime(Date.now() + 5 * 60_000);
      await expect(owner.switchProjectPlace(confirmed)).rejects.toThrow(problem("stale_revision"));
    } finally {
      setSystemTime();
    }
    expect(controls()).toStrictEqual([]);
  });

  // Why: a confirmation can wait for the launcher until it is too old. Only a new answer may renew it.
  it("showing the words again does not renew a confirmation that waits for the launcher", async () => {
    const { as, carryOut, controls, place } = setup();
    const owner = as("owner");
    const wish: SwitchProjectPlaceInput = { requestId: randomUUID(), place: "machine" };
    const { digest } = await owner.switchProjectPlace(wish);
    const confirmed = { ...wish, expectedDigest: digest ?? expect.unreachable() };
    const waiting = owner.switchProjectPlace(confirmed).catch((error: unknown) => error);
    while (!controls().length) await new Promise((resolve) => setImmediate(resolve));
    expect((await owner.switchProjectPlace(wish)).state).toBe("review");
    // A new answer doesn't join the old one, which is refused. It can be sent again.
    await expect(owner.switchProjectPlace(confirmed)).rejects.toThrow(problem("POLICY_STORE_UNAVAILABLE"));
    const other = { ...wish, readable: ["/usr/bin"] };
    const expectedDigest = (await owner.switchProjectPlace(other)).digest ?? expect.unreachable();
    await expect(owner.switchProjectPlace({ ...other, expectedDigest })).rejects.toThrow(
      problem("IDEMPOTENCY_CONFLICT"),
    );
    await expect(carryOut()).rejects.toThrow(/confirmation is closed/);
    expect(await waiting).toBeInstanceOf(ApiError);
    expect((await place())?.choices).toBe(0);
    await owner.switchProjectPlace(wish);
    const moved = owner.switchProjectPlace(confirmed);
    await carryOut();
    expect((await moved).state).toBe("switched");
  });

  it("no other login sees the words or leaves a command for the launcher", async () => {
    const { as, controls, place } = setup();
    for (const who of ["chat", "agent", "unverified", "stranger"])
      await expect(
        as(who).switchProjectPlace({
          requestId: randomUUID(),
          place: "machine",
          expectedDigest: digest,
        }),
      ).rejects.toBeInstanceOf(ApiError);
    expect([controls(), (await place())?.choices]).toStrictEqual([[], 0]);
  });

  for (const [name, options, why] of [
    ["a computer that is no Mac", { platform: "linux" }, /only on a Mac/],
    ["a project that asks for a code", { approvalCode: true }, /authenticator code/],
  ] as const)
    it(`${name} is refused with that reason`, async () => {
      const asked = setup(options).as("owner").switchProjectPlace({ requestId: randomUUID(), place: "machine" });
      await expect(asked).rejects.toThrow(problem("invalid_request", why));
    });

  // Why: the launcher's operator may write. It must not trust that the API already checked who asked.
  it("the operator takes a stored move only from the owner in person", async () => {
    const root = privateRoot();
    const folder = join(root, "project-requests");
    for (const path of [folder, join(root, "logins")]) mkdirSync(path, { mode: 0o700 });
    const { projectId } = openMemoryProject();
    const login = (await deviceLogins(join(root, "logins"), fileSecretStore).create("desk"))();
    const authenticated = await deviceLogins(join(root, "logins"), fileSecretStore).clientAuth(login).authenticate();
    if (!authenticated.ok) expect.unreachable();
    const owner = authenticated.value;
    const env = {
      FACTORY_LOGIN_ROOT: join(root, "logins"),
      FACTORY_TOKEN: login,
      FACTORY_BOOT_ID: randomUUID(),
      FACTORY_PROJECTS: projectId,
    };
    const stored = async (principal: ClientPrincipal, bootId = env.FACTORY_BOOT_ID) => {
      const control = {
        variant: "place",
        projectId,
        bootId,
        instanceId: principal.actor.instanceId,
        commandId: randomUUID(),
        principal,
        choice: { place: "machine" },
        digest,
        challengeId: randomUUID(),
      } as PlaceControl;
      const file = await storeControl(folder, control);
      if (!file || !existsSync(file)) expect.unreachable();
      const answer = await controlProject(file, env).catch((error: Error) => error.message);
      rmSync(file);
      return answer;
    };
    const invalid = "Invalid project command.";
    const chat = { ...chatOf(owner), actor: { ...chatOf(owner).actor, instanceId: owner.actor.instanceId } };
    expect(await stored(chat)).toBe(invalid);
    expect(await stored({ ...chat, origin: "run" })).toBe(invalid);
    expect(await stored({ ...owner, actor: { ...owner.actor, actorId: "stranger" } } as ClientPrincipal)).toBe(invalid);
    expect(await stored(owner, randomUUID())).toBe(invalid);
    // The owner's own one gets past the check, as far as the database that this test doesn't have.
    expect(await stored(owner)).toMatch(/FACTORY_SECRETS_ROOT/);
  });
});
