import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { databaseLogin } from "../../../apps/api/src/bindings/database.ts";
import { readState, requestKey, requestPaths, store } from "../../../apps/api/src/bindings/project-requests.ts";
import { runnerKey } from "../../../apps/api/src/bindings/scan.ts";
import { readApprovalCode } from "../../../apps/api/src/bindings/step-up.ts";
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { localProjectDefaults, makeSecrets, places, plan, prepare, readProject, writePrivate } from "../factory.ts";
import { checkConflicts, ProjectConflict, projectFileProblem, readProjects } from "../projects.ts";

const { common, presets } = await loadPacks();
const defaults = machineDefaults({ image: "none", dataRoot: "/" }, { common, presets });
const example = readFileSync(new URL("../project.example.yaml", import.meta.url), "utf8");
const file = (n: number) =>
  example
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", `11111111-aaaa-4111-8111-11111111111${n}`)
    .replace(/<a model[^>]*>/, "claude-test")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replace("<owner>:<repository>", `octo:repo${n}`)
    .replace("<organization ID>:<organization name>", "org:address")
    .replace("<team ID>", `team${n}`);

function installation(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "project-files-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const folder = join(home, "projects");
  const write = (name: string, text: string) => {
    const path = join(home, name);
    writeFileSync(path, text, { mode: 0o600 });
    return path;
  };
  return { home, folder, write };
}

test("project discovery skips only the project that uses a broken own work type", async (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  mkdirSync(join(home, "own", "work-types"), { recursive: true, mode: 0o700 });
  write("own/work-types/broken.yaml", "[");
  write("projects/broken.yaml", file(1).replace(/^workType: .*/m, "workType: broken"));
  write("projects/working.yaml", file(2));

  const { projects, notices } = readProjects(home, await localProjectDefaults(places(home)));
  assert.deepEqual(
    projects.map(({ label }) => label),
    ["working"],
  );
  assert.deepEqual(notices, [
    'Project "broken" can\'t start. Own work type "broken" can\'t be used because the file is not valid YAML.',
  ]);
});

test("the API gets only its own secrets while project setup keeps the operator login", async (t) => {
  const { home, write } = installation(t);
  const at = places(home);
  makeSecrets(at);
  write("project.yaml", file(1));
  const project = readProject(at);
  assert.ok(!Array.isArray(project));
  const passwords = { factory_app: "application", factory_migrator: "operator", factory_other: "unrelated" };
  // An existing installation, including an authenticator even though merges accept a plain yes.
  mkdirSync(join(at.secrets, "postgres"), { mode: 0o700 });
  for (const [role, password] of Object.entries(passwords)) write(`secrets/postgres/${role}`, password);
  mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
  const approval = join(at.secrets, "stepup/owner");
  const enroll = (digit: string) =>
    writePrivate(approval, JSON.stringify({ version: 1, seedHex: digit.repeat(40), recoveryHashes: ["0".repeat(64)] }));
  enroll("1");
  const stack = { database: "db", postgresPort: 5432, temporalPort: 7233, passwords };
  prepare(at, stack);
  const programs = plan(
    at,
    stack,
    {
      project,
      build: "build",
      apiEnv: { FACTORY_CLAUDE_PROGRAM: "/program", FACTORY_LINEAR_PLUGIN: "/plugin" },
      dockerSocket: "/socket",
      image: "image",
      scanner: "/scanner",
    },
    { HOME: home, FACTORY_SECRETS_ROOT: at.secrets, FACTORY_TOKEN: "caller", PGPASSWORD: "ambient" },
    { stackRuns: true, token: "setup", boardToken: "board" },
  );
  const setup = programs.find(({ name }) => name === "project setup")?.env;
  assert.equal(setup?.FACTORY_TOKEN, "setup");
  assert.equal(setup?.FACTORY_SECRETS_ROOT, at.secrets);
  assert.equal(readFileSync(join(at.secrets, "postgres/factory_migrator"), "utf8"), passwords.factory_migrator);

  const api = programs.find(({ name }) => name === "API");
  assert.ok(api);
  const { env } = api;
  assert.deepEqual(api.command, [process.execPath, "apps/api/src/main.ts"]);
  const root = env.FACTORY_SECRETS_ROOT;
  assert.ok(root);
  const files = () => readdirSync(root, { recursive: true }).sort();
  const allowed = ["postgres", "postgres/factory_app", "runner", "runner/key"];
  assert.deepEqual(files(), allowed);
  assert.deepEqual(env, {
    HOME: home,
    PGHOST: "127.0.0.1",
    PGDATABASE: "db",
    PGPORT: "5432",
    FACTORY_SECRETS_ROOT: join(home, "api-secrets"),
    FACTORY_STEPUP_FILE: approval,
    FACTORY_ACCOUNT_FILE: join(at.runner, "account"),
    FACTORY_LOGIN_ROOT: at.logins,
    FACTORY_DATA_ROOT: at.data,
    FACTORY_PROJECT_REQUESTS: join(home, "project-requests"),
    FACTORY_OWN_ROOT: join(home, "own"),
    FACTORY_OWN_SECRETS_ROOT: join(at.secrets, "own"),
    FACTORY_INSTANCE_ID: "local",
    FACTORY_PROJECTS: project.projectId,
    FACTORY_API_HOST: "127.0.0.1",
    FACTORY_API_PORT: "8090",
    FACTORY_MCP_PORT: "8091",
    FACTORY_RUNNER_PORT: "8092",
    FACTORY_TRACKER_STATUS: "[]",
    FACTORY_APPROVAL_CODE: "false",
    FACTORY_PASSTHROUGH: "false",
    FACTORY_CRITICAL_PATHS: "[]",
    FACTORY_SCANNER: "/scanner",
    FACTORY_CLAUDE_PROGRAM: "/program",
    FACTORY_LINEAR_PLUGIN: "/plugin",
  });
  assert.equal((await databaseLogin(env)).password.revealText(), passwords.factory_app);
  assert.ok((await runnerKey(env)) === readFileSync(join(at.runner, "key"), "utf8"));
  assert.equal((await readApprovalCode(env))?.seed[0], 0x11);
  // Before the first setup there is not even the folder.
  assert.equal(await readApprovalCode({ FACTORY_STEPUP_FILE: join(home, "none/owner") }), null);
  enroll("2");
  assert.equal((await readApprovalCode(env))?.seed[0], 0x22);

  // A start interrupted with one file missing and the old key still in place.
  rmSync(join(root, "postgres/factory_app"));
  prepare(at, stack);
  assert.deepEqual(files(), allowed);
  assert.equal((await databaseLogin(env)).password.revealText(), passwords.factory_app);
  assert.ok((await runnerKey(env)) === readFileSync(join(at.runner, "key"), "utf8"));
});

