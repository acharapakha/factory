import { afterEach, describe, expect, it } from "bun:test";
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
import { databaseLogin } from "../../../apps/api/src/bindings/database.ts";
import { readState, requestKey, requestPaths, store } from "../../../apps/api/src/bindings/project-requests.ts";
import { projectCommand } from "../../../apps/api/src/bindings/projects.ts";
import { runnerKey } from "../../../apps/api/src/bindings/scan.ts";
import { readApprovalCode } from "../../../apps/api/src/bindings/step-up.ts";
import { deviceLogins } from "../../../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../../../packages/connectors/secrets-file/src/index.ts";
import { digestBytes } from "../../../packages/contracts/src/digest.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { additionEffects } from "../addition-effects.ts";
import {
  localProjectDefaults,
  makeSecrets,
  places,
  plan,
  prepare,
  programs,
  providerRequirements,
  readLocal,
  readProject,
  readStack,
  setProblems,
  writePrivate,
} from "../factory.ts";
import { compatible, launch } from "../launch.ts";
import { checkConflicts, ProjectConflict, projectFileProblem, readProjects } from "../projects.ts";
import { installation as installationRecord } from "../recovery.ts";
import type { Program } from "../supervisor.ts";
import { compose } from "./compose.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const { common, presets } = await loadPacks();
const defaults = machineDefaults({ image: "none", dataRoot: "/" }, { common, presets });
const example = readFileSync(new URL("../project.example.yaml", import.meta.url), "utf8");
const file = (n: number) =>
  example
    .replace(/^internet: open\n/m, "") // Model an existing file without the switch.
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", `11111111-aaaa-4111-8111-11111111111${n}`)
    .replace(/<a model[^>]*>/, "claude-test")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replace("<owner>:<repository>", `octo:repo${n}`)
    .replace("<organization ID>:<organization name>", "org:address")
    .replace("<team ID>", `team${n}`);

function installation() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "project-files-")));
  registerTestCleanup(() => rmSync(home, { recursive: true, force: true }));
  const folder = join(home, "projects");
  const write = (name: string, text: string) => {
    const path = join(home, name);
    writeFileSync(path, text, { mode: 0o600 });
    return path;
  };
  return { home, folder, write };
}

function localMachine() {
  const { home, write, folder } = installation();
  mkdirSync(folder, { mode: 0o700 });
  write("projects/a.yaml", file(1));
  write("projects/b.yaml", file(2));
  const image = `local@sha256:${"a".repeat(64)}`;
  const machine = {
    build: "build",
    image,
    apiEnv: { FACTORY_CLAUDE_PROGRAM: "/program", FACTORY_LINEAR_PLUGIN: "/plugin" },
    dockerSocket: "/socket",
    scanner: "/scan",
  };
  return { home, at: places(home), machine };
}

async function start(mode: "resume" | "start", failure = "") {
  const { home, at, machine } = localMachine();
  const { projects } = await readLocal(at, {});
  const [one, two] = projects;
  if (!one || !two) expect.unreachable();
  const states = async () =>
    new Map(
      projects.map(({ projectId }, index) => [
        projectId,
        {
          lifecycle: failure === "archive" ? ("archived" as const) : ("active" as const),
          places: 3 + index,
          openWork: index === 0,
        },
      ]),
    );
  const jobs = programs(
    at,
    readStack(JSON.stringify(compose())),
    machine,
    {},
    { stackRuns: true, token: "owner", boardToken: "" },
    projects,
  );
  const config = JSON.stringify(compose());
  const binding = installationRecord(
    at,
    config,
    {},
    { machine, projects, commit: "commit" },
    jobs.hostId,
    machine.image,
    writePrivate,
    async () => true,
    async () => [],
  );
  let contents = "";
  let full = false;
  const notices: string[] = [];
  const resume = mode === "resume";
  const result = launch(
    home,
    projects,
    jobs,
    binding,
    resume ? projects : undefined,
    (p) => p,
    (_, text) => {
      if (full) throw Error("disk full");
      contents = text;
    },
    (line) => notices.push(line),
    () => {},
    {
      managed: false,
      room: { processors: 8, memory: 14 * 2 ** 30 },
      refresh: async (open) => {
        expect(open).toEqual([one.projectId]);
        return { kept: {} };
      },
    },
    { inventory: states, directory: states },
  );
  const ready: { name: string; line: string }[] = [];
  const satOut: string[] = [];
  const steps: Program[] = [];
  for (const stage of result.programs) {
    for (const p of typeof stage === "function" ? await stage({ ready, satOut }) : [stage]) {
      steps.push(p);
      if (p.name === failure || (failure === "setup" && p.name.startsWith("project setup"))) {
        satOut.push(p.name);
        continue;
      }
      if (p.name === "recovery check" && failure === "paused") p.onLine?.(`Suspended project ${one.projectId}`);
      if (p.name.startsWith("runner")) p.onLine?.(`API confirmed program checks for ${p.project}: ok`);
      ready.push({
        name: p.name,
        line:
          "Runner ready for " +
          p.project +
          " on host " +
          (failure === "host" && p.project === one.projectId ? "wrong" : jobs.hostId),
      });
    }
  }
  return {
    result,
    home,
    at,
    steps,
    names: steps.map((p) => p.name),
    one,
    two,
    jobs,
    notices,
    state: () => JSON.parse(contents),
    disk: (value: boolean) => {
      full = value;
    },
  };
}

