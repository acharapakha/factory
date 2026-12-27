import assert from "node:assert/strict";
import {
  chmodSync,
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
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { ProjectConflict, projectFileProblem, readProjects } from "../projects.ts";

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
      () => readProjects(home, defaults),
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

// An archived or unserved project still has a file and would block the next start.
test("a draft checks the full set in its final position without installing a file", (t) => {
  const { home, folder, write } = installation(t);
  const legacy = write("project.yaml", file(1));
  const draft = { file: write("pending", file(2)), name: "docs" };
  const read = () => readProjects(home, defaults, "", draft);
  const refused = (code: string) => assert.throws(read, (error) => projectFileProblem(error) === code);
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
      projectFileProblem(error) === "team_in_use",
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