test("a stale credential or a link into the operator folder stops the start", (t) => {
  const { home, write } = installation(t);
  const at = places(home);
  makeSecrets(at);
  const start = () => prepare(at, { passwords: { factory_app: "application", factory_migrator: "operator" } });
  start();
  const folder = join(home, "api-secrets/postgres");
  // The Finder leaves one of these in each folder that it shows.
  for (const shown of ["api-secrets", "api-secrets/postgres"]) write(`${shown}/.DS_Store`, "");
  start();
  const extra = write("api-secrets/postgres/old", "unrelated");
  assert.throws(start, /Unexpected entry .*postgres\/old/);
  rmSync(extra);
  renameSync(folder, join(home, "previous"));
  symlinkSync(join(at.secrets, "postgres"), folder);
  assert.throws(start, /real folder/);
  assert.equal(readFileSync(join(at.secrets, "postgres/factory_app"), "utf8"), "application");
});

test("only the legacy file with an absent list inherits hosts", (t) => {
  const { home, folder, write } = installation(t);
  write(
    "project.yaml",
    file(1)
      .replace("passthrough: false", "passthrough: true")
      .replace("criticalPaths: []", "criticalPaths: [infra/**]"),
  );
  const inherited = " registry.npmjs.org, , packages.example.org ";
  const single = readProjects(home, defaults, inherited);
  assert.deepEqual(
    single.projects.map(({ label, allowedHosts }) => [label, allowedHosts]),
    [["factory", ["registry.npmjs.org", "packages.example.org"]]],
  );
  assert.deepEqual(
    single.projects.map(({ approvalCode, passthrough, criticalPaths }) => [approvalCode, passthrough, criticalPaths]),
    [[false, true, ["infra/**"]]],
  );
  assert.deepEqual(single.notices, []);
  assert.throws(() => readProjects(home, defaults, "https://hidden.example"), {
    message: /project\.yaml: FACTORY_ALLOWED_HOSTS contains an invalid hostname\.$/,
  });

  mkdirSync(folder, { mode: 0o700 });
  write("projects/zebra.yaml", file(3));
  write("projects/notes.txt", "ignored");
  write("projects/ant.yaml", `${file(2)}\nallowedHosts: [docs.example.org]\n`);
  write("project.yaml", `${file(1)}\nallowedHosts: []\n`);
  const result = readProjects(home, defaults, "invalid legacy list");
  assert.deepEqual(
    result.projects.map(({ label, allowedHosts }) => [label, allowedHosts]),
    [
      ["factory", []],
      ["ant", ["docs.example.org"]],
      ["zebra", []],
    ],
  );
  assert.deepEqual(result.notices, []);
});

