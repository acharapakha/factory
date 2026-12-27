import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
import { readState, requestKey, requestPaths, store } from "../../../apps/api/src/bindings/project-requests.ts";
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { places, plan } from "../factory.ts";
import { checkConflicts, ProjectConflict, projectFileProblem, readProjects } from "../projects.ts";

const { common, presets } = await loadPacks();
const defaults = machineDefaults({ image: "none", dataRoot: "/" }, { common, presets });
const example = readFileSync(new URL("../project.example.yaml", import.meta.url), "utf8");
const file = (n: number) =>
  example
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
    const { projectId, profileId, model } = project;
    const programs = plan(
      places(home),
      { database: "db", postgresPort: 1, temporalPort: 2, passwords: {} },
      {
        project: { ...launch, projectId, profileId, ...model, extraProfiles: {} },
        build: "build",
        linearPlugin: "/plugin",
        dockerSocket: "/socket",
        image: "image",
        scanner: "/scanner",
        claudeProgram: "/program",
      },
      { FACTORY_TRACKER_STATUS: "must not inherit" },
      { stackRuns: true, token: "owner", boardToken: "board" },
    );
    return programs.flatMap(({ name, env, stopWithinMs }) => {
      if (!env.FACTORY_TRACKER_STATUS) return [];
      assert.equal(name, "API");
      assert.ok(stopWithinMs && stopWithinMs > 120_000);
      const entries: unknown = JSON.parse(env.FACTORY_TRACKER_STATUS);
      return [entries];
    });
  });
  assert.deepEqual(permissions, [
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