async function runningFactory() {
  const f = await start("resume");
  const {
    one,
    result: { added },
    jobs,
    home,
    at,
  } = f;
  const calls: string[] = [];
  const records: string[][] = [];
  const settings = { stable: true, confirmed: true, suspended: true, unused: false };
  const effects = additionEffects({
    home,
    folder: join(home, "project-requests"),
    jobs,
    added,
    read: async (draft) => (await readLocal(at, {}, draft)).projects,
    record: async (_, selected) => {
      records.push(selected.map((p) => p.projectId));
    },
    unchanged: async () => settings.stable,
    rehearse: (p) => p,
    say: () => {},
    lookup: async () =>
      new Map([
        [
          one.projectId,
          {
            lifecycle: settings.suspended ? "suspended" : "active",
            places: 4,
            claims: one.claims,
            unused: settings.unused,
          },
        ],
      ]),
    programs: {
      async start(id, pair) {
        calls.push(id);
        if (id.startsWith("control-")) return { is: "failed", reason: "lost reply" };
        const runner = pair.at(-1);
        runner?.onLine?.(`API confirmed program checks for ${id}: ok`);
        return {
          is: "ready",
          lines: [
            {
              name: "runner",
              line: `Runner ready for ${id} on host ${settings.confirmed ? jobs.hostId : "other"}`,
            },
          ],
        };
      },
      async end(id) {
        calls.push(`end ${id}`);
        return true;
      },
    },
  });
  const projectId = one.projectId;
  if (!validateProjectId(projectId)) expect.unreachable();
  const control = effects.control;
  if (!control) expect.unreachable();
  const signal = new AbortController().signal;
  const change = (variant: "suspend" | "resume", again = false, bootId: string = added.bootId) =>
    control(
      {
        projectId,
        bootId,
        variant,
        commandId: crypto.randomUUID(),
        expectedRevision: "1",
        channel: "cli",
        instanceId: "local",
      },
      "request",
      signal,
      again,
    );
  return { ...f, effects, settings, calls, records, change, signal };
}