test("status permission names one project's tracker and only teams the project can read", (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  write("project.yaml", file(1));
  const second = (teams: string) => write("projects/second.yaml", `${file(2)}\ntrackerStatusTeamIds: ${teams}\n`);
  second("[team2]");
  const permissions = readProjects(home, defaults).projects.flatMap(({ project, ...launch }) => {
    const { projectId, profileId, profiles } = project;
    const programs = plan(
      places(home),
      { database: "db", postgresPort: 1, temporalPort: 2, passwords: {} },
      {
        project: { ...launch, projectId, profileId, profiles },
        build: "build",
        apiEnv: { FACTORY_CLAUDE_PROGRAM: "/program", FACTORY_LINEAR_PLUGIN: "/plugin" },
        dockerSocket: "/socket",
        image: "image",
        scanner: "/scanner",
      },
      { FACTORY_TRACKER_STATUS: "must not inherit" },
      { stackRuns: true, token: "owner", boardToken: "board" },
    );
    return programs.flatMap(({ name, env, stopWithinMs }) => {
      if (!env.FACTORY_TRACKER_STATUS) return [];
      assert.equal(name, "API");
      const entries: unknown = JSON.parse(env.FACTORY_TRACKER_STATUS);
      if (Array.isArray(entries) && entries.length) assert.ok(stopWithinMs && stopWithinMs > 120_000);
      return [entries];
    });
  });
  assert.deepEqual(permissions, [
    [],
    [
      {
        projectId: "11111111-aaaa-4111-8111-111111111112",
        connectorInstanceId: "linear:agent:org:address",
        teamIds: ["team2"],
      },
    ],
  ]);
  for (const teams of ["team2", "[team1]", "[team2, team2]", "[true]"]) {
    second(teams);
    assert.throws(() => readProjects(home, defaults), /invalid_tracker_status_teams/);
  }
});

test("named files alone can share a profile and use the same team ID in different organizations", (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  write("projects/one.yaml", file(1));
  write("projects/two.yaml", file(2).replace("team2", "team1").replace("org:address", "other-org:address"));
  const { projects, notices } = readProjects(home, defaults, "invalid legacy list");
  assert.deepEqual(
    projects.map(({ label, project, allowedHosts }) => [label, project.profileId, allowedHosts]),
    [
      ["one", "main", []],
      ["two", "main", []],
    ],
  );
  assert.deepEqual(notices, []);
});

for (const [description, field, second] of [
  ["UUID", "projectId", file(2).replace("111111111112", "111111111111")],
  ["repository", "configuration.repos", file(2).replaceAll(":octo\n", ":other\n").replace("octo:repo2", "Octo:Repo1")],
  ["team", "allowedTeamIds", file(2).replace("team2", "team1").replace("org:address", "org:new-address")],
  ["profile model", "profileId", file(2).replace("model: claude-test", "model: claude-other")],
  ["profile effort", "profileId", file(2).replace("effort: high", "effort: low")],
  ["derived review profile", "profileId", file(2).replace("profileId: main", "profileId: main-review")],
] as const) {
  test(`name both files on a ${description} conflict`, (t) => {
    const { home, folder, write } = installation(t);
    mkdirSync(folder, { mode: 0o700 });
    write("project.yaml", file(1).replace("workType: ticket_without_validation", "workType: ticket_with_review"));
    write("projects/second.yaml", second);
    assert.throws(
      () => checkConflicts(readProjects(home, defaults).projects),
      (error) =>
        error instanceof Error && ["second.yaml", "project.yaml", field].every((part) => error.message.includes(part)),
    );
  });
}

test("project discovery requires private real folders and files", (t) => {
  const { home, folder, write } = installation(t);
  const legacy = write("project.yaml", file(1));
  chmodSync(home, 0o755);
  assert.throws(() => readProjects(home, defaults), /real folder.*0700/);
  chmodSync(home, 0o700);
  chmodSync(legacy, 0o644);
  const { projects, notices } = readProjects(home, defaults);
  assert.ok(notices[0]?.includes(`chmod 600 '${legacy}'`));
  projects[0]?.checkFile();
  chmodSync(legacy, 0o666);
  assert.throws(() => readProjects(home, defaults), /project\.yaml must be a real file.*0600/);
  chmodSync(legacy, 0o600);
  mkdirSync(folder, { mode: 0o755 });
  assert.throws(() => readProjects(home, defaults), /projects must be a real folder.*0700/);
  chmodSync(folder, 0o700);
  const named = write("projects/named.yaml", file(2));
  chmodSync(named, 0o644);
  assert.throws(() => readProjects(home, defaults), /named\.yaml must be a real file.*0600/);
  chmodSync(named, 0o600);
  const link = join(folder, "link.yaml");
  symlinkSync(legacy, link);
  assert.throws(() => readProjects(home, defaults), /link\.yaml must be a real file.*0600/);
  renameSync(folder, join(home, "other"));
  symlinkSync(join(home, "other"), folder);
  assert.throws(() => readProjects(home, defaults), /projects must be a real folder.*0700/);
});

// These checks read only the files, so the file of an archived project still counts.
test("a draft checks the full set in its final position without installing a file", (t) => {
  const { home, folder, write } = installation(t);
  const legacy = write("project.yaml", file(1));
  const draft = { file: write("pending", file(2)), name: "docs" };
  const read = () => readProjects(home, defaults, "", draft);
  const refused = (code: string) =>
    assert.throws(read, (error) => projectFileProblem(error, join(folder, `${draft.name}.yaml`)) === code);
  chmodSync(legacy, 0o644);
  refused("project_files_invalid");
  chmodSync(legacy, 0o600);
  draft.name = "factory";
  refused("name_in_use");
  mkdirSync(folder, { mode: 0o700 });
  const archived = write("projects/zebra.yaml", file(3));
  draft.name = "zebra";
  refused("name_in_use");
  draft.name = "docs";
  write("pending", file(2).replace("octo:repo2", "OCTO:Repo3"));
  refused("repository_in_use");
  write("pending", file(2).replace("team2", "team3"));
  assert.throws(
    read,
    (error) =>
      error instanceof ProjectConflict &&
      error.file === archived &&
      error.earlier === join(folder, "docs.yaml") &&
      projectFileProblem(error, join(folder, `${draft.name}.yaml`)) === "team_in_use",
  );
  write("pending", file(2));
  const { projects } = read();
  assert.deepEqual(
    projects.map((p) => p.label),
    ["factory", "docs", "zebra"],
  );
  projects[1]?.checkFile();
  assert.equal(readProjects(home, defaults).projects.length, 2);
});

test("only project names can select a draft's destination", (t) => {
  const { home, write } = installation(t);
  const pending = write("pending", file(2));
  for (const name of ["../project", "Docs"]) {
    assert.throws(() => readProjects(home, defaults, "", { file: pending, name }), /Invalid project name/);
  }
});

test("conflicts between installed files are not attributed to an unrelated draft", (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  write("project.yaml", file(1));
  const draft = { file: write("pending", file(2)), name: "docs" };
  for (const conflict of [file(3).replace("octo:repo3", "octo:repo1"), file(3).replace("team3", "team1")]) {
    write("projects/zebra.yaml", conflict);
    assert.throws(
      () => readProjects(home, defaults, "", draft),
      (error) => projectFileProblem(error, join(folder, "docs.yaml")) === "project_files_invalid",
    );
  }
});