describe("projects", () => {
  it("project discovery skips only the project that uses a broken own work type", async () => {
    const { home, folder, write } = installation();
    mkdirSync(folder, { mode: 0o700 });
    mkdirSync(join(home, "own", "work-types"), { recursive: true, mode: 0o700 });
    write("own/work-types/broken.yaml", "[");
    write("projects/broken.yaml", file(1).replace(/^workType: .*/m, "workType: broken"));
    write("projects/working.yaml", file(2));

    const { projects, notices } = readProjects(home, await localProjectDefaults(places(home)));
    expect(projects.map(({ label }) => label)).toStrictEqual(["working"]);
    expect(notices).toStrictEqual([
      `Project "broken" can't start. Own work type "broken" can't be used because the file is not valid YAML.`,
    ]);
  });

  // A compromised API must not inherit operator privileges.
  it("the API gets only its own secrets while project setup keeps the operator login", async () => {
    const { home, write } = installation();
    const at = places(home);
    makeSecrets(at);
    write("project.yaml", file(1));
    const project = readProject(at);
    if (Array.isArray(project)) expect.unreachable();
    const passwords = { factory_app: "application", factory_migrator: "operator", factory_other: "unrelated" };
    // An existing installation, including an authenticator even though merges accept a plain yes.
    mkdirSync(join(at.secrets, "postgres"), { mode: 0o700 });
    for (const [role, password] of Object.entries(passwords)) write(`secrets/postgres/${role}`, password);
    mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
    const approval = join(at.secrets, "stepup/owner");
    const enroll = (digit: string) =>
      writePrivate(
        approval,
        JSON.stringify({ version: 1, seedHex: digit.repeat(40), recoveryHashes: ["0".repeat(64)] }),
      );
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
    if (setup?.FACTORY_TOKEN !== "setup") expect.unreachable();
    expect(setup?.FACTORY_SECRETS_ROOT).toBe(at.secrets);
    expect(readFileSync(join(at.secrets, "postgres/factory_migrator"), "utf8")).toBe(passwords.factory_migrator);

    const api = programs.find(({ name }) => name === "API");
    if (!api) expect.unreachable();
    const { env } = api;
    expect(api.command).toStrictEqual([process.execPath, "apps/api/src/main.ts"]);
    const root = env.FACTORY_SECRETS_ROOT;
    if (!root) expect.unreachable();
    const files = () => readdirSync(root, { recursive: true }).sort();
    const allowed = ["postgres", "postgres/factory_app", "runner", "runner/key"];
    expect(files()).toStrictEqual(allowed);
    expect(env).toStrictEqual({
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
    expect((await databaseLogin(env)).password.revealText()).toBe(passwords.factory_app);
    if (!((await runnerKey(env)) === readFileSync(join(at.runner, "key"), "utf8"))) expect.unreachable();
    if ((await readApprovalCode(env))?.seed[0] !== 0x11) expect.unreachable();
    // Before the first setup there is not even the folder.
    expect(await readApprovalCode({ FACTORY_STEPUP_FILE: join(home, "none/owner") })).toBe(null);
    enroll("2");
    if ((await readApprovalCode(env))?.seed[0] !== 0x22) expect.unreachable();

    // A start interrupted with one file missing and the old key still in place.
    rmSync(join(root, "postgres/factory_app"));
    prepare(at, stack);
    expect(files()).toStrictEqual(allowed);
    expect((await databaseLogin(env)).password.revealText()).toBe(passwords.factory_app);
    if (!((await runnerKey(env)) === readFileSync(join(at.runner, "key"), "utf8"))) expect.unreachable();
  });

  // Rotated credentials must not remain accessible through an old path.
  it("a stale credential or a link into the operator folder stops the start", () => {
    const { home, write } = installation();
    const at = places(home);
    makeSecrets(at);
    const start = () => prepare(at, { passwords: { factory_app: "application", factory_migrator: "operator" } });
    start();
    const folder = join(home, "api-secrets/postgres");
    // The Finder leaves one of these in each folder that it shows.
    for (const shown of ["api-secrets", "api-secrets/postgres"]) write(`${shown}/.DS_Store`, "");
    start();
    const extra = write("api-secrets/postgres/old", "unrelated");
    expect(start).toThrow(/Unexpected entry .*postgres\/old/);
    rmSync(extra);
    renameSync(folder, join(home, "previous"));
    symlinkSync(join(at.secrets, "postgres"), folder);
    expect(start).toThrow(/real folder/);
    expect(readFileSync(join(at.secrets, "postgres/factory_app"), "utf8")).toBe("application");
  });

  // Legacy compatibility must not expand the network policy of a new project.
  it("only the legacy file with an absent list inherits hosts", () => {
    const { home, folder, write } = installation();
    write(
      "project.yaml",
      file(1)
        .replace("passthrough: false", "passthrough: true")
        .replace("criticalPaths: []", "criticalPaths: [infra/**]"),
    );
    const inherited = " registry.npmjs.org, , packages.example.org ";
    const single = readProjects(home, defaults, inherited);
    expect(single.projects.map(({ label, allowedHosts }) => [label, allowedHosts])).toStrictEqual([
      ["factory", ["registry.npmjs.org", "packages.example.org"]],
    ]);
    expect(
      single.projects.map(({ approvalCode, passthrough, criticalPaths }) => [approvalCode, passthrough, criticalPaths]),
    ).toStrictEqual([[false, true, ["infra/**"]]]);
    expect(single.notices).toStrictEqual([]);
    expect(() => readProjects(home, defaults, "https://hidden.example")).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(/project\.yaml: FACTORY_ALLOWED_HOSTS contains an invalid hostname\.$/),
      }),
    );

    mkdirSync(folder, { mode: 0o700 });
    write("projects/zebra.yaml", file(3));
    write("projects/notes.txt", "ignored");
    write("projects/ant.yaml", `${file(2)}\nallowedHosts: [docs.example.org]\n`);
    write("project.yaml", `${file(1)}\nallowedHosts: []\n`);
    const result = readProjects(home, defaults, "invalid legacy list");
    expect(result.projects.map(({ label, allowedHosts }) => [label, allowedHosts])).toStrictEqual([
      ["factory", []],
      ["ant", ["docs.example.org"]],
      ["zebra", []],
    ]);
    expect(result.notices).toStrictEqual([]);
  });

  it("only open ignores the host list and the legacy fallback", () => {
    const { home, write } = installation();
    const settings = `${file(1)}\nallowedHosts: [docs.example.org]\n`;
    const path = write("project.yaml", settings);
    const [listed] = readProjects(home, defaults).projects;
    if (!listed) expect.unreachable();
    expect(readFileSync(path, "utf8")).toBe(settings);
    expect(listed.allowedHosts).toStrictEqual(["docs.example.org"]);
    write("project.yaml", `${settings}internet: open\n`);
    listed.checkFile(true);
    const opened = readProjects(home, defaults, "legacy.example.org");
    expect(opened.projects[0]?.allowedHosts).toStrictEqual([]);
    expect(opened.notices).toStrictEqual([expect.stringMatching(/allowedHosts.*internet: open/)]);
    write("project.yaml", `${file(1)}\ninternet: open\n`);
    expect(readProjects(home, defaults, "legacy.example.org").projects[0]?.allowedHosts).toStrictEqual([]);
    write("project.yaml", `${settings}internet: listed\n`);
    expect(readProjects(home, defaults).projects[0]?.allowedHosts).toStrictEqual(["docs.example.org"]);
    write("project.yaml", `${settings}internet: all\n`);
    expect(() => readProjects(home, defaults)).toThrow(/internet must be open or listed/);
    expect(readProject(places(home))).toEqual([expect.stringMatching(/internet must be open or listed/)]);
    expect(() => listed.checkFile(true)).toThrow();
  });

  // A status grant must not expose unrelated projects.
  it("status permission names one project's tracker and only teams the project can read", () => {
    const { home, folder, write } = installation();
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
        if (name !== "API") expect.unreachable();
        const entries: unknown = JSON.parse(env.FACTORY_TRACKER_STATUS);
        if (Array.isArray(entries) && entries.length)
          if (!(stopWithinMs && stopWithinMs > 120_000)) expect.unreachable();
        return [entries];
      });
    });
    expect(permissions).toStrictEqual([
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
      expect(() => readProjects(home, defaults)).toThrow(/invalid_tracker_status_teams/);
    }
  });

  // Projects that share settings still need separate ownership of resources.
  it("named files alone can share a profile and use the same team ID in different organizations", () => {
    const { home, folder, write } = installation();
    mkdirSync(folder, { mode: 0o700 });
    write("projects/one.yaml", file(1));
    write("projects/two.yaml", file(2).replace("team2", "team1").replace("org:address", "other-org:address"));
    const { projects, notices } = readProjects(home, defaults, "invalid legacy list");
    expect(projects.map(({ label, project, allowedHosts }) => [label, project.profileId, allowedHosts])).toStrictEqual([
      ["one", "main", []],
      ["two", "main", []],
    ]);
    expect(notices).toStrictEqual([]);
  });

  for (const [description, field, second] of [
    ["UUID", "projectId", file(2).replace("111111111112", "111111111111")],
    [
      "repository",
      "configuration.repos",
      file(2).replaceAll(":octo\n", ":other\n").replace("octo:repo2", "Octo:Repo1"),
    ],
    ["team", "allowedTeamIds", file(2).replace("team2", "team1").replace("org:address", "org:new-address")],
    ["profile model", "profileId", file(2).replace("model: claude-test", "model: claude-other")],
    ["profile effort", "profileId", file(2).replace("effort: high", "effort: low")],
    ["derived review profile", "profileId", file(2).replace("profileId: main", "profileId: main-review")],
  ] as const) {
    it(`name both files on a ${description} conflict`, () => {
      const { home, folder, write } = installation();
      mkdirSync(folder, { mode: 0o700 });
      write("project.yaml", file(1).replace("workType: ticket_without_validation", "workType: ticket_with_review"));
      write("projects/second.yaml", second);
      expect(() => checkConflicts(readProjects(home, defaults).projects)).toThrow(
        expect.toSatisfy(
          (error) =>
            error instanceof Error &&
            ["second.yaml", "project.yaml", field].every((part) => error.message.includes(part)),
        ),
      );
    });
  }

  // An untrusted project file could redirect work or credentials.
  it("project discovery requires private real folders and files", () => {
    const { home, folder, write } = installation();
    const legacy = write("project.yaml", file(1));
    chmodSync(home, 0o755);
    expect(() => readProjects(home, defaults)).toThrow(/real folder.*0700/);
    chmodSync(home, 0o700);
    chmodSync(legacy, 0o644);
    const { projects, notices } = readProjects(home, defaults);
    if (!notices[0]?.includes(`chmod 600 '${legacy}'`)) expect.unreachable();
    projects[0]?.checkFile();
    chmodSync(legacy, 0o666);
    expect(() => readProjects(home, defaults)).toThrow(/project\.yaml must be a real file.*0600/);
    chmodSync(legacy, 0o600);
    mkdirSync(folder, { mode: 0o755 });
    expect(() => readProjects(home, defaults)).toThrow(/projects must be a real folder.*0700/);
    chmodSync(folder, 0o700);
    const named = write("projects/named.yaml", file(2));
    chmodSync(named, 0o644);
    expect(() => readProjects(home, defaults)).toThrow(/named\.yaml must be a real file.*0600/);
    chmodSync(named, 0o600);
    const link = join(folder, "link.yaml");
    symlinkSync(legacy, link);
    expect(() => readProjects(home, defaults)).toThrow(/link\.yaml must be a real file.*0600/);
    renameSync(folder, join(home, "other"));
    symlinkSync(join(home, "other"), folder);
    expect(() => readProjects(home, defaults)).toThrow(/projects must be a real folder.*0700/);
  });

  // These checks read only the files, so the file of an archived project still counts.
  it("a draft checks the full set in its final position without installing a file", () => {
    const { home, folder, write } = installation();
    const legacy = write("project.yaml", file(1));
    const draft = { file: write("pending", file(2)), name: "docs" };
    const read = () => readProjects(home, defaults, "", draft);
    const refused = (code: string) =>
      expect(read).toThrow(
        expect.toSatisfy((error) => projectFileProblem(error, join(folder, `${draft.name}.yaml`)) === code),
      );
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
    expect(read).toThrow(
      expect.toSatisfy(
        (error) =>
          error instanceof ProjectConflict &&
          error.file === archived &&
          error.earlier === join(folder, "docs.yaml") &&
          projectFileProblem(error, join(folder, `${draft.name}.yaml`)) === "team_in_use",
      ),
    );
    write("pending", file(2));
    const { projects } = read();
    expect(projects.map((p) => p.label)).toStrictEqual(["factory", "docs", "zebra"]);
    projects[1]?.checkFile();
    if (readProjects(home, defaults).projects.length !== 2) expect.unreachable();
  });

  // A draft name must not let a caller select an arbitrary file.
  it("only project names can select a draft's destination", () => {
    const { home, write } = installation();
    const pending = write("pending", file(2));
    for (const name of ["../project", "Docs"]) {
      expect(() => readProjects(home, defaults, "", { file: pending, name })).toThrow(/Invalid project name/);
    }
  });

  // An unrelated draft cannot fix a conflict in the installation.
  it("conflicts between installed files are not attributed to an unrelated draft", () => {
    const { home, folder, write } = installation();
    mkdirSync(folder, { mode: 0o700 });
    write("project.yaml", file(1));
    const draft = { file: write("pending", file(2)), name: "docs" };
    for (const conflict of [file(3).replace("octo:repo3", "octo:repo1"), file(3).replace("team3", "team1")]) {
      write("projects/zebra.yaml", conflict);
      expect(() => readProjects(home, defaults, "", draft)).toThrow(
        expect.toSatisfy((error) => projectFileProblem(error, join(folder, "docs.yaml")) === "project_files_invalid"),
      );
    }
  });

  // The request belongs to the chat even when discovery uses the owner's login.
  it("find answers what a chat asked for and leaves a readable refusal", async () => {
    const { home, write } = installation();
    const logins = deviceLogins(home, fileSecretStore);

    const env = { FACTORY_LOGIN_ROOT: home, FACTORY_TOKEN: (await logins.create("desk"))() };
    const owner = await logins.owner();
    if (!owner) expect.unreachable();
    // The launcher works with the owner's login, and the request names the chat that made it.
    const chat = await logins.clientAuth((await logins.create("chat", undefined, undefined, true))()).authenticate();
    if (!chat.ok) expect.unreachable();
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

    await (async () => {
      await expect(find(paths.request, first, paths.draft, first)).rejects.toThrow(/Use project find/);
      expect(readFileSync(first, "utf8")).toBe(file(1));
    })();
    await (async () => {
      const link = join(home, "link");
      symlinkSync(paths.draft, link);
      for (const source of [paths.found, link]) {
        const target = source === link ? paths.draft : paths.found;
        writeFileSync(target, file(1));
        await expect(find(paths.request, source)).rejects.toThrow(/Invalid project request/);
        expect(readFileSync(target, "utf8")).toBe(file(1));
      }
    })();
    await (async () => {
      const other = { ...request, instanceId: "other" };
      await store(home, other);
      const paths = requestPaths(home, requestKey(other));
      await expect(find(paths.request, first)).rejects.toThrow(/Invalid project request/);
      if (existsSync(paths.found)) expect.unreachable();
    })();
    for (const reason of ["invalid key", "too many bytes"]) {
      await (async () => {
        // The reply alone fits in 64 KiB. Adding the state fields takes it over.
        if (reason === "too many bytes")
          matches = Array.from({ length: 154 }, () => ({ key: "DOCS", name: "🌊".repeat(100) }));
        writeFileSync(paths.draft, "earlier draft");
        await find(paths.request, first);
        if (existsSync(paths.draft)) expect.unreachable();
        const { ok, ...problem } = JSON.parse(readFileSync(paths.found, "utf8"));
        if (ok !== false) expect.unreachable();
        if (problem.code !== "team_not_found") expect.unreachable();
        const state = { state: "refused", projectId, since: request.since, problem: { step: "checking", ...problem } };
        writeFileSync(paths.state, JSON.stringify(state), { mode: 0o600 });
        expect<unknown>(readState(paths.state)).toStrictEqual(state);
      })();
    }
    await (async () => {
      const other = write(`${requestKey(request)}.draft.yaml`, "unrelated");
      await expect(
        projectCommand(["find", paths.request, first, projectId], env, {
          repository: async () => {
            renameSync(folder, join(home, "original"));
            symlinkSync(home, folder);
            return { ok: false, code: "repository_not_found" };
          },
        }),
      ).rejects.toThrow();
      expect(readFileSync(other, "utf8")).toBe("unrelated");
    })();
  });

  // A review may need the same repository without taking over its tickets.
  it("a review draft can use the repository of an archived project", () => {
    const { home, folder, write } = installation();
    mkdirSync(folder, { mode: 0o700 });
    write("projects/old.yaml", file(1));
    const replaces = write("project.yaml", file(2).replace("octo:repo2", "octo:repo1"));
    const draft = { file: write("review.yaml", readFileSync(replaces, "utf8")), replaces };
    expect(() => readProjects(home, defaults, "", draft)).toThrow(ProjectConflict);
    const archived = ["11111111-aaaa-4111-8111-111111111111"];
    if (readProjects(home, defaults, "", { ...draft, archived }).projects.length !== 2) expect.unreachable();
  });

  // An unknown option must not silently change a discovery request.
  it("project discovery names an unknown code host or bad repository IDs", () => {
    const { home, folder, write } = installation();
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
      expect(() => readProjects(home, defaults)).toThrow(
        expect.objectContaining({ message: `${target}: ${sentence}` }),
      );
    }
  });

  // Two projects must never disagree about who can approve a merge on the same machine.
  it("approval codes are shared and only one project may delegate approval", () => {
    const { home, write } = installation();
    write("project.yaml", file(1));
    const [installed] = readProjects(home, defaults).projects;
    if (!installed) expect.unreachable();
    const { projectId, profileId, profiles } = installed.project;
    const project = { ...installed, projectId, profileId, profiles };
    const delegated = { ...project, passthrough: true };
    compatible([delegated, delegated]);
    expect(() => compatible([delegated, { ...delegated, projectId: crypto.randomUUID() }])).toThrow(/passthrough/);
    expect(() => compatible([project, { ...project, approvalCode: !project.approvalCode }])).toThrow(/approvalCode/);
  });

  // One project that can't serve must not hold back the others.
  it("a full start serves every project whose setup, worker and runner work", async () => {
    const { steps, one, two, state, notices } = await start("start");
    expect(state().ready).toEqual([one.projectId, two.projectId]);
    expect(steps.filter((p) => p.name.startsWith("project setup")).map((p) => p.env.FACTORY_AGENT_PLACES)).toEqual([
      "6",
      "6",
    ]);
    expect(steps.filter((p) => p.name.startsWith("runner")).map((p) => p.env.FACTORY_AGENT_PLACES)).toEqual(["3", "4"]);
    for (const p of [one, two]) expect(notices.join(" ")).toContain(`Project ${p.projectId}: A passed review`);
    for (const failure of ["host", `worker ${one.projectId}`, `project setup ${one.projectId}`]) {
      const { result, state } = await start("start", failure);
      expect(state().ready).toEqual([two.projectId]);
      // Its owner reads after an update that new tickets stay closed there.
      expect(result.closed()).toEqual([one.projectId]);
    }
    await expect(start("start", "setup")).rejects.toThrow("No project completed");
  });

  // A failed inspection must retain read access without dispatching any work.
  it("resume skips setup and keeps suspended or degraded projects readable", async () => {
    const live = await start("resume");
    expect(live.names.slice(0, 2)).toEqual(["recovery check", "API"]);
    expect(live.steps.filter((p) => p.name.startsWith("runner")).map((p) => p.env.FACTORY_AGENT_PLACES)).toEqual([
      "3",
      "4",
    ]);
    expect(live.steps.find((p) => p.name === "proxy")?.command).toContain("--pull=never");
    const paused = await start("resume", "paused");
    expect(paused.state().bootId).not.toBe(live.state().bootId);
    expect(paused.state().served.sort()).toEqual(live.state().served);
    expect(paused.state().ready).toEqual([live.two.projectId]);
    expect((await start("resume", "recovery check")).names).toEqual(["recovery check", "API"]);
    expect((await start("resume", "archive")).state().served).toEqual([]);
  });

  // A stop or lost runner withdraws its own grants even if publication has to be retried.
  it("late admission survives a failed write and shutdown permanently closes it", async () => {
    const {
      result: { added, onProjectFailure, clear },
      one,
      two,
      state,
      disk,
      jobs,
    } = await start("resume");
    added.pause(one.projectId);
    expect(state().ready).toEqual([two.projectId]);
    expect(added.active().map((p) => p.projectId)).toEqual([two.projectId]);
    added.resume(one.projectId);
    added.serve(one);
    const admit = (host: string) =>
      added.admit(one, { ready: [{ name: "runner", line: `Runner ready for ${one.projectId} on host ${host}` }] });
    expect(admit("other")).toBe(false);
    expect(admit(jobs.hostId)).toBe(true);
    disk(true);
    expect(added.publish).toThrow("disk full");
    disk(false);
    added.publish();
    expect(state().ready).toEqual([two.projectId, one.projectId]);
    added.hold(one.projectId);
    expect(added.release(one.projectId)).toBe(true);
    expect(onProjectFailure(two.projectId, "ended")).toBe(true);
    expect(state().ready).toEqual([one.projectId]);
    // Its programs come back while a change keeps it closed.
    added.hold(two.projectId);
    const again = { ready: [{ name: "runner", line: `Runner ready for ${two.projectId} on host ${jobs.hostId}` }] };
    expect(added.readmit(two, again)).toBe(true);
    added.publish();
    expect(state().ready).toEqual([one.projectId]);
    expect(added.release(two.projectId)).toBe(true);
    expect(state().ready).toEqual([one.projectId, two.projectId]);
    onProjectFailure(two.projectId, "ended");
    // Even the last one doesn't end the factory.
    expect(onProjectFailure(one.projectId, "ended")).toBe(true);
    clear();
    admit(jobs.hostId);
    added.publish();
    expect(state().ready).toEqual([]);
    expect(state().additions.open).toBe(false);
  });

  // A different disk, changed file or moving checkout cannot inherit a successful start.
  it("resume verifies the saved selection, checkout, project files and storage", async () => {
    const { at, machine } = localMachine();
    const { projects } = await readLocal(at, {});
    let created = "yesterday",
      stable = true;
    const bind = (config = JSON.stringify(compose())) =>
      installationRecord(
        at,
        config,
        {},
        { machine, projects, commit: "commit" },
        "host",
        machine.image,
        writePrivate,
        async () => stable,
        async () => [{ name: "data", created }],
      );
    const record = bind();
    await record.save(projects.slice(1));
    expect(await record.check(false)).toEqual(projects.slice(1));
    created = "today";
    await expect(record.check(true)).rejects.toThrow(/volumes/);
    created = "yesterday";
    stable = false;
    await expect(record.check(false)).rejects.toThrow(/changed/);
    stable = true;
    for (const service of [
      { image: "latest" },
      { network_mode: "host", image: machine.image },
      { ports: [{}], image: machine.image },
    ])
      await expect(bind(JSON.stringify({ services: { postgres: service } })).check(false)).rejects.toThrow(
        /loopback|digest/,
      );
    const first = projects[0];
    if (!first) expect.unreachable();
    writeFileSync(first.file, "changed");
    await expect(record.check(false)).rejects.toThrow(/changed/);
    await expect(bind().check(false)).rejects.toThrow(/differ/);
  });

  // An operator may have committed even when its reply is lost. A retry must only inspect the database.
  it("late control follows persisted state and records only running projects", async () => {
    const { one, two, calls, records, change, settings, state } = await runningFactory();
    await change("suspend", false, "old");
    expect(calls).toEqual([]);
    await change("suspend");
    expect(calls).toEqual([`control-${one.projectId}`, `end ${one.projectId}`]);
    expect(records).toEqual([[two.projectId]]);
    expect(state().served).toContain(one.projectId);
    expect(state().ready).toEqual([two.projectId]);
    settings.suspended = false;
    await change("resume", true);
    expect(calls.at(-1)).toBe(one.projectId);
    expect(records.at(-1)).toEqual([one.projectId, two.projectId]);
    expect(state().ready).toContain(one.projectId);
  });

  it("late control starts a stopped project after an owner edits only its network hosts", async () => {
    const { one, calls, change, settings, state } = await runningFactory();
    await change("suspend");
    const callCount = calls.length;
    const original = readFileSync(one.file, "utf8").trimEnd();
    const hostEdit = `${original}\nallowedHosts: [registry.npmjs.org]\n`;
    writeFileSync(one.file, hostEdit.replace("criticalPaths: []", 'criticalPaths: ["src/**"]'));
    settings.suspended = false;
    await change("resume");
    expect(calls).toHaveLength(callCount);

    writeFileSync(one.file, hostEdit);
    await change("resume");
    expect(calls.slice(callCount)).toEqual([`control-${one.projectId}`, one.projectId]);
    expect(state().ready).toContain(one.projectId);
  });

  // Failed publication must still stop the pair. A replacement checkout must never get the login.
  it("late control fails closed on a full disk or changed checkout", async () => {
    const { calls, one, change, settings, disk } = await runningFactory();
    settings.stable = false;
    await change("suspend");
    expect(calls).toEqual([]);
    settings.stable = true;
    disk(true);
    await expect(change("suspend")).rejects.toThrow("disk full");
    expect(calls.at(-1)).toBe(`end ${one.projectId}`);
    disk(false);
    settings.suspended = false;
    settings.confirmed = false;
    await change("resume");
    expect(calls.slice(-2)).toEqual([one.projectId, `end ${one.projectId}`]);
  });

  // A new request must respect claims from missing files and never replace a file that arrived meanwhile.
  it("late placement rechecks repository ownership and preserves concurrent edits", async () => {
    const { effects, one, signal, settings, home } = await runningFactory();
    const projectId = crypto.randomUUID();
    if (!validateProjectId(projectId)) expect.unreachable();
    const text = file(3).replace("11111111-aaaa-4111-8111-111111111113", projectId);
    const draft = join(home, "draft"),
      destination = join(home, "projects/c.yaml");
    writePrivate(draft, text);
    const work = {
      projectId,
      draft,
      destination,
      draftDigest: digestBytes(Buffer.from(text)),
      request: {
        name: "c",
        repository: "octo/repo3",
        linearTeam: "docs",
        instanceId: "local",
        requestId: projectId,
        principalScopeId: "owner",
        since: new Date().toISOString(),
      },
    };
    const place = () => effects.place(work, "commit", signal);
    writePrivate(destination, "other");
    expect(await place()).toBe("conflict");
    expect(readFileSync(destination, "utf8")).toBe("other");
    rmSync(destination);
    writePrivate(one.file, "changed");
    expect(await place()).toMatchObject({ code: "project_files_invalid" });
    writePrivate(one.file, file(1));
    settings.unused = true;
    expect(await place()).toBe("created");
    expect(await place()).toBe("matched");
  });

  // Credentials and plugins follow the tracker and model the project actually uses.
  it("provider requirements distinguish automatic, Codex-only, Linear and approval settings", async () => {
    const { home, at } = localMachine();
    const [first] = (await readLocal(at, {})).projects;
    if (!first) expect.unreachable();
    const codex = {
      ...first,
      profiles: { main: { provider: "codex", model: "model", effort: "high", modelClass: "coding" } },
    } as const;
    const plain = {
      ...codex,
      project: { ...first.project, configuration: { ...first.project.configuration, connectors: [] } },
    };
    expect(providerRequirements([plain], { PATH: home }).requirements.size).toBe(0);
    expect(providerRequirements([codex], { PATH: home }).requirements.size).toBeGreaterThan(0);
    const program = join(home, "claude");
    writeFileSync(program, "");
    expect(providerRequirements([{ ...plain, profiles: {} }], { PATH: home }).apiEnv.FACTORY_CLAUDE_PROGRAM).toBe(
      program,
    );
    expect(setProblems(at, [{ ...first, approvalCode: true }], true).join(" ")).toContain("enroll");
    expect(setProblems(at, [{ ...first, approvalCode: false }], true)).toEqual([]);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