test("find answers what a chat asked for and leaves a readable refusal", async (t) => {
  const { home, write } = installation(t);
  t.mock.property(process, "env", { FACTORY_LOGIN_ROOT: home });
  const { logins } = await import("../../../apps/api/src/bindings/logins.ts");
  const { projectCommand } = await import("../../../apps/api/src/bindings/projects.ts");
  const env = { FACTORY_LOGIN_ROOT: home, FACTORY_TOKEN: (await logins.create("desk"))() };
  const owner = await logins.owner();
  assert.ok(owner);
  // The launcher works with the owner's login, and the request names the chat that made it.
  const chat = await logins.clientAuth((await logins.create("chat", undefined, undefined, true))()).authenticate();
  assert.ok(chat.ok);
  const request = {
    instanceId: owner.instanceId,
    principalScopeId: chat.value.principalScopeId,
    requestId: crypto.randomUUID(),
    repository: "octo/docs",
    linearTeam: "Docs",
    name: "docs",
    since: new Date().toISOString(),
  };
  const first = write("project.yaml", file(1));
  const projectId = crypto.randomUUID();
  const folder = join(home, "requests");
  mkdirSync(folder, { mode: 0o700 });
  const paths = requestPaths(folder, requestKey(request));
  await store(folder, request);
  let matches = [
    { key: "_OPS", name: "Ops" },
    { key: "bad key", name: "Other" },
  ];
  const find = (input: string, source: string, ...extra: string[]) =>
    projectCommand(["find", input, source, projectId, ...extra], env, {
      repository: async () => ({
        ok: true,
        hostname: "github.com",
        account: "author",
        repo: { owner: "octo", name: "docs" },
        baseBranch: "main",
        settings: {
          connector: "connector-github",
          connectorInstanceId: "github:gh:github.com:author",
          externalRepoId: "octo:docs",
          baseRef: "main",
        },
      }),
      team: async () => ({ ok: false, code: "team_not_found", matches }),
    });

  await t.test("the caller cannot supply output paths", async () => {
    await assert.rejects(find(paths.request, first, paths.draft, first), /Use project find/);
    assert.equal(readFileSync(first, "utf8"), file(1));
  });
  await t.test("neither output may replace the first file, even through a link", async () => {
    const link = join(home, "link");
    symlinkSync(paths.draft, link);
    for (const source of [paths.found, link]) {
      const target = source === link ? paths.draft : paths.found;
      writeFileSync(target, file(1));
      await assert.rejects(find(paths.request, source), /Invalid project request/);
      assert.equal(readFileSync(target, "utf8"), file(1));
    }
  });
  await t.test("another factory's request is refused", async () => {
    const other = { ...request, instanceId: "other" };
    await store(home, other);
    const paths = requestPaths(home, requestKey(other));
    await assert.rejects(find(paths.request, first), /Invalid project request/);
    assert.ok(!existsSync(paths.found));
  });
  for (const reason of ["invalid key", "too many bytes"]) {
    await t.test(reason, async () => {
      // The reply alone fits in 64 KiB. Adding the state fields takes it over.
      if (reason === "too many bytes")
        matches = Array.from({ length: 154 }, () => ({ key: "DOCS", name: "🌊".repeat(100) }));
      writeFileSync(paths.draft, "earlier draft");
      await find(paths.request, first);
      assert.ok(!existsSync(paths.draft));
      const { ok, ...problem } = JSON.parse(readFileSync(paths.found, "utf8"));
      assert.equal(ok, false);
      assert.equal(problem.code, "team_not_found");
      const state = { state: "refused", projectId, since: request.since, problem: { step: "checking", ...problem } };
      writeFileSync(paths.state, JSON.stringify(state), { mode: 0o600 });
      assert.deepEqual(readState(paths.state), state);
    });
  }
  await t.test("a folder replaced during discovery cannot redirect draft removal", async () => {
    const other = write(`${requestKey(request)}.draft.yaml`, "unrelated");
    await assert.rejects(
      projectCommand(["find", paths.request, first, projectId], env, {
        repository: async () => {
          renameSync(folder, join(home, "original"));
          symlinkSync(home, folder);
          return { ok: false, code: "repository_not_found" };
        },
      }),
    );
    assert.equal(readFileSync(other, "utf8"), "unrelated");
  });
});

test("a review draft can use the repository of an archived project", (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  write("projects/old.yaml", file(1));
  const replaces = write("project.yaml", file(2).replace("octo:repo2", "octo:repo1"));
  const draft = { file: write("review.yaml", readFileSync(replaces, "utf8")), replaces };
  assert.throws(() => readProjects(home, defaults, "", draft), ProjectConflict);
  const archived = ["11111111-aaaa-4111-8111-111111111111"];
  assert.equal(readProjects(home, defaults, "", { ...draft, archived }).projects.length, 2);
});

test("project discovery names an unknown code host or bad repository IDs", (t) => {
  const { home, folder, write } = installation(t);
  mkdirSync(folder, { mode: 0o700 });
  const unused = `    - port: code-host
      connector: connector-other
      slot: extra
      requiredCapabilities: []
      connectorInstanceId: other:extra
      enrollmentGeneration: 1
      configDigest: sha256:${"0".repeat(64)}
`;
  for (const [text, sentence] of [
    [
      file(1).replace("connector-github", "connector-other"),
      "The factory has no code host with the name connector-other.",
    ],
    [
      file(1).replace("  connectors:\n", `  connectors:\n${unused}`),
      "The factory has no code host with the name connector-other.",
    ],
    [
      file(1).replace("octo:repo1", "repo1"),
      "A repository needs codeHostInstanceId github:gh:<hostname>:<account> and externalRepoId <owner>:<name>.",
    ],
  ] as const) {
    const target = write("projects/one.yaml", text);
    assert.throws(() => readProjects(home, defaults), { message: `${target}: ${sentence}` });
  }
});
