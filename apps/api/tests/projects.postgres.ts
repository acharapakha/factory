import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import {
  type AssemblyRequest,
  type ClientPrincipal,
  type CommandReceipt,
  type EffectProposal,
  type ProjectId,
  type SettingsValues,
  validateCommandId,
  validateContract,
  validateItemId,
  validateLaunchContent,
  validateProjectId,
  validateSessionAssembly,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, digestBytes, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { gatewayStore } from "@acharapakha/factory-features/gateway/api";
import { settleDisabledUpdates } from "@acharapakha/factory-features/intake/api";
import {
  allowQuestions,
  machineDefaults,
  modelProfiles,
  offerProjectChange,
  type PlaceWish,
  parseProjectFileWithLaunch,
  projectChangeOffered,
  QuestionRefusal,
  questionOffer,
  reviewPlace,
  SERVED_TOOLS,
  servedTools,
  serviceIdentities,
} from "@acharapakha/factory-features/projects/api";
import { promotionActivities } from "@acharapakha/factory-features/promotion/activities";
import { schedulingActivities } from "@acharapakha/factory-features/scheduling/activities";
import { type AssemblyHost, recordAssembly } from "@acharapakha/factory-features/session/activities";
import { takeSnapshot } from "@acharapakha/factory-features/settings/activities";
import { readOwnText } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import {
  bindRunToken,
  fenceAttempt,
  openRepositories,
  readActiveRelease,
  readAdmission,
  readCapacityPools,
  readItem,
  readMailbox,
  readProjectSetup,
  readRunPlace,
  readRuntimeRelease,
  readSettingsLayer,
  readTicketPlace,
  readTogether,
  recordItemTransition,
  recordRuntimeRelease,
  recordSettingsLayer,
  reserveTurn,
  revokeRuntimeRelease,
  stepUpStore,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { openDirectory, openSetupRepositories } from "@acharapakha/factory-platform-db/provision";
import { aFence, aLogicalTurn, aRelease, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { placeSources, runChange } from "../src/bindings/project-change.ts";
import { placeCommand } from "../src/bindings/project-place.ts";
import { confirmationHost } from "../src/bindings/project-proof.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { waitForApi } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

type Cleanup = () => unknown;

const root = realpathSync(mkdtempSync(join(tmpdir(), "project-setup-")));
const data = join(root, "data");
const logins = join(root, "logins");
for (const path of [data, logins]) mkdirSync(path, { mode: 0o700 });
chmodSync(root, 0o700);
const services = serviceIdentities("local");
// Stands for the installed program. Setup asks for its version and never starts a session.
const program = join(root, "claude");
writeFileSync(program, "#!/bin/sh\necho '2.0.0 (Claude Code)'\n", { mode: 0o755 });

const accountFile = join(root, "account");
writeFileSync(
  accountFile,
  "claude: first@example.invalid\ncodex: owner@example.invalid\nagy: third@example.invalid\n",
  { mode: 0o600 },
);

function rejectClose(driver: "Client" | "Pool") {
  return `
    import { ${driver} as Driver } from "pg";
    const end = Driver.prototype.end;
    Driver.prototype.end = function (...args) {
      const closing = end.apply(this, args);
      return closing?.then(() => { throw new Error("close failed"); });
    };
  `;
}

const repositoryFound = {
  ok: true,
  hostname: "github.com",
  account: "author",
  repo: { owner: "octo", name: "docs" },
  baseBranch: "trunk",
  settings: {
    connector: "connector-github",
    connectorInstanceId: "github:gh:github.com:author",
    externalRepoId: "octo:docs",
    baseRef: "trunk",
  },
};

const teamFound = {
  ok: true,
  organization: { id: "org", slug: "example" },
  team: { id: "new-team", key: "DOC", name: "Docs" },
  settings: {
    connector: "connector-linear",
    connectorInstanceId: "linear:agent:org:example",
    allowedTeamIds: ["new-team"],
  },
};

/** The real command with a stand-in for GitHub, and for Temporal unless it runs. One of them can fail or wait. */
const command = `
  import { execFileSync } from "node:child_process";
  import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
  import { once } from "node:events";
  import { linearTracker } from "./src/bindings/linear-tracker.ts";
  import { projectCommand, setupMessage } from "./src/bindings/projects.ts";
  import { askedTrackers } from "./tests/fixtures/trackers.ts";
  const { args, fail, wait, live, tracker, holds, rule, terminal, olderRelease, noSkills, packageHosts } = JSON.parse(process.argv[1]);
  if (olderRelease) {
    // Only this setup process has the earlier list of served tools.
    const { SERVED_TOOLS } = await import("@acharapakha/factory-features/projects/api");
    SERVED_TOOLS.splice(SERVED_TOOLS.indexOf("pipeline_ask"), 1);
  }
  if (terminal) {
    process.stdin.isTTY = process.stdout.isTTY = true;
    process.stdin.setRawMode = () => {};
  }
  const pause = async () => {
    process.stdout.write("waiting\\n");
    process.stdin.resume();
    await once(process.stdin, "end");
  };
  const broken = async () => { throw new Error("driver said gho_synthetic_canary"); };
  const outside = {
    async repository(repository) {
      if (repository !== "octo/docs") return broken();
      return { ...${JSON.stringify(repositoryFound)}, ...(packageHosts && { packageHosts }) };
    },
    async team(query) {
      if (query === "Other") return {ok:false, code:"team_not_found", matches:[{key:"DOC", name:"Docs"}]};
      if (query === "Many") {
        const matches = Array.from({length:250}, (_, i) => ({key:"DOC" + i, name:"\u{1f98a}".repeat(100)}));
        return {ok:false, code:"team_ambiguous", matches};
      }
      if (query === "Same") {
        return {ok:false, code:"team_ambiguous", matches:[{key:"DOC", name:"Docs"}, {key:"DOC", name:"Other"}]};
      }
      if (query !== "Docs") return broken();
      return ${JSON.stringify(teamFound)};
    },
    async copy({ repo }, branch, path) {
      if (fail === "copy") return broken();
      if (wait === "copy") await pause();
      const origin = repo.owner + "/" + repo.name + " " + branch;
      if (!["octo/widget main", "octo/wrong main"].includes(origin)) return broken();
      // As the real one does, it refuses a copy of another repository.
      if (existsSync(path) && readFileSync(path + "/origin", "utf8") !== origin) return broken();
      if (!existsSync(path)) {
        mkdirSync(path, { recursive: true, mode: 0o700 });
        const git = (...args) => execFileSync("git", ["-C", path, "-c", "user.name=A", ...args]);
        git("init", "--quiet", "--template=", "--initial-branch=main");
        writeFileSync(path + "/origin", origin);
        writeFileSync(path + "/readme", holds === "file" ? "Ask Owner@Example.invalid" : "Text");
        git("add", "readme");
        const email = holds === "author" ? "Owner@Example.invalid" : "someone@example.invalid";
        git("-c", "user.email=" + email, "commit", "--quiet", "--message=one");
      }
    },
    ...(noSkills && { skills: async () => [] }),
    mergeRule: async () => rule === "broken" ? broken() : rule,
    trackers: askedTrackers(linearTracker(process.env), tracker),
    models: async () => ({
      models: [{ id: "claude-test-2", name: "Claude Test 2", provider: "claude", efforts: ["high"] }],
      providerProblems: [],
    }),
    ...(fail === "namespace"
      ? { namespace: broken }
      : wait === "namespace"
        ? { namespace: pause }
        : live
          ? {}
          : { namespace: async () => {} }),
  };
  try {
    if (args[0] === "launcher") {
      const { runProject, places } = await import("../../deploy/local/factory.ts");
      process.exitCode = await runProject(args.slice(1), places(process.env.HOME), process.env, undefined,
        async () => [{ projectId: args[2], state: "registered", running: [] }]);
    } else console.log(await projectCommand(args, process.env, outside));
  } catch (error) {
    console.error(args[0] === "launcher" ? error.message : setupMessage(error));
    process.exitCode = 1;
  }`;
interface Conditions {
  packageHosts?: string[];
  olderRelease?: boolean;
  /** Set up as before the factory shipped any skill. */
  noSkills?: boolean;
  terminal?: boolean;
  fail?: "copy" | "namespace" | "close";
  /** What the target branch lacks on GitHub, or a read that fails. */
  rule?: string;
  wait?: "copy" | "namespace";
  /** Why the ticket tracker can't be used. */
  tracker?: string;
  /** Where the copied repository names the second account address. */
  holds?: "author" | "file";
  env?: Record<string, string>;
}
function start(args: string[], { env, ...conditions }: Conditions = {}) {
  const input = JSON.stringify({ args, live: process.env.TEMPORAL_ADDRESS !== undefined, ...conditions });
  const script = conditions.fail === "close" ? rejectClose("Pool") + command : command;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", script, input], {
    cwd: new URL("../", import.meta.url),
    env: { ...environment(), ...env },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => {
      output += text;
    });
  const ended = once(child, "close").then(([code]) => {
    for (const secret of [token, canary, password, process.env.FACTORY_MIGRATOR_PASSWORD ?? canary])
      if (output.includes(secret)) expect.unreachable("The output holds a secret");
    return { ok: code === 0, output };
  });
  return { child, ended };
}
const operator = await operatorClient();
const canary = "gho_synthetic_canary";
let token = "";

const password = process.env.FACTORY_APP_PASSWORD ?? "";
const service = {
  host: "127.0.0.1",
  port: Number(process.env.POSTGRES_PORT),
  database: process.env.PGDATABASE ?? "",
  password: { revealText: () => password },
  max: 2,
  ready: { open: true },
};
const environment = () => ({
  ...process.env,
  PGHOST: "127.0.0.1",
  PGPORT: process.env.POSTGRES_PORT,
  FACTORY_TOKEN: token,
  FACTORY_LOGIN_ROOT: logins,
  FACTORY_ACCOUNT_FILE: accountFile,
  FACTORY_DATA_ROOT: data,
  FACTORY_HOST_ID: "mac",
  FACTORY_INSTANCE_ID: "local",
  FACTORY_WORKFLOW_BUILD: "build-1",
  FACTORY_RUNNER_URL: "http://127.0.0.1:1",
  FACTORY_CLAUDE_PROGRAM: program,
  FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
});
/** One project file with its command. */
function project(name: string) {
  const projectId: string = crypto.randomUUID();
  if (!validateProjectId(projectId)) expect.unreachable();
  const file = join(root, `${name}.yaml`);
  const write = (
    settings = "project.parallelism.max_sessions: 1",
    workType = "ticket_without_validation",
    model = "claude-test-1",
  ) =>
    writeFileSync(
      file,
      `projectId: ${projectId}
provider: claude
profileId: main
model: ${model}
effort: high
workType: ${workType}
allowedTeamIds: [team]
configuration:
  configId: config
  repos:
    - repoId: repo
      codeHostInstanceId: github:gh:github.com:octo
      externalRepoId: octo:widget
      baseRef: main
  connectors: [{port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: "github:gh:github.com:octo", enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}]
  profileImports: []
settings:
  ${settings}
`,
    );
  write();
  const run = async (conditions?: Conditions) => {
    const { ok, output } = await start(["setup", file], conditions).ended;
    if (!ok) expect.unreachable(output);
    return output;
  };
  const refused = async (conditions?: Conditions) => {
    const { ok, output } = await start(["setup", file], conditions).ended;
    if (ok) expect.unreachable(output);
    return output;
  };
  return { projectId, file, write, run, refused };
}

/** Adds a ticket tracker to a project file. */
const withTracker = (file: string, reference: string, connector = "connector-linear") =>
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      "connectors: [",
      `connectors: [{port: work-source, connector: ${connector}, slot: main, requiredCapabilities: [], connectorInstanceId: "${reference}", enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}, `,
    ),
  );

const tables = [
  "projects",
  "principals",
  "project_grants",
  "project_setups",
  "settings_layers",
  "settings_snapshots",
  "policy_revisions",
  "runtime_releases",
  "active_release",
  "capacity_pools",
  "activity_results",
];
/** Runs one statement inside a project, as the login that owns the schema. */
async function within(projectId: string, text: string) {
  await operator.query("begin");
  await operator.query(`set local app.project_id='${projectId}'`);
  await operator.query(text);
  await operator.query("commit");
}
/** Every row with the transaction that wrote it last. A row that is written again gets another one. */
async function inside(projectId: string, query: string) {
  await operator.query("begin");
  await operator.query(`set local app.project_id='${projectId}'`);
  const { rows } = await operator.query(query);
  await operator.query("rollback");
  return rows;
}
async function rows(...projects: string[]) {
  const all: unknown[] = [];
  for (const scope of [...projects, "00000000-0000-4000-8000-000000000000"]) {
    await operator.query("begin");
    await operator.query(`set local app.project_id='${scope}'`);
    for (const table of tables)
      all.push([
        table,
        (await operator.query(`select xmin::text,t::text as row from public.${table} t order by 2`)).rows,
      ]);
    await operator.query("rollback");
  }
  return all;
}
async function lifecycle(projectId: string) {
  return (await operator.query("select lifecycle from public.projects where id=$1", [projectId])).rows[0]?.lifecycle;
}
async function open(who: keyof typeof services, projectId: ProjectId, instance = "local") {
  const db = openRepositories(service);
  const scope = await db.resolveScope(serviceIdentities(instance)[who], projectId);
  return { db, scope };
}

function apiEnvironment(projects: string) {
  const scanner = execFileSync(process.execPath, [
    new URL("../../../packages/platform/scan/scripts/fetch-gitleaks.ts", import.meta.url).pathname,
  ]);
  for (const name of ["runner", "postgres"]) mkdirSync(join(root, name), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "runner/key"), "k".repeat(43), { mode: 0o600 });
  writeFileSync(join(root, "postgres/factory_app"), password, { mode: 0o600 });
  return {
    ...environment(),
    FACTORY_SECRETS_ROOT: root,
    FACTORY_SCANNER: scanner.toString().trim(),
    FACTORY_API_PORT: "0",
    FACTORY_RUNNER_PORT: "0",
    FACTORY_PROJECTS: projects,
  };
}

async function pauseStart(testCleanups: Cleanup[], caller: ClientPrincipal, projectId: ProjectId, replay = false) {
  const code = `
    import { once } from "node:events";
    import { openRepositories } from "@acharapakha/factory-platform-db";
    import { intakeBindings } from "./src/bindings/intake.ts";
    import { projectSource } from "./src/bindings/project-source.ts";
    import { oneTracker } from "./tests/fixtures/trackers.ts";
    import { itemSource } from "./tests/fixtures/items-service.ts";
    const { caller, projectId } = JSON.parse(process.argv[1]);
    const { FACTORY_APP_PASSWORD, POSTGRES_PORT, PGDATABASE } = process.env;
    const db = openRepositories({
      host: "127.0.0.1", port: Number(POSTGRES_PORT), database: PGDATABASE, max: 2,
      password: { revealText: () => FACTORY_APP_PASSWORD }, ready: { open: true },
    });
    const { reader } = await itemSource(projectId);
    let reads = 0;
    let closed = 0;
    const source = await projectSource(oneTracker(({ connectorInstanceId, allowedTeamIds: [teamId] }) => ({
      async dispose() { closed++; },
      async getIssue(ref) {
        if (reads++ === 0) {
          console.log("reading");
          process.stdin.resume();
          await once(process.stdin, "end");
        }
        const { value } = await reader.getIssue(ref);
        const { state, authorship } = value;
        const own = { teamId, state: { ...state, teamId }, authorship: { ...authorship, connectorInstanceId } };
        return { ok: true, value: { ...value, ...own } };
      },
    })), db, { FACTORY_INSTANCE_ID: "local" });
    const submit = new Map(intakeBindings({ db, servingBuild: "test", source, ready: () => true })).get("SubmitIntake");
    const start = (commandId) =>
      submit(
        caller,
        { commandId, schemaId: "urn:factory:intake:SubmitIntake:1", payload: { ticketRef: "EX-1" } },
        { projectId },
      );
    console.log(JSON.stringify([await start("${replay ? "overtaken" : "early"}"), await start("${replay ? "overtaken" : "again"}"), reads, closed]));
    await db.close();
  `;
  const input = JSON.stringify({ caller, projectId });
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code, input], {
    cwd: new URL("../", import.meta.url),
    env: process.env,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  testCleanups.push(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    output += text;
  });
  await Promise.race([once(child.stdout, "data"), closed]);
  if (output !== "reading\n") expect.unreachable();
  return async () => {
    child.stdin.end();
    if ((await closed)[0] !== 0) expect.unreachable();
    return JSON.parse(output.slice("reading\n".length)) as [CommandReceipt, CommandReceipt, number, number];
  };
}

async function runnable(testCleanups: Cleanup[], type: "ticket_with_review" | "ticket_without_validation") {
  const { projectId, file, write, run, refused } = project(type);
  write(undefined, type);
  await run();
  const { db, scope } = await open("worker", projectId);
  testCleanups.push(() => db.close());
  if (!scope.ok) expect.unreachable();
  const context = scope.value;
  const setup = await readProjectSetup(context);
  const release = await readActiveRelease(context);
  if (!(setup?.ownerLayer && setup.snapshot && release)) expect.unreachable();
  // Starting the services needs these three, and nobody should type them twice.
  if (setup.setup.profileId !== "main") expect.unreachable();
  const { model, effort } = setup.snapshot.values["user.model_profiles.{id}"].main ?? {};
  expect([model, effort]).toStrictEqual(["claude-test-1", "high"]);
  const pools = await readCapacityPools(context, "main", "mac");
  expect(pools.map(({ totalSlots, provider }) => [totalSlots, provider])).toStrictEqual([[2, "claude"]]);

  // The worker uses the same pack loader.
  const { common, presets, roles, workTypes, catalogue } = await loadPacks();
  const ticket = workTypes.find(({ definition }) => definition.typeId === setup.setup.workType);
  if (!ticket) expect.unreachable();
  if (ticket.definition.typeId !== type) expect.unreachable();
  const at = new Date().toISOString();
  if (type === "ticket_with_review") {
    // Stand in for a release that explicitly serves the extra tool.
    const active = await readRuntimeRelease(context);
    const [tool] = aRelease({ tools: ["delegate"] }).manifest.tools;
    if (!(active && tool)) expect.unreachable();
    const manifest = { ...active.manifest, manifestId: "runtime-helpers", digest: digest("helpers") };
    manifest.components.push(tool);
    manifest.tools.push(tool);
    await recordRuntimeRelease(
      context,
      { workflowId: "helpers", effectSeq: 0 },
      {
        releaseId: "helpers",
        manifest,
        createdAt: at,
        compatibilityEvidenceRef: manifest.compatibilityEvidenceRefs[0] ?? expect.unreachable(),
      },
    );
  }
  const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
  const defaults = machineDefaults(
    { image: environment().FACTORY_SANDBOX_IMAGE, dataRoot: data, used: new Set() },
    { common, presets },
  );
  // As the worker does it: a service can't open the reserved project that holds the owner's settings.
  const settings = { context, machineId: "mac", workTypes: [ticket], defaults };
  const snapshot: AssemblyHost["snapshot"] = (identity, request) => takeSnapshot(settings, identity, request);

  const itemId = "item";
  if (!validateItemId(itemId)) expect.unreachable();
  const promotion = promotionActivities({ context, workTypes: [{ packId: "ticket", entry: ticket }], snapshot });
  const scheduling = schedulingActivities({
    context,
    hostId: "mac",
    packs: { roles, workTypes },
    writers: async () => undefined,
  });
  const workType = ticket.definition.typeId;
  const manifest = await promotion["releases.resolveItemManifest.v1"]({
    projectId,
    itemId,
    admissionId: "admission",
    workType,
    riskRef: "risk",
  });
  const causation = { variant: "root", correlationId: "root" } as const;
  const untrusted = { ...labels, untrusted: true, uSources: ["source"] };
  await recordItemTransition(
    context,
    { projectId, itemId, workflowId: "wi/item", effectSeq: 1, fromState: "received", toState: "running", causation },
    {
      expectedRevision: 0,
      workType,
      manifestId: manifest.manifestId,
      enter: { stageId: "implement", traversalId: "stage" },
    },
    {
      eventId: "started",
      contexts: [{ kind: "item", id: itemId }],
      labels: untrusted,
      provenance: {
        provenanceId: "source",
        sourceKind: "unknown",
        producer: services.worker,
        parentRefs: [],
        observedAt: at,
        labels: untrusted,
      },
      causation,
      servingBuild: "test",
    },
  );
  const stage = { projectId, itemId, traversalId: "stage" };
  const runtime = await promotion["releases.resolveRuntime.v1"]({
    ...stage,
    itemManifestRef: manifest.manifestId,
    workflowId: "wi/item",
    effectSeq: 2,
    trigger: { variant: "stage_entered" },
  });
  if (!(runtime.variant === "resolved")) expect.unreachable();

  const { runId, attemptId } = aFence({ runId: "run", attemptId: "attempt" });
  const fence = await fenceAttempt(
    context,
    { projectId, runId, variant: "new_attempt", attemptId, requestId: "attempt" },
    testRunRules,
  );
  const { assignmentId } = aLogicalTurn();
  const resolved = await promotion["releases.resolveRuntime.v1"]({
    ...stage,
    itemManifestRef: manifest.manifestId,
    workflowId: `run/${runId}`,
    effectSeq: 1,
    trigger: { variant: "provision_session", assignmentId, sessionId: "session" },
  });
  expect(resolved).toStrictEqual(runtime);
  const { runtimeManifestRef, selectionRevision } = runtime;
  const choice = await scheduling["scheduling.chooseProfile.v1"]({
    ...stage,
    assignmentId,
    fence,
    runtimeManifestRef,
    selectionRevision,
  });
  if (!(choice.variant === "selected")) expect.unreachable();
  if (choice.profileId !== "main") expect.unreachable();
  const slot = { projectId, runId, assignmentId, fence, requestId: "slot", profileId: choice.profileId };
  if ((await scheduling["scheduling.admit.v1"](slot)).variant !== "granted") expect.unreachable();

  const own = mkdtempSync(join(tmpdir(), "own-"));
  testCleanups.push(() => rmSync(own, { recursive: true, force: true }));
  mkdirSync(join(own, "instructions"), { recursive: true });
  writeFileSync(join(own, "instructions", "implement.md"), "Write in plain, short sentences.\n");

  const files = new Map<string, unknown>();
  const host: AssemblyHost = {
    context,
    packs: { common, roles, workTypes },
    ownText: (scope) => readOwnText(own, scope),
    catalogue,
    servedTools: SERVED_TOOLS,
    snapshot,
    workspace: async () => ({ repository: "repo", baseRevision: "a".repeat(40) }),
    reviewed: async () => undefined,
    artifacts: {
      async put(owner, bytes) {
        const digest = digestBytes(bytes);
        files.set(digest, JSON.parse(Buffer.from(bytes).toString()));
        return { ok: true, value: { projectId: owner, digest, size: bytes.byteLength } };
      },
    },
  };
  const request: AssemblyRequest = {
    ...stage,
    assignmentId,
    fence,
    runtimeManifestRef,
    selectionRevision,
    sessionId: "session",
    provider: choice.provider,
    profileId: choice.profileId,
    roleMode: "default",
    purpose: "standard",
  };
  const receipt = await recordAssembly(host).run(request);
  if ("refused" in receipt) expect.unreachable(JSON.stringify(receipt));
  const assembly = files.get(receipt.assemblyDigest);
  const content = files.get(receipt.launchContentDigest);
  if (!(validateSessionAssembly(assembly) && validateLaunchContent(content))) expect.unreachable();
  const tools = assembly.resolvedComponents.filter(({ kind }) => kind === "tool").map(({ family }) => family);
  expect<unknown>(tools.toSorted()).toStrictEqual(SERVED_TOOLS);
  expect([content.model, content.effort]).toStrictEqual(["claude-test-1", "high"]);
  expect(content.skills.map(({ skillId }) => skillId).toSorted()).toStrictEqual(["least-change", "tdd"]);
  expect(content.sandboxImageDigest).toBe(`sha256:${"b".repeat(64)}`);
  expect(content.rules).toMatch(/can't lift them\.\nWrite in plain, short sentences\.$/);
  const { values } = await snapshot(
    { workflowId: "denies", effectSeq: 0 },
    { scope: { ...stage, runId, sessionId: "session" }, applyPoint: "next_turn" },
  );
  if (type === "ticket_without_validation")
    if (!values["policy.hard_deny"].includes("skill:owner-denied")) expect.unreachable();

  await (async () => {
    const enabled: AssemblyHost = { ...host, servedTools: servedTools(true), helpers: true };
    const { runId, attemptId } = aFence({ runId: "writer", attemptId: "writing" });
    const fence = await fenceAttempt(
      context,
      { projectId, runId, attemptId, variant: "new_attempt", requestId: "writing" },
      testRunRules,
    );
    const writer = { ...request, fence, sessionId: "writer" };
    if (type === "ticket_without_validation") {
      const result = await recordAssembly(enabled).run(writer);
      if ("refused" in result) expect.unreachable();
      const saved = files.get(result.assemblyDigest);
      if (!validateSessionAssembly(saved)) expect.unreachable();
      if (saved.resolvedComponents.some(({ family }) => family === "delegate")) expect.unreachable();
      return;
    }
    await expect(recordAssembly(enabled).run(writer)).rejects.toThrow(/cannot run delegation helpers/);
    const result = await recordAssembly({ ...enabled, delegationRole: async () => "writer" }).run(writer);
    if ("refused" in result) expect.unreachable();
    const tokenHash = digestBytes(randomBytes(32));
    const binding = { projectId, fence, tokenHash, assemblyDigest: result.assemblyDigest };
    await bindRunToken(context, binding, new Date(Date.now() + 60_000).toISOString());
    const logicalTurn = await reserveTurn(context, { projectId, fence, assignmentId, requestId: "turn" }, testRunRules);
    const gateway = gatewayStore({ db, principal: services.gateway, servingBuild: "test" });
    const signal = new AbortController().signal;
    const admitted = await gateway.admit(tokenHash, signal);
    if (!admitted.ok) expect.unreachable();
    const { delegate } = gateway.handlers;
    if (!delegate) expect.unreachable();
    const plan = { parts: [{ objective: "Check the parser", paths: ["src"] }] };
    const first = await delegate(admitted.value, plan, signal);
    if (!first.ok) expect.unreachable();
    if (first.value.disposition !== "staged") expect.unreachable();
    expect(first.value.next).toMatch(/Commit.*end your turn.*writer/);
    expect(await delegate(admitted.value, plan, signal)).toStrictEqual(first);
    expect(await delegate(admitted.value, { ...plan, requestHandle: "another" }, signal)).toStrictEqual({
      ok: false,
      error: "IDEMPOTENCY_CONFLICT",
    });
    const { staged } = await readMailbox(context, { logicalTurn, fence });
    expect(staged.map((s) => s.requestIdentity)).toStrictEqual([first.value.requestIdentity]);
    expect(await readTogether(context, (read) => read.delegation(runId))).toBe(null);
  })();

  if (type === "ticket_with_review") return;
  // Claude updates itself. The owner must still see and cancel the open ticket, so setup says what changed and goes on.
  await within(
    projectId,
    `insert into public.admission_policy (project_id, mode, max_open, revision, draining)
    values ('${projectId}', 'auto', 3, 2, false)
    on conflict (project_id) do update set mode='auto', max_open=3, revision=2, draining=false`,
  );
  const admission = await readAdmission(context);
  expect(admission).toMatchObject({ mode: "auto", maxOpen: 3, draining: false });
  const kept = await rows(projectId);
  const newer = join(root, "newer-claude");
  writeFileSync(newer, "#!/bin/sh\necho '2.1.0 (Claude Code)'\n", { mode: 0o755 });
  const env = {
    FACTORY_CLAUDE_PROGRAM: newer,
    FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"c".repeat(64)}`,
  };
  const said = await run({ env });
  expect(said).toMatch(/Claude is version 2\.1\.0, and they started with 2\.0\.0/);
  expect(said).toMatch(new RegExp(`FACTORY_SANDBOX_IMAGE=example/sandbox@sha256:${"b".repeat(64)}`));
  expect(said).toMatch(/waiting for pinned dependencies/);
  const newBuild = await run({ env: { FACTORY_WORKFLOW_BUILD: "build-2" } });
  expect(newBuild).toMatch(/is active/);
  expect(newBuild).not.toMatch(/Open tickets keep|git checkout/);
  expect(await readAdmission(context)).toEqual(admission);
  write(undefined, undefined, "claude-test-3");
  expect(await run()).toMatch(/waiting for pinned dependencies[\s\S]*The model, its effort or the tools are different/);
  // A program that doesn't answer is no reason to hide the ticket either. What else changed is still told.
  const silent = await run({ env: { ...env, FACTORY_CLAUDE_PROGRAM: join(root, "missing") } });
  expect(silent).toMatch(/Claude could not confirm its version and settings, and they started with 2\.0\.0/);
  expect(silent).toMatch(/FACTORY_SANDBOX_IMAGE=/);
  expect(await run({ env: { FACTORY_CLAUDE_PROGRAM: join(root, "missing") } })).toMatch(
    /Claude could not confirm its version and settings/,
  );
  // Neither GitHub nor what a newer factory supports may come between the owner and the open ticket.
  write();
  expect(await run({ fail: "copy" })).toMatch(/is active/);
  // What the branch lacks on GitHub is only said, and a rule that can't be read doesn't stop anything either.
  expect(await run({ rule: "GitHub requires no check" })).toMatch(/is active\.[\s\S]*\nGitHub requires no check\n/);
  expect(await run({ rule: "broken" })).toMatch(
    /is active\.[\s\S]*\nIt couldn't be read whether GitHub requires checks/,
  );
  expect(await run()).not.toMatch(/GitHub requires/);
  // The line about the approval code isn't the project's, so the owner may write either value at any time.
  for (const line of ["approvalCode: false", "approvalCode: true"]) {
    write();
    appendFileSync(file, `${line}\n`);
    expect(await run()).toMatch(/is active/);
  }
  write(undefined, "retired_type");
  expect(await refused()).toMatch(/a ticket is still open/);
  write("project.parallelism.max_sessions: 2");
  expect(await refused()).toMatch(/a ticket is still open/);
  expect(await rows(projectId)).toStrictEqual(kept);
  // An open ticket can continue after the factory changes the Claude adapter version.
  write();
  await within(
    projectId,
    `update public.runtime_releases set manifest=regexp_replace(manifest::text,'claude-host-\\d+','claude-host-0','g')::jsonb`,
  );
  const updated = await run({ env: { FACTORY_WORKFLOW_BUILD: "build-2" } });
  expect(updated).toMatch(/is active/);
  expect(updated).not.toMatch(/Open tickets keep|The model/);
}

/** As the package manager installs it: a small script before the program. */
function installAgy(version: string) {
  const agy = join(root, "agy");
  const answers = [
    `--version) echo '${version}' ;;`,
    "'mcp list') echo 'No MCP servers configured.' ;;",
    "'plugin list --json') echo '[]' ;;",
  ];
  writeFileSync(`${agy}.real`, `#!/bin/sh\ncase "$*" in\n${answers.join("\n")}\nesac\n`, { mode: 0o755 });
  writeFileSync(agy, `#!/bin/bash\nexec "${agy}.real" "$@"\n`, { mode: 0o755 });
  return { FACTORY_AGY_PROGRAM: agy };
}

function installCodex(version: string, names: string[], instructions = version) {
  const codex = join(root, "codex");
  const models = names.map((slug) => ({
    slug,
    tool_mode: "code_mode_only",
    apply_patch_tool_type: null,
    base_instructions: instructions,
    experimental_supported_tools: [],
    supported_reasoning_levels: [{ effort: "high" }],
  }));
  writeFileSync(`${codex}.models`, JSON.stringify({ models }));
  writeFileSync(
    codex,
    `#!/bin/sh
case "$*" in
  --version) echo 'codex-cli ${version}' ;;
  'debug models --bundled') cat "$0.models" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  return { FACTORY_CODEX_PROGRAM: codex };
}

/** What a start hands to the setup when one provider offers one strong model. */
const pool = (id: string, model: string) =>
  modelProfiles([
    {
      id,
      models: [
        { model, effort: "high", tier: "strong", strengths: ["coding", "review"], description: "", beyondPlan: false },
      ],
    },
  ]);

const protectedPaths = "policy.protected_paths";
async function setting(
  projectId: string,
  verb: "explain" | "history",
  key = protectedPaths,
  env?: Record<string, string>,
) {
  const { ok, output } = await start(["settings", verb, projectId, key], env && { env }).ended;
  if (!ok) expect.unreachable(output);
  return JSON.parse(output);
}

function confirmation(secrets = mkdtempSync(join(root, "confirmation-"))) {
  const env = { FACTORY_SECRETS_ROOT: secrets };
  for (const dir of ["postgres", "stepup"]) mkdirSync(join(secrets, dir), { mode: 0o700 });
  const seed = randomBytes(20);
  const record = { version: 1, seedHex: seed.toString("hex"), recoveryHashes: ["b".repeat(64)] };
  if (!process.env.FACTORY_MIGRATOR_PASSWORD) expect.unreachable();
  writeFileSync(join(secrets, "postgres/factory_app"), password, { mode: 0o600 });
  writeFileSync(join(secrets, "postgres/factory_migrator"), process.env.FACTORY_MIGRATOR_PASSWORD, { mode: 0o600 });
  writeFileSync(join(secrets, "stepup/owner"), JSON.stringify(record), { mode: 0o600 });
  let last = 0;
  const code = () => {
    const counter = Buffer.alloc(8);
    last = Math.max(last + 1, Math.floor(Date.now() / 30000));
    counter.writeBigUInt64BE(BigInt(last));
    const mac = createHmac("sha1", seed).update(counter).digest();
    return String((mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
  };
  return { env, record, code };
}

// A denied change still has a diff. The owner must be able to read those bytes after restarting with no workers.
async function rejectedChange(projectId: ProjectId) {
  const change = Buffer.from("diff --git a/file b/file\n-old\n+new\n");
  const files = fsArtifactStore({ root: join(data, "artifacts") });
  if (!(await files.put(projectId, change)).ok) expect.unreachable();
  const labels = { sensitive: false, untrusted: true, sSources: [], uSources: ["ticket"] };
  const ref = {
    projectId,
    id: "change",
    kind: "diff",
    schemaId: "urn:factory:common:Ref:1",
    labels,
    provenanceRef: "ticket",
  };
  const operationKey = "ship";
  const bundle = { operationKey, labels, items: [{ variant: "diff", ref, digest: digestBytes(change) }] };
  const evidenceDigest = digest(bundle);
  const step = {
    operationKey,
    stepId: "push",
    action: "git_push",
    targetRef: { system: "git", object: "org/repo" },
    audience: digest("readers"),
    finalRepresentationDigest: digest("push"),
    evidenceDigest,
    artifactRevision: "1".repeat(40),
    conditions: [],
    maximumInvocations: 1 as const,
  };
  const approval = {
    approvalId: "rejected",
    kind: "gate" as const,
    actorRef: services.worker,
    approverEligibilityRef: "owner",
    policyRevision: "policy",
    riskTier: "T3" as const,
    evidenceRefs: [ref.id],
    evidenceDigest,
    steps: [{ ...step, stepScopeDigest: stepScopeDigest(step) }],
  };
  const scope = { ...approval, scopeDigest: approvalScopeDigest(approval) };
  await within(
    projectId,
    `insert into public.items_projection values
    ('${projectId}','finished','ticket_with_review','closed',0,'{"variant":"stable"}','manifest','[]',1,'origin'),
    ('${projectId}','refused','ticket_with_review','failed',0,'{"variant":"stable"}','manifest','[]',1,'origin');
    insert into public.approvals(project_id,approval_id,item_id,scope,binding_digest,state,bundle,opened_at,changed_at)
    values ('${projectId}','rejected','refused','${JSON.stringify(scope)}','${digest("plan")}','denied','${JSON.stringify(bundle)}',1,2)`,
  );
}

/** What the launcher needs to archive with the factory stopped. The owner gets a new authenticator each time. */
async function archiving(testCleanups: Cleanup[], projectId: ProjectId, file: string) {
  writeFileSync(join(root, "project.yaml"), `${readFileSync(file, "utf8")}approvalCode: true\n`, { mode: 0o600 });
  const secrets = join(root, "secrets");
  rmSync(secrets, { recursive: true, force: true });
  mkdirSync(secrets, { mode: 0o700 });
  const { code, env: credentials } = confirmation(secrets);
  const env = { ...credentials, HOME: root, PATH: `${root}:${process.env.PATH}`, FACTORY_PORT: "31570" };
  writeFileSync(
    join(root, "docker"),
    `#!/bin/sh
[ "$1" = ps ] && exit 0
echo '{"services":{"postgres":{"environment":{"POSTGRES_DB":"factory"},"ports":[{"published":${process.env.POSTGRES_PORT}}]},"temporal":{"ports":[{"published":7233}]},"postgres-bootstrap":{"environment":{}}}}'
`,
    { mode: 0o700 },
  );
  // An earlier test's authenticator had another seed.
  await within(
    "00000000-0000-4000-8000-000000000000",
    `delete from public.step_up_store where owner_id=(
    select principal_id from public.project_grants where target_project_id='${projectId}' and grant_kind=1)`,
  );
  /** Runs until it asks for the code. */
  const review = async (args: string[]) => {
    const run = start(args, { env, terminal: true });
    testCleanups.push(() => run.child.kill());
    const prompting = new Promise<void>((resolve) =>
      run.child.stdout.on("data", (text) => {
        if (String(text).includes("Authenticator code")) resolve();
      }),
    );
    await Promise.race([prompting, run.ended.then(({ output }) => expect.unreachable(output))]);
    return run;
  };
  return { secrets, credentials, env, code, review };
}

async function find(first: string, linearTeam = "Docs", conditions?: Conditions, access?: "open" | string[]) {
  const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
  if (!login.ok) expect.unreachable();
  const {
    actor: { instanceId },
    principalScopeId,
  } = login.value;
  const requestId = crypto.randomUUID();
  const identity = { instanceId, principalScopeId, requestId };
  const key = digest(identity).slice(7);
  const file = join(root, `${key}.request.json`);
  const request = {
    ...identity,
    name: "docs",
    repository: "octo/docs",
    linearTeam,
    since: new Date().toISOString(),
    ...(access === "open" ? { internet: "open" } : { allowedHosts: access }),
  };
  writeFileSync(file, JSON.stringify(request), { mode: 0o600 });
  const draft = join(root, `${key}.draft.yaml`);
  if (linearTeam === "Other") writeFileSync(draft, "earlier draft", { mode: 0o600 });
  const found = join(root, `${key}.found.json`);
  const projectId = crypto.randomUUID();
  const result = await start(["find", file, first, projectId], conditions).ended;
  if (!result.ok) expect.unreachable(result.output);
  if ((statSync(found).mode & 0o777) !== 0o600) expect.unreachable();
  return { draft, projectId, file: found, found: JSON.parse(readFileSync(found, "utf8")) };
}

async function readDraft(file: string) {
  if ((statSync(file).mode & 0o777) !== 0o600) expect.unreachable();
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const parsed = parseProjectFileWithLaunch(readFileSync(file, "utf8"), defaults);
  if (!parsed.ok) expect.unreachable();
  return parsed.value;
}

/** The launcher's edit of a project's file: the request, the copy of the file as it is, and what comes back. */
async function edit(first: string, change: Record<string, unknown>, ...taken: string[]) {
  const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
  if (!login.ok) expect.unreachable();
  const projectId = crypto.randomUUID();
  const { actor, principalScopeId } = login.value;
  const identity = { instanceId: actor.instanceId, principalScopeId, requestId: crypto.randomUUID() };
  const request = {
    ...identity,
    name: "docs",
    change: { projectId, ...change },
    since: new Date().toISOString(),
  };
  const path = join(root, digest(identity).slice(7));
  const [file, earlier, draft] = [`${path}.request.json`, `${path}.earlier.yaml`, `${path}.draft.yaml`];
  writeFileSync(file, JSON.stringify(request), { mode: 0o600 });
  writeFileSync(earlier, readFileSync(first), { mode: 0o600 });
  const result = await start(["edit", file, ...taken]).ended;
  if (!result.ok) expect.unreachable(result.output);
  return { draft, earlier, answer: JSON.parse(readFileSync(`${path}.found.json`, "utf8")) };
}

const questionDeny = "tool:pipeline_ask";
const hardDeny = "policy.hard_deny";

const resetCodes = (projectId: string) =>
  within(
    "00000000-0000-4000-8000-000000000000",
    `delete from public.step_up_store where owner_id=(
    select principal_id from public.project_grants where target_project_id='${projectId}' and grant_kind=1)`,
  );

describe("projects", () => {
  const testCleanups: Cleanup[] = [];
  afterEach(() => closeFixtures(testCleanups));
  beforeAll(async () => {
    token = (await deviceLogins(logins, fileSecretStore).create("desk"))();
  });

  afterAll(async () => {
    await operator.end();
    rmSync(root, { recursive: true, force: true });
  });

  // Only a complete check can let an update proceed, even if a project's file is gone.
  it("project commands distinguish idle, open work and an incomplete check", async () => {
    const { projectId, run, file } = project("inventory");
    await run();
    rmSync(file);
    // A driver can reject at shutdown even though the command already has its answer.
    const read = (verb: string, expected: number, failClose?: "Client" | "Pool") => {
      const args = failClose
        ? [
            "--input-type=module",
            "--eval",
            `${rejectClose(failClose)}
            const { main } = await import("./src/bindings/start.ts");
            process.exitCode = await main(process.argv.slice(2), process.env);
          `,
            "main",
          ]
        : ["src/main.ts"];
      const { status, stdout, stderr } = spawnSync(process.execPath, [...args, "project", verb], {
        cwd: new URL("../", import.meta.url),
        env: environment(),
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(status, stderr).toBe(expected);
      if ((expected ? stdout : stderr) !== "") expect.unreachable();
      return expected ? stderr : stdout;
    };
    expect(read("idle", 0, "Client")).toMatch(/idle.*closes nothing.*admission/);
    const { rows } = await operator.query("select version from public.projects where id=$1", [projectId]);
    const claims = { repositories: ["github.com/octo/widget"], teams: [] };
    const stored = {
      projectId,
      lifecycle: "active",
      places: 2,
      version: rows[0]?.version,
      openWork: false,
      openKinds: [],
      claims,
    };
    expect(JSON.parse(read("inventory", 0))).toStrictEqual({ projects: [stored], idle: true, openKinds: [] });

    await within(
      projectId,
      `insert into public.intakes values
    ('${projectId}','fresh','source','one',1,'ticket','task','{"disposition":"observed"}','{}',null,null,now())`,
    );
    expect(read("idle", 2, "Pool")).toMatch(/open.*intakes.*closes nothing/);
    await within(projectId, "delete from public.intakes where intake_id='fresh'");

    // A leftover plan holds no claim, but a pending step still counts even after its operation ends.
    await within(
      projectId,
      `insert into public.operations values
    ('${projectId}','old','old','digest','{}','planned','binding','{}')`,
    );
    expect(read("idle", 0)).toMatch(/idle/);
    await within(
      projectId,
      `insert into public.steps values
    ('${projectId}','old','push',0,'{}','{"tag":"abandoned","applied":"unknown"}')`,
    );
    expect(read("idle", 2)).toMatch(/open.*effects/);
    await within(projectId, "update public.operations set state='abandoned' where operation_id='old'");
    const openKinds = ["effects"];
    expect(JSON.parse(read("inventory", 0))).toStrictEqual({
      projects: [{ ...stored, openWork: true, openKinds }],
      idle: false,
      openKinds,
    });

    const grant = "update public.project_grants set state=$2 where target_project_id=$1 and grant_kind=1";
    await operator.query(grant, [projectId, 2]);
    try {
      for (const verb of ["inventory", "idle"]) expect(read(verb, 1)).toMatch(/Access .*closed/);
    } finally {
      await operator.query(grant, [projectId, 1]);
    }
  });

  // An operator repeats the command after every doubt, so a repetition must be free of effects.
  it("a second run changes nothing, and only the project's own services can read it", async () => {
    const [first, second] = [project("first"), project("second")];
    const said = await first.run();
    expect(said).toMatch(/worker and a runner that already run must be started again/);
    if (!said.includes(first.projectId)) expect.unreachable();
    const once = await rows(first.projectId);
    expect(await first.run()).toBe(said);
    expect(await rows(first.projectId)).toStrictEqual(once);
    if (!existsSync(join(data, "sources", first.projectId, "repo"))) expect.unreachable();

    await second.run({ env: { FACTORY_INSTANCE_ID: "other" } });
    for (const name of ["worker", "gateway"] as const) {
      const { db, scope } = await open(name, first.projectId);
      if (!scope.ok) expect.unreachable();
      for (const [projectId, stranger] of [
        [first.projectId, "other"],
        [second.projectId, "local"],
      ] as const) {
        const other = await open(name, projectId, stranger);
        if (other.scope.ok !== false) expect.unreachable();
        await other.db.close();
      }
      if ((await readProjectSetup(scope.value))?.setup.workType !== "ticket_without_validation") expect.unreachable();
      // The reserved project holds every project's shared settings, so no service opens it.
      if ((await db.resolveScope(services[name], "_instance")).ok !== false) expect.unreachable();
      await db.close();
    }
    await operator.query("begin");
    await operator.query(`set local app.project_id='${second.projectId}'`);
    const { rows: seen } = await operator.query("select project_id from public.project_setups");
    await operator.query("rollback");
    expect(seen).toStrictEqual([{ project_id: second.projectId }]);
    expect(readdirSync(join(data, "sources", second.projectId))).toStrictEqual(["repo"]);
  });

  // Why: a valid ID can still name no project. The runner needs answers for every project before the API says it is ready.
  it("the API names a missing runner project at startup", async () => {
    const known = project("runner");
    await known.run();
    const missing = crypto.randomUUID();
    const api = spawn(process.execPath, ["src/main.ts"], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...apiEnvironment(`${known.projectId},${missing}`),
        FACTORY_BOOT_ID: crypto.randomUUID(),
        FACTORY_READINESS_FILE: join(root, "not-yet-published"),
      },
      timeout: 30_000,
    });
    let message = "";
    api.stderr.on("data", (chunk) => {
      message += String(chunk);
    });
    api.stdout.once("data", () => api.kill());
    const [code] = await once(api, "close");
    expect(code, message).toBe(1);
    if (!message.includes(missing)) expect.unreachable(message);
  });

  // The runner reports its checks before the launcher can mark a new project ready.
  it("runner answers follow publication and still require the gateway grant", async () => {
    const { projectId, run } = project("published");
    await run();
    const added = project("added");
    await added.run();
    const code = `
    import assert from "node:assert/strict";
    import { writeFileSync } from "node:fs";
    import { liveAnswers } from "@acharapakha/factory-features/session/activities/host";
    import { operatorClient } from "@acharapakha/factory-testkit/postgres";
    import { projectReadiness } from "./src/bindings/readiness.ts";
    import { startRunnerAnswers } from "./src/bindings/runner.ts";
    import { waiting } from "./tests/fixtures/readiness.ts";
    const added = process.argv[1];
    const { FACTORY_PROJECTS: projectId, FACTORY_BOOT_ID: bootId, FACTORY_READINESS_FILE: file } = process.env;
    const publish = (served, id = bootId) =>
      writeFileSync(file, JSON.stringify({ bootId: id, served, ready: [] }), { mode: 0o600 });
    const checked = [];
    const server = await startRunnerAnswers(process.env, projectReadiness(process.env), async q => {
      checked.push(q.projectId);
      return true;
    });
    const host = id => liveAnswers({ projectId: id, key: "k".repeat(43), url: server.url });
    const ask = id => host(id).checked({ projectId: id, runnerStart: 1, sequence: 1, passed: [] });
    try {
      await assert.rejects(ask(projectId));
      publish([projectId]);
      assert.equal(await ask(projectId), true);
      assert.equal(await host(projectId).open({ projectId }), false);
      publish([projectId, added]);
      assert.equal(await ask(added), true);
      // Starting before publication must still leave room for eight simultaneous lookups.
      const operator = await operatorClient();
      try {
        await operator.query("begin");
        await operator.query("select id from public.projects where id=$1 for update", [added]);
        const reads = Promise.allSettled(Array.from({ length: 8 }, () => host(added).open({ projectId: added })));
        await waiting(operator, 8);
        await operator.query("commit");
        assert.ok((await reads).every(result => result.status === "fulfilled" && result.value === false));
      } finally {
        await operator.end();
      }
      const unknown = crypto.randomUUID();
      publish([projectId, unknown]);
      const refused = await fetch(server.url + "/host/v1/projects/" + unknown + "/checked", {
        method: "POST",
        headers: { authorization: "Bearer " + "k".repeat(43) },
        body: JSON.stringify({ projectId: unknown, runnerStart: 1, sequence: 1, passed: [] }),
      });
      assert.equal(refused.status, 409);
      assert.deepEqual(await refused.json(), { code: "scope_mismatch" });
      publish([]);
      await assert.rejects(ask(projectId));
      publish([projectId], crypto.randomUUID());
      await assert.rejects(ask(projectId));
      assert.deepEqual(checked, [projectId, added]);
    } finally {
      await server.close();
    }
  `;
    execFileSync(process.execPath, ["--input-type=module", "--eval", code, added.projectId], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...apiEnvironment(projectId),
        FACTORY_BOOT_ID: crypto.randomUUID(),
        FACTORY_READINESS_FILE: join(root, "ready"),
      },
      timeout: 30_000,
    });
  });

  // A half-made project must stay closed, say which step is missing and be finished by the same command.
  it("a failed step is named, keeps the project closed and can be repeated", async () => {
    const { projectId, run, refused } = project("failing");
    const steps: [string, Conditions][] = [
      ["temporal_route", { fail: "namespace" }],
      ["repository_copy", { fail: "copy" }],
      ["runtime_release", { env: { FACTORY_CLAUDE_PROGRAM: join(root, "missing") } }],
    ];
    for (const [step, conditions] of steps) {
      const text = await refused(conditions);
      expect(text).toMatch(new RegExp(`failed at step ${step}.*isn't open yet`));
      if (step === "runtime_release") expect(text).toMatch(/profile main.*claude --version/i);
      expect(await lifecycle(projectId)).toBe(5);
      const inventory = await start(["inventory"]).ended;
      if (!inventory.ok) expect.unreachable(inventory.output);
      expect(JSON.parse(inventory.output).projects).toContainEqual(
        expect.objectContaining({ projectId, lifecycle: "provisioning_failed", step, unused: true }),
      );
      const { db, scope } = await open("worker", projectId);
      if (scope.ok !== false) expect.unreachable();
      await db.close();
    }
    await run();
    expect(await lifecycle(projectId)).toBe(2);
    // An outage later on must not close a project that works.
    expect(await refused({ fail: "copy" })).toMatch(/repository_copy.*stays active/);
    expect(await lifecycle(projectId)).toBe(2);
    // Another instance gets access by a setup that finishes, not by one that fails.
    const env = { FACTORY_INSTANCE_ID: "later" };
    for (const [conditions, opens] of [
      [{ env, fail: "namespace" }, false],
      [{ env }, true],
    ] as const) {
      await (opens ? run(conditions) : refused(conditions));
      const { db, scope } = await open("worker", projectId, "later");
      if (scope.ok !== opens) expect.unreachable();
      await db.close();
    }
  });

  // Another project may take the repository of one that never came to life, but not of one that has worked.
  it("an interrupted setup can be given up, and one that was active before still counts", async () => {
    const { projectId, write, run, refused } = project("given-up");
    const command = async (...args: string[]) => {
      const { ok, output } = await start(args).ended;
      if (!ok) expect.unreachable(output);
      return output;
    };
    const inventory = async () => {
      const { projects }: { projects: { projectId: string; version: number }[] } = JSON.parse(
        await command("inventory"),
      );
      const found = projects.find((each) => each.projectId === projectId);
      if (!found) expect.unreachable();
      const { version: _, ...row } = found;
      return row;
    };
    await refused({ fail: "copy" });
    await operator.query("update public.projects set lifecycle=1 where id=$1", [projectId]);
    await within(projectId, "update public.project_setups set failed_step=null");
    const claims = { repositories: ["github.com/octo/widget"], teams: [] };
    const row = { projectId, openWork: false, openKinds: [], claims };
    expect<unknown>(await inventory()).toStrictEqual({ ...row, lifecycle: "provisioning" });
    for (let again = 0; again < 2; again++) {
      await command("abandon", projectId);
      expect<unknown>(await inventory()).toStrictEqual({
        ...row,
        lifecycle: "provisioning_failed",
        step: "access",
        unused: true,
      });
    }
    // The owner can still finish it.
    await run();
    await command("abandon", projectId);
    expect<unknown>(await inventory()).toStrictEqual({ ...row, lifecycle: "active", places: 2 });
    write("project.parallelism.max_sessions: 2");
    await refused({ fail: "copy" });
    expect<unknown>(await inventory()).toStrictEqual({
      ...row,
      lifecycle: "provisioning_failed",
      step: "repository_copy",
      places: 2,
    });
  });

  // A crash leaves the rows without the rest, and an impatient operator starts the command twice.
  it("a crash after the rows and two setups at once end in one project", async () => {
    const { projectId, file, run } = project("twice");
    const crashed = start(["setup", file], { wait: "namespace" });
    testCleanups.push(() => crashed.child.kill("SIGKILL"));
    await once(crashed.child.stdout, "data");
    crashed.child.kill("SIGKILL");
    await crashed.ended;
    expect(await lifecycle(projectId)).toBe(1);
    expect(existsSync(join(data, "sources", projectId))).toBe(false);
    await run();
    expect(await lifecycle(projectId)).toBe(2);
    // A project from before a service existed gets that service's grant by a repetition.
    await operator.query("delete from public.project_grants where target_project_id=$1 and grant_kind=2", [projectId]);
    await run();
    const { db, scope } = await open("gateway", projectId);
    if (!scope.ok) expect.unreachable();
    await db.close();
    const other = project("parallel");
    const slow = start(["setup", other.file], { wait: "copy" });
    testCleanups.push(() => slow.child.kill());
    await once(slow.child.stdout, "data");
    expect(await other.refused()).toMatch(/Another project setup is running/);
    slow.child.stdin.end();
    if (!(await slow.ended).ok) expect.unreachable();
    expect(await lifecycle(other.projectId)).toBe(2);
  });

  // Without its lock another setup can run beside it, so a setup that lost it must not write on.
  it("a setup that loses its lock stops before the next step", async () => {
    const { projectId, file, run } = project("unlocked");
    const slow = start(["setup", file], { wait: "copy" });
    testCleanups.push(() => slow.child.kill());
    await once(slow.child.stdout, "data");
    const { rows: ended } = await operator.query(
      "select pg_terminate_backend(pid) from pg_locks where locktype='advisory' and objid=761478834",
    );
    if (ended.length !== 1) expect.unreachable();
    slow.child.stdin.end();
    const { ok, output } = await slow.ended;
    if (ok) expect.unreachable();
    expect(output).toMatch(/lost its lock/);
    expect(await lifecycle(projectId)).toBe(1);
    await run();
  });

  // A stored protection is a promise. Only the owner's proof may end it, never an edited file and a second try.
  it("a retry keeps every stored protection, and denies what the settings add and nothing serves", async () => {
    const { projectId, run, write } = project("protected");
    write(`policy.hard_deny: [effect:git_push]
  policy.protected_paths: [secret/**]
  session.skills: [extra_skill]`);
    // The owner's and the machine's settings are part of what a run gets, wherever they were written.
    const env = { FACTORY_HOST_ID: "second-mac" };
    await run({ env });
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const { actor } = login.value;
    const setup = openSetupRepositories(service);
    const instance = await setup.resolveScope(actor, "_instance");
    if (!instance.ok) expect.unreachable();
    const additions: ["user" | "machine", string, Partial<SettingsValues>][] = [
      ["user", actor.actorId, { "session.tools": ["extra_tool"] }],
      ["machine", "second-mac", { "machine.capabilities": ["gpu"], "artifacts.root": data }],
    ];
    for (const [layer, subjectId, added] of additions) {
      const current = await readSettingsLayer(instance.value, { layer, subjectId });
      await recordSettingsLayer(
        instance.value,
        { workflowId: `test-${layer}`, effectSeq: 0 },
        {
          layer,
          subjectId,
          expectedRevision: current?.revision ?? 0,
          values: { ...current?.values, ...added },
          effectiveFrom: new Date().toISOString(),
        },
      );
    }
    await run({ env });
    // A later machine edit cannot supply the explanation of an earlier setup.
    await recordSettingsLayer(
      instance.value,
      { workflowId: "machine-edit", effectSeq: 0 },
      {
        layer: "machine",
        subjectId: "second-mac",
        expectedRevision: 1,
        values: { "machine.capabilities": ["other"] },
        effectiveFrom: new Date().toISOString(),
      },
    );
    await setup.close();
    const machine = await setting(projectId, "explain", "machine.capabilities");
    expect(machine.contributors.at(-1)).toStrictEqual({ layer: "machine", revision: 1, value: ["gpu"] });
    // The machine masks a changed host default, even from the snapshot hash and provenance.
    const masked = await setting(projectId, "explain", "artifacts.root", { FACTORY_DATA_ROOT: root });
    if (masked.status !== "cannot_reconstruct") expect.unreachable();
    if (masked.value !== data) expect.unreachable();
    if (masked.overridden !== undefined) expect.unreachable();
    const stored = async () => {
      const { db, scope } = await open("worker", projectId);
      if (!scope.ok) expect.unreachable();
      const found = await readProjectSetup(scope.value);
      await db.close();
      if (!found?.snapshot) expect.unreachable();
      return found.snapshot.values;
    };
    const first = await stored();
    for (const entry of ["effect:git_push", "skill:extra_skill", "tool:extra_tool"])
      if (!first["policy.hard_deny"].includes(entry)) expect.unreachable(entry);
    expect(first["machine.capabilities"]).toStrictEqual(["gpu"]);
    expect(first["session.skills"]).toStrictEqual([]);
    expect(first["session.tools"].filter((name) => !SERVED_TOOLS.includes(name))).toStrictEqual([]);
    // A stop before the end leaves the project in provisioning. Then a changed file is allowed.
    await operator.query("update public.projects set lifecycle=1 where id=$1", [projectId]);
    write();
    await run({ env });
    const second = await stored();
    expect(second["policy.hard_deny"]).toStrictEqual(first["policy.hard_deny"]);
    expect(second["policy.protected_paths"]).toStrictEqual(first["policy.protected_paths"]);
  });

  // Half an update would run new work with the old settings, so everything that can refuse comes before the first write.
  it("an active project refuses another slot or a revoked release and keeps every row", async () => {
    const { projectId, write, run, refused } = project("refusing");
    await run();
    const unchanged = async (expected: RegExp, conditions?: Conditions) => {
      const beforeAll = await rows(projectId);
      expect(await refused(conditions)).toMatch(expected);
      expect(await rows(projectId)).toStrictEqual(beforeAll);
    };
    write(undefined, undefined, "claude-test-2");
    await unchanged(/capacity.*stays active/, { env: { FACTORY_HOST_ID: "elsewhere" } });
    write();
    // An existing installation can grow the same pool without replacing its binding.
    await unchanged(/FACTORY_AGENT_PLACES/, { env: { FACTORY_AGENT_PLACES: "1.5" } });
    const four = { env: { FACTORY_AGENT_PLACES: "4" } };
    await run(four);
    expect(await inside(projectId, "select pool_id,total_slots from public.capacity_pools")).toStrictEqual([
      { pool_id: "main", total_slots: 4 },
    ]);
    const installed = await rows(projectId);
    await run(four);
    expect(await rows(projectId)).toStrictEqual(installed);
    await run();
    expect(await rows(projectId)).toStrictEqual(installed);
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_without_validation','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const busy = await rows(projectId);
    await run({ env: { FACTORY_AGENT_PLACES: "2" } });
    expect(await rows(projectId)).toStrictEqual(busy);
    await within(projectId, "delete from public.items_projection");
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const release = await readActiveRelease(scope.value);
    if (!release) expect.unreachable();
    await revokeRuntimeRelease(
      scope.value,
      { workflowId: "revoke", effectSeq: 0 },
      { releaseId: release.releaseId, reason: "broken", revokedAt: new Date().toISOString() },
    );
    await unchanged(/runtime_release.*revoked/);
  });

  // Setup hands out access, so it must not serve a delegated or foreign login, reopen closed access or loosen a rule.
  it("setup refuses other logins, closed identities, changed files and loosened settings", async () => {
    const { projectId, file, run, refused, write } = project("guarded");
    const store = deviceLogins(logins, fileSecretStore);
    const delegated = (await store.create("bot", "bridge"))();
    expect(await refused({ env: { FACTORY_TOKEN: delegated } })).toMatch(/not a delegated one/);
    expect(await refused({ env: { FACTORY_TOKEN: "wrong" } })).toMatch(/no valid login/);
    for (const mode of [0o770, 0o702]) {
      chmodSync(data, mode);
      expect(await refused()).toMatch(/FACTORY_DATA_ROOT must be/);
    }
    chmodSync(data, 0o700);
    write(`policy.widen.{ruleId}:
    ship:
      widen: true
      targetKey: project.ship_gate.policy
      fromBaseline: always_ask
      toValue: two_way_auto
      reason: reviewed
      citationRef: evidence`);
    expect(await refused()).toMatch(/line \d+: .*owner's proof/);
    expect(await lifecycle(projectId)).toBe(undefined);

    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "}]",
        `}, {port: secret-store, connector: connector-secrets-file, slot: main, requiredCapabilities: [], connectorInstanceId: files, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}]`,
      ),
    );
    expect(await refused()).toMatch(/line 15: configuration\.connectors.*secret-store/);

    write(undefined, "secret_incident");
    expect(await refused()).toMatch(/it requires outputs, which are not recorded yet/);
    expect(await lifecycle(projectId)).toBe(undefined);

    write();
    await run();
    await operator.query(
      "update public.project_grants set state=2,revision=revision+1 where target_project_id=$1 and grant_kind=2",
      [projectId],
    );
    expect(await refused()).toMatch(/never opens it again/);
    expect((await start(["archive", projectId]).ended).output).toMatch(/factory.ts project archive.*factory stopped/);

    const foreign = project("foreign");
    await operator.query("insert into public.principals values (sha256('other'),1,1)");
    await operator.query(
      "insert into public.project_grants values (sha256('other'),'00000000-0000-4000-8000-000000000000',1,1,1)",
    );
    expect(await foreign.refused()).toMatch(/belongs to another login/);
    expect(await lifecycle(foreign.projectId)).toBe(undefined);
    await operator.query("delete from public.project_grants where principal_id=sha256('other')");
  });

  // A new reader must see the worker's pause, and a delayed refusal must not undo a confirmed early reset.
  it("the tracker and worker share a pause across new readers and early resets", async () => {
    const { projectId, file, run } = project("quota");
    withTracker(file, "linear:agent:0b1c:example");
    await run();
    const plugin = join(root, "tickets");
    mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
    writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
    writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
    const executable = join(plugin, "stand-in");
    const calls = join(plugin, "calls");
    writeFileSync(
      executable,
      `#!/bin/sh
echo call >> "${calls}"
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected"}}'
exit 1
`,
      { mode: 0o755 },
    );
    const code = `
    import assert from "node:assert/strict";
    import { serviceIdentities } from "@acharapakha/factory-features/projects/api";
    import { openRepositories, readQuotaAccount, recordQuotaActivity } from "@acharapakha/factory-platform-db";
    import { projectSource } from "./src/bindings/project-source.ts";
    import { trackers } from "./src/bindings/trackers.ts";
    import { ticketBindings } from "./src/bindings/tickets.ts";
    import { trackerQuota } from "./src/bindings/tracker-quota.ts";
    const projectId = process.argv[1];
    const { FACTORY_APP_PASSWORD, POSTGRES_PORT, PGDATABASE } = process.env;
    const db = openRepositories({
      host: "127.0.0.1", port: Number(POSTGRES_PORT), database: PGDATABASE, max: 2,
      password: { revealText: () => FACTORY_APP_PASSWORD }, ready: { open: true },
    });
    const worker = serviceIdentities("local").worker;
    const scope = await db.resolveScope(worker, projectId);
    assert.ok(scope.ok);
    const account = { provider: "claude", providerAccountRef: "host-login" };
    const quota = trackerQuota(async () => scope.value);
    const stored = () => readQuotaAccount(scope.value, account);
    async function ask(reason = "rate_limited") {
      const source = await projectSource(trackers(process.env), db, process.env);
      const queue = new Map(ticketBindings(db, source)).get("GetTicketQueue");
      const result = await queue(worker, { refresh: "now" }, { projectId });
      assert.equal(result.failure?.reason, reason);
    }
    const now = Date.now();
    const at = (ms) => new Date(now + ms).toISOString();
    const poll = {
      ...account, observedAt: at(-1), origin: "rpc", variant: "observed", evidenceRef: "poll",
      measurementQuality: "reported", windows: [{ kind: "5h", unit: "percent", remaining: 80, limitReached: false }],
    };
    const record = (effectSeq, write) => recordQuotaActivity(scope.value,
      { workflowId: "worker", operation: "quota", input: {}, effectSeq }, async ({ area }) => ({ result: await write(area) }));
    await record(1, area => area.observe({
      ...poll, observedAt: at(-300_000), evidenceRef: "empty",
      windows: [{ kind: "5h", unit: "percent", remaining: 0, limitReached: true }],
    }));
    await record(2, area => area.retry(account, "outage", () => ({
      observedAt: at(-240_000), retryAt: at(-210_000), consecutiveFailures: 1,
    })));
    assert.deepEqual(await quota.read(), { limit: now - 270_000, outage: now - 210_000 });
    await quota.reject(now - 180_000, now + 60_000);
    await quota.reject(now - 150_000, now + 10_000);
    assert.equal((await stored()).limit.retryAt, at(60_000));
    await ask();
    await record(3, area => area.observe(poll, () => true));
    await quota.reject(now - 1000, now + 120_000);
    assert.equal((await stored()).limit.retryAt, at(-1));
    await ask();
    const { limit } = await stored();
    assert.equal(Date.parse(limit.retryAt) - Date.parse(limit.observedAt), 30_000);
    await ask();
    await db.close();
  `;
    execFileSync(process.execPath, ["--input-type=module", "--eval", code, projectId], {
      cwd: new URL("../", import.meta.url),
      env: { ...environment(), FACTORY_CLAUDE_PROGRAM: executable, FACTORY_LINEAR_PLUGIN: plugin },
      timeout: 30_000,
    });
    expect(readFileSync(calls, "utf8")).toBe("call\n");
  });

  it("a second tracker of the list is asked instead of Linear", async () => {
    const { file, run } = project("second-tracker");
    withTracker(file, "folder:docs", "connector-second");
    const output = await run();
    expect(output).toMatch(/Second was asked/);
    expect(output).not.toMatch(/Linear was asked/);
  });

  // A wrong organization or team would show only when the first ticket is started, and then the file was fixed for ever.
  it("the tracker is asked before the project opens, and a typo can be repaired until a ticket was started", async () => {
    const { projectId, file, write, run, refused } = project("tracked");
    const linear = (reference: string) => withTracker(file, reference);
    withTracker(file, "linear:agent:0b1c:example", "connector-other");
    const missing = await refused();
    expect(missing).toMatch(/no ticket tracker with the name connector-other/);
    expect(missing).not.toMatch(/was asked/);
    expect(await lifecycle(projectId)).toBe(undefined);
    write();
    linear("linear:example");
    expect(await refused()).toMatch(/linear:agent:<organization ID>:<organization name>/);
    expect(await lifecycle(projectId)).toBe(undefined);
    write();
    linear("linear:agent:0b1c:example");
    writeFileSync(file, readFileSync(file, "utf8").replace("octo:widget", "octo:wrong"));
    expect(await refused({ tracker: "forbidden" })).toMatch(/step ticket_tracker/);
    write();
    linear("linear:agent:0b1c:example");
    expect(await refused({ tracker: "forbidden" })).toMatch(/step ticket_tracker.*every team.*isn't open yet/);
    expect(await lifecycle(projectId)).toBe(5);
    expect(await run()).toMatch(/Linear was asked/);
    expect(await run({ tracker: "forbidden" })).not.toMatch(/Linear was asked/);

    write();
    linear("linear:agent:0b1c:renamed");
    expect(await refused({ tracker: "other_organization:0b1c:own" })).toMatch(
      /set connectorInstanceId to linear:agent:0b1c:own\..*isn't open yet/,
    );
    expect(await lifecycle(projectId)).toBe(5);
    await run();
    expect(await lifecycle(projectId)).toBe(2);
    const { db, scope } = await open("worker", projectId);
    if (!scope.ok) expect.unreachable();
    const stored = await readProjectSetup(scope.value);
    await db.close();
    expect(JSON.stringify(stored?.setup)).toMatch(/linear:agent:0b1c:renamed/);
  });

  // Why: an agent that is shown the address loses its ticket for good, and `git log` alone would show it to every agent.
  for (const holds of ["author", "file"] as const)
    it(`setup refuses the second account address in a repository's ${holds}`, async () => {
      const { projectId, refused } = project(`names-${holds}`);
      const text = await refused({ holds });
      expect(text).toMatch(
        /provider account address appears in this repository.*Take the address out of .*isn't open yet/,
      );
      expect(text).not.toMatch(/owner@example/i);
      expect(await lifecycle(projectId)).toBe(5);
    });

  // A refused write has no uncertain result. The real owner command can give up the operation offline.
  it("recheck settles a rejected step without a GitHub read", async () => {
    const { projectId, run } = project("recheck");
    await run();
    const fixture = <T>(path: string) => {
      const file = new URL(`../../../packages/contracts/fixtures/valid/effects/${path}.json`, import.meta.url);
      return (JSON.parse(readFileSync(file, "utf8")) as { value: T }).value;
    };
    const proposal = fixture<EffectProposal>("EffectProposal/one-step");
    proposal.scope.projectId = projectId;
    const { operationKey, inputDigest } = proposal;
    const facts = { ...fixture<object>("StepScopeFacts/merge"), operationKey, stepId: "s-1" };
    const rejected = { attempts: 3, applied: "not_applied", lastDispatchAt: 1, invocation: "released" };
    const receipt = { ...rejected, tag: "needs_owner", cause: "retry_budget_spent", stepKey: "s-1" };
    const plan = { ...proposal, tag: "needs_owner", waitingFor: "step_owner", steps: [{ stepKey: "s-1", receipt }] };
    const source = { repo: { owner: "octo", name: "widget" }, openPr: null };
    const stored = { source, attempts: [], observations: [], bindingDigest: inputDigest };
    const body = { ...stored, operationId: "old", proposal, plan, steps: [{ action: "merge", facts }] };
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item-1','task','failed',0,'{"variant":"stable"}',null,'[]',1,'origin');
    insert into public.operations values ('${projectId}','old','${operationKey}','${inputDigest}','${JSON.stringify(proposal)}','needs_owner','${inputDigest}','${JSON.stringify(body)}');
    insert into public.steps values ('${projectId}','old','s-1',0,'${JSON.stringify(facts)}','${JSON.stringify(receipt)}')`,
    );
    const result = execFileSync(process.execPath, ["deploy/local/recheck.ts", projectId, "old"], {
      cwd: new URL("../../..", import.meta.url),
      env: environment(),
      encoding: "utf8",
      timeout: 30000,
    });
    expect(result.trim()).toBe("Settled.");
  });

  // Why: a project could never get other settings or another work type after its first ticket.
  it("a project takes a changed file once its tickets have ended, but keeps its repository", async () => {
    const { projectId, file, write, run, refused } = project("changing");
    await run();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const db = openRepositories(service);
    testCleanups.push(() => db.close());
    const scope = await db.resolveScope(login.value, projectId);
    if (!scope.ok) expect.unreachable();
    const labels = { sensitive: false, untrusted: true, sSources: [], uSources: ["source"] };
    const started = await submitIntake(
      scope.value,
      {
        commandId: "start",
        operationName: "SubmitIntake",
        target: "EX-7",
        preconditions: {},
        payload: { ticketRef: "EX-7" },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: { variant: "root", correlationId: "start" },
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "id-7",
        ticket: { identifier: "EX-7", objective: { text: "text", labels } },
        workType: "ticket_without_validation",
      },
      () => ({ ok: true, value: { itemId: "item-7" } }),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
    if (started.disposition !== "applied") expect.unreachable();
    const beforeAll = await rows(projectId);
    write("project.parallelism.max_sessions: 2");
    expect(await refused()).toMatch(/ticket EX-7 is still open.*Put the earlier values back/);
    expect(await rows(projectId)).toStrictEqual(beforeAll);
    await within(
      projectId,
      `update public.outbox set state=2,attempt_count=1 where target_ref='item-7';
     insert into public.items_projection values ('${projectId}','item-7','ticket_without_validation','closed',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );

    const own = readFileSync(file, "utf8");
    writeFileSync(file, own.replace("octo:widget", "octo:wrong"));
    expect(await refused()).toMatch(/changed configuration\.repos\..*new projectId/);
    expect(await rows(projectId)).toStrictEqual(beforeAll);
    writeFileSync(file, own);
    // The copy may hold what an ended ticket began from, so a failure on the way never throws it away.
    expect(await refused({ fail: "copy" })).toMatch(/repository_copy.*isn't open yet/);
    if (!existsSync(join(data, "sources", projectId, "repo", "origin"))) expect.unreachable();
    expect(await run()).toMatch(/is active/);
    const values = (await readProjectSetup(scope.value))?.snapshot?.values;
    if (values?.["project.parallelism.max_sessions"] !== 2) expect.unreachable();

    // Why: the owner chose that their line is enough for helpers. A project with tickets behind it must take it, too,
    // and its stored settings stay as they are.
    const settings = async () => (await readProjectSetup(scope.value))?.snapshot?.snapshotHash;
    const delegates = async () =>
      (await readRuntimeRelease(scope.value))?.manifest.tools.some(({ family }) => family === "delegate");
    const hash = await settings();
    expect(await delegates()).toBe(false);
    const plain = readFileSync(file, "utf8");
    writeFileSync(file, `${plain}\nhelpers: true\n`);
    await run();
    expect([await delegates(), await settings()]).toStrictEqual([true, hash]);
    writeFileSync(file, plain);
    await run();
    expect([await delegates(), await settings()]).toStrictEqual([false, hash]);

    // Stricter is always possible. Taking it out again loosens a protection, although the file names no setting then.
    write("ci.tainted_mode: deny");
    await run();
    const strict = await rows(projectId);
    write();
    expect(await refused()).toMatch(/loosens ci\.tainted_mode\..*owner's proof/);
    write("ci.tainted_mode: deny");
    writeFileSync(file, readFileSync(file, "utf8").replace("configId: config", "configId: other"));
    expect(await refused()).toMatch(/changed configuration\.configId\./);
    expect(await rows(projectId)).toStrictEqual(strict);
  });

  // Only the launcher is a stand-in. It takes the actual request through the operator, leaving readiness stale.
  it("a stop overtakes a tracker read, refuses a ticket that started first, and a start takes what came in meanwhile", async () => {
    const { projectId, file, run } = project("suspend");
    withTracker(file, "linear:agent:0b1c:example");
    await run();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const finish = await pauseStart(testCleanups, login.value, projectId, true);
    const folder = realpathSync(mkdtempSync(join(root, "controls-")));
    const env = {
      ...apiEnvironment(projectId),
      FACTORY_PROJECT_REQUESTS: folder,
      FACTORY_BOOT_ID: crypto.randomUUID(),
      FACTORY_READINESS_FILE: join(folder, "ready"),
      OPERATOR_ROOT: process.env.FACTORY_SECRETS_ROOT,
    };
    writeFileSync(
      env.FACTORY_READINESS_FILE,
      JSON.stringify({
        bootId: env.FACTORY_BOOT_ID,
        served: [projectId],
        ready: [projectId],
        additions: { open: true },
      }),
      { mode: 0o600 },
    );
    const control = (variant: string, commandId: string, cancel = "") => {
      const code = `
      import assert from "node:assert/strict";
      import { existsSync, rmSync } from "node:fs";
      import { setTimeout as pause } from "node:timers/promises";
      import { openItems } from "./src/bindings/items.ts";
      import { unusedTracker } from "./tests/fixtures/trackers.ts";
      import { ownerLogin } from "./src/bindings/project-operator.ts";
      import { projectReadiness } from "./src/bindings/readiness.ts";
      import { projectCommand } from "./src/bindings/projects.ts";
      const env = process.env;
      const [variant, commandId, cancel] = process.argv.slice(1);
      const projectId = env.FACTORY_PROJECTS;
      const owner = await ownerLogin(env);
      const items = await openItems(env, unusedTracker, { approvalCode: true }, projectReadiness(env));
      const call = (name, body) => new Map(items.bindings).get(name)(owner, body, { projectId });
      const row = async () => (await call("ListInstanceProjects")).projects[0];
      try {
        const { revision: expectedRevision } = await row();
        assert.ok(expectedRevision);
        const send = () => call("ControlProjectLifecycle", { commandId, expectedRevision,
          schemaId: "urn:factory:projects:ProjectLifecycleCommand:1", payload: { variant } });
        const pending = send();
        const file = env.FACTORY_PROJECT_REQUESTS + "/" + projectId + ".control.json";
        while (!existsSync(file)) await pause(10);
        await projectCommand(["control", file], { ...env, FACTORY_SECRETS_ROOT: env.OPERATOR_ROOT });
        // The launcher still starts or ends the programs. The answer doesn't wait for that.
        const now = Date.now;
        const committed = now();
        Date.now = () => committed;
        const receipt = await pending.finally(() => { Date.now = now; });
        rmSync(file);
        assert.deepEqual(await send(), receipt);
        assert.equal((await call("GetAdmission")).projectId, projectId);
        if (cancel) {
          const command = { commandId: "cancel", schemaId: "urn:factory:work:CancelWork:1",
            payload: { target: { variant: "item" }, reason: "Too late" } };
          const { disposition } = await new Map(items.bindings).get("CancelWork")(owner, command, { projectId, id: cancel });
          assert.equal(disposition, "accepted");
        }
        console.log(JSON.stringify({ receipt, state: (await row()).state }));
      } finally {
        await items.close();
      }
    `;
      return JSON.parse(
        execFileSync(process.execPath, ["--input-type=module", "--eval", code, variant, commandId, cancel], {
          cwd: new URL("../", import.meta.url),
          env,
          timeout: 30_000,
          encoding: "utf8",
        }),
      );
    };
    expect(control("suspend", "pause")).toMatchObject({ state: "paused", receipt: { disposition: "applied" } });
    if ((await finish())[0].decline?.code !== "unroutable") expect.unreachable();
    // The owner may change the file while the project is stopped. Setup takes it after the start, as for any project.
    writeFileSync(file, readFileSync(file, "utf8").replace("effort: high", "effort: medium"));
    if (control("resume", "back").receipt.disposition !== "applied") expect.unreachable();
    expect(await run()).toMatch(/is active/);
    const started = await pauseStart(testCleanups, login.value, projectId);
    if ((await started())[1].disposition !== "applied") expect.unreachable();
    expect(control("suspend", "busy")).toMatchObject({
      state: "ready",
      receipt: {
        disposition: "declined",
        decline: { recovery: { recoveryRef: "open_item:EX-1" } },
      },
    });

    // Why: no worker runs while the project is stopped, so a start that waited for this delivery would never come.
    const item = "(select item_id from public.intakes where try_number is not null)";
    await within(
      projectId,
      `update public.outbox set state=2,attempt_count=1 where target_ref=${item};
     insert into public.items_projection values ('${projectId}',${item},'ticket_without_validation','closed',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const [closed] = await inside(projectId, "select item_id from public.items_projection");
    if (control("suspend", "idle", String(closed?.item_id)).receipt.disposition !== "applied") expect.unreachable();
    const waiting = () => inside(projectId, "select contract from public.outbox where state=1 and kind=1");
    expect(await waiting()).toStrictEqual([{ contract: "urn:factory:pipeline:OwnerCommand:1" }]);
    expect(control("resume", "deliver")).toMatchObject({ state: "ready", receipt: { disposition: "applied" } });
    expect((await waiting()).length, "the worker still has it to deliver").toBe(1);
  });

  // Why: the receipt is all that a client has after a lost answer. It must come once, and only for what the launcher will find.
  it("a change is taken in once, whatever was stored before the answer was lost", async () => {
    const { projectId, run } = project("changing");
    await run();
    const folder = realpathSync(mkdtempSync(join(root, "changes-")));
    const env = {
      ...apiEnvironment(projectId),
      FACTORY_PROJECT_REQUESTS: folder,
      FACTORY_BOOT_ID: crypto.randomUUID(),
      FACTORY_READINESS_FILE: join(folder, "ready"),
    };
    const { FACTORY_BOOT_ID: bootId } = env;
    const readiness = { bootId, served: [projectId], ready: [projectId], additions: { open: true } };
    writeFileSync(env.FACTORY_READINESS_FILE, JSON.stringify(readiness), { mode: 0o600 });
    type Command = [commandId: string, revision: string, payload: object, projectId?: string];
    /** Sends the commands one after the other, or all at once. Each gives its receipt, or the code of the refusal. */
    const send = (...commands: Command[]) => sendAll(false, commands);
    const sendAll = async (together: boolean, commands: Command[]) => {
      const code = `
      import { openItems } from "./src/bindings/items.ts";
      import { unusedTracker } from "./tests/fixtures/trackers.ts";
      import { ownerLogin } from "./src/bindings/project-operator.ts";
      import { projectReadiness } from "./src/bindings/readiness.ts";
      const env = process.env;
      const projectId = env.FACTORY_PROJECTS;
      const owner = await ownerLogin(env);
      const items = await openItems(env, unusedTracker, { approvalCode: true }, projectReadiness(env));
      const call = (name, body, id = projectId) => new Map(items.bindings).get(name)(owner, body, { projectId: id });
      try {
        const { together, commands } = JSON.parse(process.argv[1]);
        const answers = [];
        for (const [commandId, expectedRevision, payload, id] of commands) {
          const sent = call("ChangeProject", { commandId, expectedRevision, payload,
            schemaId: "urn:factory:projects:ChangeProjectCommand:1" }, id).catch((error) => error.code ?? String(error));
          answers.push(together ? sent : await sent);
        }
        console.log(JSON.stringify({ answers: await Promise.all(answers), rows: (await call("ListInstanceProjects")).projects }));
      } finally {
        await items.close();
      }
    `;
      const input = JSON.stringify({ together, commands });
      const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", code, input], {
        cwd: new URL("../", import.meta.url),
        env,
        timeout: 30_000,
        encoding: "utf8",
      });
      return JSON.parse(stdout);
    };
    const requests = () => readdirSync(folder).filter((name) => name.endsWith(".request.json"));
    const [first, second, third] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const change = { linearTeams: ["Docs"], effort: "low" };
    const { rows: beforeAll } = await send();
    const revision: string = beforeAll[0].revision;
    const stale = { disposition: "declined", decline: { code: "stale_revision" } };

    // Whichever of the two is answered first, a refused one may leave nothing for the launcher.
    const both = crypto.randomUUID();
    const { answers: raced } = await sendAll(true, [
      [both, "0", change],
      [both, revision, change],
    ]);
    const kept = requests();
    expect(raced.filter((answer: unknown) => answer === "IDEMPOTENCY_CONFLICT").length, JSON.stringify(raced)).toBe(1);
    expect(kept.length).toBe(raced[1].disposition === "accepted" ? 1 : 0);
    for (const file of kept) rmSync(join(folder, file));

    // Another kind of command with this ID is being stored, and nobody can see it yet.
    const taken = crypto.randomUUID();
    const other = {
      ...(raced[0].commandId ? raced[0] : raced[1]),
      commandId: taken,
      normalizedInputDigest: digest("other"),
    };
    const writer = await operatorClient();
    try {
      await writer.query("begin");
      await writer.query(`set local app.project_id='${projectId}'`);
      await writer.query(
        `insert into public.command_receipts(project_id,principal_scope_id,command_id,command_key,input_digest,receipt)
       values ($1,$2,$3,$4,decode($5,'hex'),$6)`,
        [projectId, other.principalScopeId, taken, crypto.randomUUID(), other.normalizedInputDigest.slice(7), other],
      );
      const { rows: self } = await writer.query("select pg_backend_pid() as pid");
      const late = send([taken, revision, change]);
      for (let waiting = false; !waiting; await new Promise((resolve) => setTimeout(resolve, 20))) {
        const sql = "select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))";
        waiting = (await operator.query(sql, [self[0]?.pid])).rows.length > 0;
      }
      await writer.query("commit");
      expect((await late).answers).toStrictEqual(["IDEMPOTENCY_CONFLICT"]);
      expect(requests()).toStrictEqual([]);
    } finally {
      await writer.end();
    }

    const { answers, rows } = await send(
      ["no-uuid", revision, change],
      [first, revision, {}],
      [first, revision, { effort: "low", passthrough: true }],
      [second, "0", change],
      [first, revision, change],
      [first, revision, change],
      [first, revision, { effort: "low" }],
      [third, revision, change],
    );
    expect(answers.slice(0, 3)).toStrictEqual(["invalid_request", "invalid_request", "invalid_request"]);
    expect(answers[3]).toMatchObject(stale);
    expect(answers[4]).toMatchObject({ commandId: first, disposition: "accepted" });
    if (answers[4].resultingRef !== undefined) expect.unreachable();
    expect(answers[5]).toStrictEqual(answers[4]);
    if (answers[6] !== "IDEMPOTENCY_CONFLICT") expect.unreachable();
    // The first one will leave other settings than this caller has seen.
    expect(answers[7]).toMatchObject(stale);
    expect(rows).toMatchObject([{ projectId, requestId: first, changeOf: projectId, state: "checking", revision }]);
    const [file, ...more] = requests();
    if (!(file && !more.length)) expect.unreachable();
    const request = JSON.parse(readFileSync(join(folder, file), "utf8"));
    expect(request.change).toStrictEqual({ projectId, expectedRevision: revision, ...change });

    // The launcher is done and has forgotten the request. A repeat of the command asks for nothing new.
    rmSync(join(folder, file));
    expect((await send([first, revision, change])).answers).toStrictEqual([answers[4]]);
    expect(requests()).toStrictEqual([]);

    // The API ended between the request and its receipt, and the launcher has moved the project on since.
    const { instanceId, principalScopeId } = request;
    const lost = crypto.randomUUID();
    const path = join(folder, digest({ instanceId, principalScopeId, requestId: lost }).slice(7));
    writeFileSync(`${path}.request.json`, JSON.stringify({ ...request, requestId: lost }), { mode: 0o600 });
    await operator.query("update public.projects set version=version+1 where id=$1", [projectId]);
    const { answers: repeated } = await send(
      [lost, revision, { effort: "low" }],
      [lost, String(Number(revision) + 1), change],
      [lost, revision, change],
      [lost, revision, change],
    );
    const [conflict, newer, receipt, again] = repeated;
    expect([conflict, newer]).toStrictEqual(["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT"]);
    expect(receipt).toMatchObject({ commandId: lost, disposition: "accepted" });
    expect(again).toStrictEqual(receipt);
    if (requests().length !== 1) expect.unreachable();

    // Setup closes the project meanwhile. That must not look like a project that is gone, and the list still shows it.
    await operator.query("update public.projects set lifecycle=1 where id=$1", [projectId]);
    const closed = await send([lost, revision, change]);
    expect(closed.answers).toStrictEqual(["POLICY_STORE_UNAVAILABLE"]);
    expect(closed.rows).toMatchObject([{ projectId, requestId: lost, state: "checking" }]);
    // Without a change of its own under way, a login can't tell a closed project from one that doesn't exist.
    for (const file of requests()) rmSync(join(folder, file));
    const nowhere = await send(
      [crypto.randomUUID(), revision, change],
      [crypto.randomUUID(), revision, change, crypto.randomUUID()],
    );
    expect(nowhere.answers).toStrictEqual([null, null]);
    await operator.query("update public.projects set lifecycle=2 where id=$1", [projectId]);
  });

  // Why: clients keep one login and one API for days. A new project must open to them, and a stopped one keeps its history.
  it("a login made before a project opens it without a restart, also while it is stopped", async () => {
    const first = project("before");
    await first.run();
    const board = (await deviceLogins(logins, fileSecretStore).create("board", undefined, "web"))();
    const folder = realpathSync(mkdtempSync(join(root, "publication-")));
    const env = {
      ...apiEnvironment(first.projectId),
      FACTORY_PROJECT_REQUESTS: folder,
      FACTORY_BOOT_ID: crypto.randomUUID(),
      FACTORY_READINESS_FILE: join(folder, "ready"),
    };
    const publish = (served: string[], ready = served) =>
      writeFileSync(
        env.FACTORY_READINESS_FILE,
        JSON.stringify({ bootId: env.FACTORY_BOOT_ID, served, ready, additions: { open: true } }),
        { mode: 0o600 },
      );
    publish([first.projectId]);
    const api = spawn(process.execPath, ["src/main.ts"], {
      cwd: new URL("../", import.meta.url),
      env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    const closed = once(api, "close");
    testCleanups.push(async () => {
      api.kill("SIGKILL");
      await closed;
    });
    const baseUrl = await waitForApi(api.stdout, closed);
    const client = (projectId?: ProjectId) =>
      createClient({ baseUrl, token: board, ...(projectId !== undefined && { projectId }) });
    const boardClient = client();
    expect((await boardClient.getCapabilities()).authorizedChoices).toStrictEqual([first.projectId]);
    expect((await boardClient.listInstanceProjects()).projects.map(({ projectId }) => projectId)).toStrictEqual([
      first.projectId,
    ]);

    const added = project("after");
    await added.run();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(board).authenticate();
    if (!login.ok) expect.unreachable();
    const db = openRepositories(service);
    testCleanups.push(() => db.close());
    const scope = await db.resolveScope(login.value, added.projectId);
    if (!scope.ok) expect.unreachable();
    const labels = { sensitive: false, untrusted: true, sSources: [], uSources: ["source"] };
    const started = await submitIntake(
      scope.value,
      {
        commandId: "start-history",
        operationName: "SubmitIntake",
        target: "HISTORY-1",
        preconditions: {},
        payload: { ticketRef: "HISTORY-1" },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: { variant: "root", correlationId: "start-history" },
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "history",
        ticket: { identifier: "HISTORY-1", objective: { text: "Keep the history", labels } },
        workType: "ticket_with_review",
      },
      () => ({ ok: true, value: { itemId: "refused" } }),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
    if (started.disposition !== "applied") expect.unreachable();
    await rejectedChange(added.projectId);
    publish([first.projectId, added.projectId]);
    const own = client(added.projectId);
    const read = async () => {
      const { projects } = await boardClient.listInstanceProjects();
      const { authorizedChoices } = await boardClient.getCapabilities();
      const { operations } = await own.getProjectCapabilities();
      const { items } = await own.listWork({});
      const { entries } = await own.getInbox({ state: "all" });
      const state = projects.find(({ projectId }) => projectId === added.projectId)?.state;
      return {
        state,
        choice: authorizedChoices.includes(added.projectId),
        stops: operations.includes("ControlProjectLifecycle"),
        items: items.map(({ ticket, status }) => [ticket?.key, status.projectId, status.itemId, status.status]),
        entries: entries.map(({ entryId }) => entryId),
      };
    };
    const readable = {
      choice: true,
      stops: true,
      items: [["HISTORY-1", added.projectId, "refused", "failed"]],
      entries: ["rejected"],
    };
    expect(await read()).toStrictEqual({ state: "ready", ...readable });
    await operator.query("update public.projects set lifecycle=3 where id=$1", [added.projectId]);
    publish([first.projectId, added.projectId], [first.projectId]);
    expect(await read()).toStrictEqual({ state: "paused", ...readable });
  });

  // Why: a ticket that was read under the earlier file must not start with settings that the project no longer has.
  it("a start is refused when the project gets another file while its ticket is read", async () => {
    const { projectId, file, write, run } = project("overtaken");
    const reference = "linear:agent:0b1c:example";
    withTracker(file, reference);
    await run();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const finish = await pauseStart(testCleanups, login.value, projectId);
    write("project.parallelism.max_sessions: 2", "ticket_with_review");
    withTracker(file, reference);
    await run();
    const [early, again, , closed] = await finish();
    if (closed !== 1) expect.unreachable();
    expect(early.decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "project_changed" });
    if (again.disposition !== "applied") expect.unreachable();
  });

  it("a pack release that changes during intake still lets the ticket start", async () => {
    const { projectId, file, run } = project("changed-release");
    withTracker(file, "linear:agent:0b1c:example");
    await run();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const directory = openRepositories(service);
    testCleanups.push(() => directory.close());
    const scope = await directory.resolveScope(login.value.actor, projectId);
    if (!scope.ok) expect.unreachable();
    const active = await readRuntimeRelease(scope.value);
    if (!active) expect.unreachable();
    const finish = await pauseStart(testCleanups, login.value, projectId);
    const manifest = {
      ...active.manifest,
      manifestId: "next-release",
      digest: digest("next-release"),
      components: active.manifest.components.map((component) =>
        component.kind === "work_type_pack" && component.family === "ticket"
          ? { ...component, digest: digest("changed-ticket-pack") }
          : component,
      ),
    };
    await recordRuntimeRelease(
      scope.value,
      { workflowId: "setup-next", effectSeq: 0 },
      {
        releaseId: manifest.manifestId,
        manifest,
        createdAt: new Date().toISOString(),
        compatibilityEvidenceRef: manifest.compatibilityEvidenceRefs[0] ?? expect.unreachable(),
      },
    );
    const [early, again, reads] = await finish();
    expect(early.disposition).toBe("applied");
    expect(again.resultingRef).toMatchObject({ kind: "running_item", id: early.resultingRef?.id });
    expect(reads).toBe(2);
  });

  // Nothing but this command prepares a project, so what it stores has to be enough for a first run.
  it("a run of the small ticket type is admitted, gets its profile and is assembled from what setup stored", async () => {
    // The owner forbids something for all projects before this one is set up.
    const directory = openRepositories(service);
    testCleanups.push(() => directory.close());
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const shared = await directory.resolveScope(login.value.actor, "_instance");
    if (!shared.ok) expect.unreachable();
    const own = { layer: "user", subjectId: "owner" } as const;
    const beforeAll = await readSettingsLayer(shared.value, own);
    if (!beforeAll) expect.unreachable();
    await recordSettingsLayer(
      shared.value,
      { workflowId: "owner-deny", effectSeq: 0 },
      {
        ...own,
        expectedRevision: beforeAll.revision,
        effectiveFrom: new Date().toISOString(),
        values: { ...beforeAll.values, "policy.hard_deny": ["skill:owner-denied"] },
      },
    );
    await runnable(testCleanups, "ticket_without_validation");
  });

  it("a writer of a ticket with review stages one plan in its own open turn without publishing it", async () => {
    await runnable(testCleanups, "ticket_with_review");
  });

  // Each fixed profile needs its own pass. A chain can start with just the fallback checked.
  for (const [writer, reviewer, type, second] of [
    ["chain", "main-review", "ticket_with_review", "codex"],
    ["main", "second", "ticket_with_review", "codex"],
    ["second", "main-review", "ticket_with_review", "codex"],
    ["second", "main", "ticket_without_validation", "codex"],
    ["main", "main", "ticket_with_review", "codex"],
    ["chain", "main-review", "ticket_with_review", "agy"],
    ["main", "second", "ticket_with_review", "agy"],
    ["second", "main-review", "ticket_with_review", "agy"],
    ["main", "main", "ticket_with_review", "agy"],
  ] as const) {
    it(`start with ${writer} writing and ${reviewer} reviewing beside ${second}`, async () => {
      const { projectId, file, write, run, refused } = project("choice");
      const explicit = writer !== reviewer;
      const bindings = {
        lead: { chain: writer === "chain" ? ["main", "second"] : [writer] },
        ...(type === "ticket_with_review" && {
          validator: { chain: [reviewer], ...(writer === "chain" && { distinct_provider_from: "lead" }) },
        }),
      };
      write(explicit ? `"project.bindings.{role}": ${JSON.stringify(bindings)}` : undefined, type);
      withTracker(file, "linear:agent:0b1c:example");
      const modelClass = writer !== "main" ? "coding" : "review";
      appendFileSync(
        file,
        `profiles:
  second: { provider: ${second}, model: gemini-test, effort: high, modelClass: ${modelClass} }
`,
      );
      const variable = second === "agy" ? "FACTORY_AGY_PROGRAM" : "FACTORY_CODEX_PROGRAM";
      if (explicit) expect(await refused({ env: { [variable]: "" } })).toMatch(new RegExp(`${variable}.*second`));
      await run({ env: second === "agy" ? installAgy("1.6.1") : installCodex("1.2.3", ["gemini-test"]) });
      const { db, scope } = await open("worker", projectId);
      testCleanups.push(() => db.close());
      if (!scope.ok) expect.unreachable();
      const release = await readRuntimeRelease(scope.value);
      if (!release) expect.unreachable();
      const setup = await readProjectSetup(scope.value);
      // A provider that no role uses leaves no trace in the settings of a project.
      for (const id of ["codex", "agy"] as const)
        expect(setup?.snapshot?.values[`machine.providers.${id}`].adapter).toBe(
          explicit && id === second ? id : "disabled",
        );
      const pools = await readCapacityPools(scope.value, "second");
      expect(pools.map(({ providerAccountRef }) => providerAccountRef)).toStrictEqual([`${second}-host-login`]);
      // The explanation needs the same machine defaults as the setup, also when only a fallback uses this provider.
      const { contributors } = await setting(projectId, "explain", `machine.providers.${second}`);
      expect(contributors[0].value.adapter).toBe(explicit ? second : "disabled");
      const checks = release.manifest.profiles.map(({ profileId, provider, adapter, cli }) => [
        profileId,
        digest([profileId, provider, adapter.version, adapter.digest, cli.version, cli.digest]),
      ]);
      const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
      if (!login.ok) expect.unreachable();
      const input = { projectId, caller: login.value, checks, explicit, writer, reviewer };
      const code = `
      import assert from "node:assert/strict";
      import { liveAnswers } from "@acharapakha/factory-features/session/activities/host";
      import { openItems } from "./src/bindings/items.ts";
      import { oneTracker } from "./tests/fixtures/trackers.ts";
      import { projectReadiness } from "./src/bindings/readiness.ts";
      import { startRunnerAnswers } from "./src/bindings/runner.ts";
      import { itemSource } from "./tests/fixtures/items-service.ts";
      const { projectId, caller, checks, explicit, writer, reviewer } = JSON.parse(process.argv[1]);
      const { reader } = await itemSource(projectId);
      let now = 0;
      const readiness = projectReadiness(process.env);
      const items = await openItems(process.env, oneTracker(({ connectorInstanceId, allowedTeamIds: [teamId] }) => ({
        async getIssue(ref) {
          const { value } = await reader.getIssue(ref);
          const { state, authorship } = value;
          return { ok: true, value: { ...value, teamId, state: { ...state, teamId }, authorship: { ...authorship, connectorInstanceId } } };
        }
      })), { approvalCode: true }, readiness, () => now);
      const server = await startRunnerAnswers(process.env, readiness, items.checked);
      const live = liveAnswers({ projectId, key: "k".repeat(43), url: server.url });
      const [, submit] = items.bindings.find(([name]) => name === "SubmitIntake");
      const start = (commandId, workType = "ticket_with_review") => submit(caller, { commandId, schemaId: "urn:factory:intake:SubmitIntake:1",
        payload: { ticketRef: "EX-6", workType } }, { projectId });
      try {
        const report = (runnerStart, sequence, passed) => live.checked({ projectId, runnerStart, sequence, passed });
        const first = writer === "chain" ? "main" : writer;
        // Only the fallback writer passed its check.
        const all = checks.filter(([id]) => writer !== "chain" || id !== "main").map(([, check]) => check);
        const blocked = async (commandId, profile) =>
          assert.equal((await start(commandId)).decline?.recovery.recoveryRef, "profile_not_checked:" + profile);
        await blocked("before", first);
        if (explicit) {
          // Research has no binding of its own. It waits for the check of the project's profile.
          assert.equal((await start("research", "research")).decline?.recovery.recoveryRef, "profile_not_checked:main");
          await report(1, 1, checks.filter(([id]) => id !== reviewer).map(([, check]) => check));
          await blocked("partial", reviewer);
          if (writer === "chain") {
            // Both roles have a checked profile, but both would use Claude.
            await report(1, 2, checks.filter(([id]) => id !== "second").map(([, check]) => check));
            await blocked("same", "second");
          }
        }
        await report(1, 4, []);
        await report(1, 3, all);
        await blocked("withdrawn", first);
        await report(2, 1, []);
        await report(1, 5, all);
        await blocked("restarted", first);
        await report(2, 2, all);
        if (!explicit) {
          now = 150_000;
          await report(2, 2, all);
          await blocked("expired", first);
          await report(2, 3, all);
        }
        assert.equal((await start("ready")).disposition, "applied");
        await report(2, 4, []);
        assert.equal((await start("repeat")).resultingRef.kind, "running_item");
      } finally {
        await server.close();
        await items.close();
      }
    `;
      execFileSync(process.execPath, ["--input-type=module", "--eval", code, JSON.stringify(input)], {
        cwd: new URL("../", import.meta.url),
        env: apiEnvironment(projectId),
        timeout: 30_000,
      });
      await operator.query("begin");
      await operator.query(`set local app.project_id='${projectId}'`);
      const starts = await operator.query(
        `select plan #> '{implement,tasks,0,profileId}' as writer, plan #> '{implement,tasks,0,provider}' as writing,
              plan #> '{implement,tasks,0,role}' as role,
              plan #> '{review,tasks,0,profileId}' as reviewer, plan #> '{review,tasks,0,provider}' as reviewing,
              plan #> '{review,timeLimitMs}' as deadline, plan #> '{ship,tasks}' as shipping
       from (select preconditions->'start'->'stagePlans' as plan from public.outbox where project_id=$1) starts`,
        [projectId],
      );
      await operator.query("rollback");
      expect(starts.rows).toStrictEqual([
        {
          writer: writer === "chain" ? null : writer,
          role: writer === "chain" ? "lead" : null,
          reviewer,
          writing: writer === "chain" ? null : writer === "second" ? second : "claude",
          reviewing: reviewer === "second" ? second : "claude",
          deadline: 30 * 60_000,
          shipping: [],
        },
      ]);
    });
  }

  // Why: the service can start before the first login. A chat's login made after that must not wait for a restart.
  it("a chat reads with a login that was made after the service started", async () => {
    const { projectId, write, run } = project("first-login");
    write();
    await run();
    const env = apiEnvironment(projectId);
    const empty = mkdtempSync(join(root, "logins-"));
    const code = `
    import assert from "node:assert/strict";
    import { copyFileSync } from "node:fs";
    import { openItems } from "./src/bindings/items.ts";
    import { unusedTracker } from "./tests/fixtures/trackers.ts";
    import { logins } from "./src/bindings/logins.ts";
    import { projectReadiness } from "./src/bindings/readiness.ts";
    const [projectId, store] = process.argv.slice(1);
    const items = await openItems(process.env, unusedTracker, { approvalCode: true }, projectReadiness(process.env));
    try {
      copyFileSync(store, process.env.FACTORY_LOGIN_ROOT + "/logins");
      const token = (await logins.create("chats", undefined, undefined, true))();
      const login = await logins.clientAuth(token).authenticate();
      assert.ok(login.ok);
      const [, read] = items.bindings.find(([name]) => name === "GetAdmission");
      assert.equal((await read(login.value, {}, { projectId }))?.projectId, projectId);
      const [, settings] = items.bindings.find(([name]) => name === "GetEffectiveSettings");
      assert.equal(await settings(login.value, {}, { projectId }), undefined);
      const owner = await logins.clientAuth(process.env.FACTORY_TOKEN).authenticate();
      assert.ok(owner.ok);
      const key = "project.parallelism.max_sessions";
      const listed = await settings(owner.value, {}, { projectId });
      assert.deepEqual(listed.settings.find((entry) => entry.key === key), { key, value: 1, origin: "project" });
      const detail = await settings(owner.value, { key }, { projectId });
      assert.ok(detail.settings[0].overridden.some(({ origin, value }) => origin === "installation" && value === 8));
      assert.deepEqual(await settings(owner.value, { key: "unknown.key" }, { projectId }), { projectId, settings: [] });
      assert.deepEqual((await items.visibleProjects(login.value)).map((project) => project.projectId), [projectId]);
      const [, list] = items.bindings.find(([name]) => name === "ListInstanceProjects");
      assert.equal((await list(login.value))?.acceptsProjects, false);
    } finally {
      await items.close();
    }
  `;
    execFileSync(process.execPath, ["--input-type=module", "--eval", code, projectId, join(logins, "logins")], {
      cwd: new URL("../", import.meta.url),
      env: { ...env, FACTORY_LOGIN_ROOT: empty },
      timeout: 30_000,
    });
  });

  // A validator can share its adapter with an unused profile that comes first in the release.
  it("setup warns about a changed program or model list used by the validator", async () => {
    const { projectId, file, write, run } = project("selected");
    write(
      '"project.bindings.{role}": { lead: { chain: [main] }, validator: { chain: [second] } }',
      "ticket_with_review",
    );
    appendFileSync(
      file,
      `profiles:
  backup: { provider: codex, model: test, effort: high, modelClass: review }
  second: { provider: codex, model: test, effort: high, modelClass: review }
`,
    );
    await run({ env: installCodex("1.0.0", ["test"]) });
    const provider = await setting(projectId, "explain", "machine.providers.codex");
    if (provider.contributors[0].value.adapter !== "codex") expect.unreachable();
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    expect(await run({ env: installCodex("1.1.0", ["test"]) })).toContain(
      `Project ${projectId} is waiting for pinned dependencies.`,
    );
    expect(await run({ env: installCodex("1.0.0", ["test"], "changed") })).toContain(
      `Project ${projectId} is waiting for pinned dependencies.`,
    );
  });

  // Without Claude, setup, the reader of the settings and research must all find the project's own provider switched on.
  it("a project with Codex as its main provider needs no Claude profile", async () => {
    for (const name of ["codex-alone", "codex-beside-agy"]) {
      const { projectId, file, write, run } = project(name);
      const beside = name === "codex-beside-agy";
      write(beside ? '"project.bindings.{role}": { lead: { chain: [codex-lead] } }' : undefined);
      const text = readFileSync(file, "utf8")
        .replace("provider: claude\nprofileId: main", "provider: codex\nprofileId: codex-main")
        .replace("model: claude-test-1", "model: test");
      const lead = "profiles:\n  codex-lead: { provider: agy, model: gemini-test, effort: high, modelClass: coding }\n";
      writeFileSync(file, beside ? text + lead : text);
      await run({ env: { ...installCodex("1.0.0", ["test"]), ...(beside && installAgy("1.6.1")) } });
      const provider = await setting(projectId, "explain", "machine.providers.codex");
      if (provider.contributors[0].value.adapter !== "codex") expect.unreachable();
    }
  });

  it("initial automatic admission and the provider selection are scoped to the new project", async () => {
    const { projectId: other, write: writeOther, run } = project("manual-admission");
    writeOther();
    await run();

    const { projectId, file, write } = project("selected-provider");
    write(undefined, "ticket_with_review");
    const text = readFileSync(file, "utf8").replace(/^(provider|profileId|model|effort): .*\n/gm, "");
    writeFileSync(file, `${text}\nproviders: [codex]\n`);
    const selected = pool("codex", "test");
    const env = {
      ...installCodex("1.0.0", ["test"]),
      FACTORY_MODELS: JSON.stringify({ ...pool("claude", "claude-test-1"), ...selected }),
    };
    const setup = async () => {
      const result = await start(["setup", file, "--automatic"], { env }).ended;
      expect(result.ok, result.output).toBe(true);
    };
    const policy = (id: string) => inside(id, "select mode, max_open, revision from public.admission_policy");
    await setup();
    expect(await policy(projectId)).toEqual([{ mode: "auto", max_open: 1, revision: 1 }]);
    expect(await policy(other)).toEqual([]);
    const [coding, review, research] = Object.keys(selected);
    const roles = await setting(projectId, "explain", "project.bindings.{role}");
    expect(
      Object.fromEntries(
        roles.members.map(({ path, value }: { path: { member: string }; value: unknown }) => [path.member, value]),
      ),
    ).toEqual({
      lead: { chain: [coding] },
      validator: { chain: [review] },
      researcher: { chain: [research] },
    });
    await within(projectId, "update public.admission_policy set mode='manual', revision=2");
    await setup();
    expect(await policy(projectId)).toEqual([{ mode: "manual", max_open: 1, revision: 2 }]);
  });

  // A new model on the machine must not look like a change of the file, and the file's own profile takes no work then.
  it("the models of this machine take every role, whatever the project file says about models", async () => {
    const { projectId, run } = project("machine-models");
    const digest = async () => {
      const { db, scope } = await open("worker", projectId);
      if (!scope.ok) expect.unreachable();
      const setup = await readProjectSetup(scope.value);
      await db.close();
      return setup?.digest;
    };
    await run();
    const beforeAll = await digest();
    for (const model of ["first", "second"]) {
      const found = pool("codex", model);
      await run({ env: { ...installCodex("1.0.0", [model]), FACTORY_MODELS: JSON.stringify(found) } });
      const [coding, review, research] = Object.keys(found);
      const roles = await setting(projectId, "explain", "project.bindings.{role}");
      const chosen = roles.members.map(({ path, value }: { path: { member: string }; value: unknown }) => [
        path.member,
        value,
      ]);
      expect(Object.fromEntries(chosen)).toStrictEqual({
        lead: { chain: [coding] },
        validator: { chain: [review] },
        researcher: { chain: [research] },
      });
      expect(await digest()).toBe(beforeAll);
    }
  });

  // Why: the project's stored identity must not follow what is installed, or the next start would find another project.
  it("a project file without a model is set up again with another provider, and needs one that offers a model", async () => {
    const { projectId, file, run, refused } = project("no-model-lines");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^(provider|profileId|model|effort): .*\n/gm, ""));
    expect(await refused()).toMatch(/No installed and signed-in program offers a model/);
    let first: string | undefined;
    for (const [provider, model, installed] of [
      ["codex", "test", installCodex("1.0.0", ["test"])],
      ["agy", "gemini-test", installAgy("1.6.1")],
    ] as const) {
      const found = pool(provider, model);
      await run({ env: { ...installed, FACTORY_MODELS: JSON.stringify(found) } });
      const { db, scope } = await open("worker", projectId);
      if (!scope.ok) expect.unreachable();
      const setup = await readProjectSetup(scope.value);
      await db.close();
      if (!setup?.snapshot) expect.unreachable();
      first ??= setup.digest;
      if (setup.digest !== first) expect.unreachable();
      const [coding] = Object.keys(found);
      expect<unknown>(setup.snapshot.values["project.bindings.{role}"].lead).toStrictEqual({ chain: [coding] });
    }
  });

  // Why: the owner must learn which program to put back, and by which name.
  it("setup names Antigravity when an open ticket needs its earlier version", async () => {
    const { projectId, file, write, run } = project("antigravity");
    write('"project.bindings.{role}": { lead: { chain: [second] } }');
    appendFileSync(
      file,
      "profiles:\n  second: { provider: agy, model: gemini-test, effort: high, modelClass: coding }\n",
    );
    await run({ env: installAgy("1.6.1") });
    // The reader of the settings has to resolve them as setup did, or it can't explain any.
    const provider = await setting(projectId, "explain", "machine.providers.agy");
    if (provider.contributors[0].value.adapter !== "agy") expect.unreachable();
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_without_validation','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const changed = await run({ env: installAgy("1.7.0") });
    expect(changed).toMatch(/Antigravity is version 1\.7\.0.*1\.6\.1/);
    expect(changed).toContain(`Project ${projectId} is waiting for pinned dependencies.`);
    expect(await run({ env: { FACTORY_AGY_PROGRAM: join(root, "missing") } })).toMatch(
      /Antigravity could not.*1\.6\.1/,
    );
  });

  // An unused program may change or lose one model. Neither should prevent access to a running ticket.
  it("setup keeps both Codex profiles when an update drops one model", async () => {
    const { projectId, file, run } = project("update");
    appendFileSync(
      file,
      `profiles:
  a: { provider: codex, model: first, effort: high, modelClass: coding }
  b: { provider: codex, model: second, effort: high, modelClass: coding }
`,
    );
    const models = ["first", "second"];
    await run({ env: installCodex("1.0.0", models) });
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_without_validation','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const beforeAll = await rows(projectId);
    const missing = await run({ env: installCodex("1.1.0", ["first"]) });
    expect(missing).toMatch(/Codex could not confirm.*1\.0\.0/);
    expect(missing).not.toContain(`Project ${projectId} is waiting for pinned dependencies.`);
    const updated = await run({ env: installCodex("1.1.0", models) });
    expect(updated).toMatch(/Codex is version 1\.1\.0.*1\.0\.0/);
    expect(updated).not.toMatch(/earlier model|waiting for pinned dependencies/);
    const catalogue = await run({ env: installCodex("1.0.0", models, "changed") });
    if (catalogue.match(/earlier model/g)?.length !== 1) expect.unreachable();
    expect(catalogue).not.toContain(`Project ${projectId} is waiting for pinned dependencies.`);
    expect(await rows(projectId)).toStrictEqual(beforeAll);
  });

  // A ticket can start on the remaining profiles and must still be reachable on the next start.
  it("setup leaves out an unreadable unused profile and remembers its provider", async () => {
    const { projectId, file, write, run, refused } = project("repair");
    appendFileSync(file, "profiles:\n  extra: { provider: codex, model: test, effort: high, modelClass: coding }\n");
    const env = installCodex("1.2.3", ["test"]);
    await run({ env });
    const absent = { env: { FACTORY_CODEX_PROGRAM: join(root, "missing") } };
    const missing = await run(absent);
    if (missing.match(/profile extra/gi)?.length !== 1) expect.unreachable();
    expect(missing).toMatch(/skipped profile extra.*codex --version.*model.*effort/i);
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    expect((await readRuntimeRelease(scope.value))?.manifest.profiles.map((p) => p.profileId)).toStrictEqual(["main"]);
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_without_validation','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const beforeAll = await rows(projectId);
    expect(await run(absent)).not.toMatch(/machine has changed/);
    expect(await run({ env })).not.toMatch(/machine has changed/);
    expect(await rows(projectId)).toStrictEqual(beforeAll);
    await within(projectId, "update public.items_projection set status='closed' where item_id='item'");
    write();
    appendFileSync(file, "profiles:\n  extra: { provider: claude, model: test, effort: high, modelClass: coding }\n");
    expect(await refused()).toMatch(/capacity.*profile name keeps its provider.*new name/i);
  });

  // A successful primary read must not hide a failure to pin the validator.
  it("setup refuses an unreadable profile used by the review role", async () => {
    const { write, refused } = project("validator");
    write(
      '"project.bindings.{role}": { lead: { chain: [main] }, validator: { chain: [main-review] } }',
      "ticket_with_review",
    );
    const once = join(root, "once");
    writeFileSync(
      once,
      `#!/bin/sh
test ! -f "$0.seen" || exit 1
touch "$0.seen"
echo '2.0.0 (Claude Code)'
`,
      { mode: 0o755 },
    );
    expect(await refused({ env: { FACTORY_CLAUDE_PROGRAM: once } })).toMatch(/runtime_release.*profile main-review/);
  });

  // Two successful reads of different versions cannot describe one installation.
  it("setup refuses a program that changes between profiles", async () => {
    const { file, refused } = project("changing");
    appendFileSync(file, "profiles:\n  extra: { provider: claude, model: test, effort: high, modelClass: coding }\n");
    const changing = join(root, "changing");
    writeFileSync(
      changing,
      `#!/bin/sh
if [ -f "$0.seen" ]; then echo '2.1.0 (Claude Code)'; else touch "$0.seen"; echo '2.0.0 (Claude Code)'; fi
`,
      { mode: 0o755 },
    );
    expect(await refused({ env: { FACTORY_CLAUDE_PROGRAM: changing } })).toMatch(/Claude changed during setup/);
  });

  // An unbound model still belongs to the release. A file edit must never slip past an open ticket.
  it("setup pins every profile, shares components and keeps the pools across changes", async () => {
    const { projectId, file, write, run, refused } = project("profiles");
    const env = installCodex("1.2.3", ["test"]);
    const extras = [
      "spare: { provider: claude, model: claude-test-2, effort: low, modelClass: coding }",
      "other: { provider: codex, model: test, effort: high, modelClass: review }",
    ];
    const configure = (entries: string[]) => {
      write(undefined, "ticket_with_review");
      appendFileSync(file, `profiles:\n  ${entries.join("\n  ")}\n`);
    };
    configure(extras);
    // Nobody named an account address, and setup asks for none.
    await run({ env: { ...env, FACTORY_AGENT_PLACES: "4", FACTORY_ACCOUNT_FILE: join(root, "missing") } });
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const setup = await readProjectSetup(context);
    const release = await readRuntimeRelease(context);
    if (!(setup?.snapshot && release)) expect.unreachable();
    const values = setup.snapshot.values;
    expect(values["project.bindings.{role}"]).toStrictEqual({});
    if (values["user.model_profiles.{id}"].other?.provider !== "codex") expect.unreachable();
    if (values["user.model_profiles.{id}"]["main-review"]?.modelClass !== "review") expect.unreachable();
    const { components, profiles } = release.manifest;
    const pins = Object.fromEntries(profiles.map((p) => [p.profileId, p]));
    const ids = ["main", "main-review", "other", "spare"];
    expect(Object.keys(pins).sort()).toStrictEqual(ids);
    expect(pins.main?.adapter).toStrictEqual(pins["main-review"]?.adapter);
    expect(pins.main?.adapter.family).not.toBe(pins.spare?.adapter.family);
    if (pins.other?.cli.version !== "1.2.3") expect.unreachable();
    if (components.filter((c) => c.kind === "adapter").length !== 3) expect.unreachable();
    if (components.filter((c) => c.kind === "cli").length !== 2) expect.unreachable();
    const pools = async () => (await Promise.all(ids.map((id) => readCapacityPools(context, id, "mac")))).flat();
    const slots = await pools();
    expect(slots.map((p) => p.profileId)).toStrictEqual(ids);
    if (slots[0]?.poolId !== "main") expect.unreachable();
    if (!slots.every((pool) => pool.totalSlots === 4)) expect.unreachable();
    if (new Set(slots.map((p) => p.providerAccountRef)).size !== 2) expect.unreachable();
    for (const pool of slots) expect(pool.providerAccountRef === "host-login").toBe(pool.provider === "claude");
    const first = await rows(projectId);
    configure(extras.toReversed());
    await run({ env });
    expect(await rows(projectId)).toStrictEqual(first);
    const edit = extras.map((s) => s.replace("effort: low", "effort: high"));
    configure(edit);
    await run({ env });
    expect(await pools()).toStrictEqual(slots);
    expect((await readProjectSetup(context))?.digest).not.toBe(setup.digest);
    expect((await readActiveRelease(context))?.releaseId).not.toBe(release.manifest.manifestId);

    // The earlier setup stored these generated bindings even though this file had none.
    const generated = '  "project.bindings.{role}": { lead: { chain: [main] }, validator: { chain: [main-review] } }';
    writeFileSync(file, readFileSync(file, "utf8").replace("settings:", `settings:\n${generated}`));
    await run({ env });
    configure(edit);
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const beforeAll = await rows(projectId);
    expect(await run({ env })).not.toMatch(/machine has changed/);
    expect((await find(file)).found.ok, "a new project can still be drafted from it").toBe(true);
    expect(await run({ env: { FACTORY_CODEX_PROGRAM: join(root, "missing") } })).toMatch(/Codex.*1\.2\.3/);
    configure(extras);
    expect(await refused({ env })).toMatch(/ticket is still open/);
    expect(await rows(projectId)).toStrictEqual(beforeAll);

    // Renaming the adapter family keeps the same profile, provider, version and configuration.
    configure(edit);
    await within(
      projectId,
      "update public.runtime_releases set manifest=replace(manifest::text,'runtime-claude-spare','earlier-adapter')::jsonb",
    );
    const renamed = await run({ env: { ...env, FACTORY_WORKFLOW_BUILD: "build-2" } });
    expect(renamed).toMatch(/is active/);
    expect(renamed).not.toMatch(/Open tickets keep|session configuration is missing/);

    // The worker must check the additional pools too, or requests on another host wait indefinitely.
    await within(projectId, "update public.capacity_pools set host_id='elsewhere' where profile_id='other'");
    const worker = spawnSync(process.execPath, ["src/main.ts"], {
      cwd: new URL("../../worker/", import.meta.url),
      env: { ...environment(), FACTORY_PROJECTS: projectId, FACTORY_SCANNER: join(root, "absent") },
      encoding: "utf8",
      timeout: 30_000,
    });
    if (worker.status !== 1) expect.unreachable();
    expect(worker.stderr).toMatch(/profile other.*no run slot.*mac/i);
  });

  // An existing review project has no stored review profile. A repeat must not upgrade it under an open ticket.
  it("a legacy review keeps its digest and ticket until the owner applies explicit bindings", async () => {
    const { projectId, write, run, refused } = project("legacy");
    const legacy = '"project.bindings.{role}": { validator: { chain: [], distinct_provider_from: lead } }';
    write(legacy, "ticket_with_review");
    await run();
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const setup = await readProjectSetup(context);
    if (!setup?.snapshot) expect.unreachable();
    // The digest recorded for this file before setup stored profiles.
    if (setup.digest !== "sha256:c9d4b3dd0ba47f317f35f589ab51b9a684929c4ebc55441c6029e03bc7156a26")
      expect.unreachable();
    expect(setup.snapshot.values["project.bindings.{role}"]).toStrictEqual({
      validator: { chain: [], distinct_provider_from: "lead" },
    });
    expect((await readRuntimeRelease(context))?.manifest.profiles.map((p) => p.profileId)).toStrictEqual(["main"]);
    const original = await rows(projectId);
    await run();
    expect(await rows(projectId)).toStrictEqual(original);
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    const ticket = await readItem(context, "item");
    if (ticket?.status !== "running") expect.unreachable();
    expect(await run()).not.toMatch(/machine has changed/);
    const bindings = { lead: { chain: ["main"] }, validator: { chain: ["main-review"] } };
    write(`"project.bindings.{role}": ${JSON.stringify(bindings)}`, "ticket_with_review");
    expect(await refused()).toMatch(/ticket is still open/);
    expect(await rows(projectId)).toStrictEqual(original);
    expect(await readItem(context, "item")).toStrictEqual(ticket);
    await within(projectId, "update public.items_projection set status='closed' where item_id='item'");
    await run();
    const updated = await readProjectSetup(context);
    expect(updated?.digest).not.toBe(setup.digest);
    expect(updated?.snapshot?.values["project.bindings.{role}"]).toStrictEqual(bindings);
    expect((await readRuntimeRelease(context))?.manifest.profiles.map((p) => p.profileId)).toStrictEqual([
      "main",
      "main-review",
    ]);
  });

  // A code spent on a project change must also be spent for approvals, even in another session.
  it("project confirmation and approvals share the owner's codes and lockout", async () => {
    const { projectId, run } = project("confirmation");
    await run();
    const { rows } = await operator.query("select version from public.projects where id=$1", [projectId]);
    // The next test with this fixture owner must not inherit the lockout.
    testCleanups.push(() =>
      within(
        "00000000-0000-4000-8000-000000000000",
        `delete from public.step_up_store where owner_id=(
        select principal_id from public.project_grants where target_project_id='${projectId}' and grant_kind=1)`,
      ),
    );
    const program = `
    import assert from "node:assert/strict";
    import { createHmac, randomBytes } from "node:crypto";
    import { mkdirSync, writeFileSync } from "node:fs";
    import { join } from "node:path";
    import { localStepUp } from "@acharapakha/factory-connectors/stepup-local";
    import { openRepositories, readProjectSetup, stepUpStore } from "@acharapakha/factory-platform-db";
    import { ownerLogin } from "./src/bindings/project-operator.ts";
    import { proveProjectChange } from "./src/bindings/project-proof.ts";

    const { FACTORY_SECRETS_ROOT: root, FACTORY_APP_PASSWORD, POSTGRES_PORT } = process.env;
    const projectId = process.argv[1];
    const principal = await ownerLogin(process.env);
    const db = openRepositories({
      host: "127.0.0.1", port: Number(POSTGRES_PORT), database: "factory",
      password: { revealText: () => FACTORY_APP_PASSWORD }, max: 1, ready: { open: true },
    });
    try {
      const project = await db.resolveScope(principal, projectId);
      const { digest: setupDigest, snapshot } = await readProjectSetup(project.value);
      const { snapshotRef, layerRevisionRefs } = snapshot;
      const change = {
        projectId, principal, projectVersion: Number(process.argv[2]), setupDigest, snapshotRef, layerRevisionRefs,
        expectedRevision: Number(layerRevisionRefs.at(-1).revision), commandId: "protect",
        operation: "add_protected_path", path: "tools/**", prior: [], effective: snapshot.values["policy.protected_paths"],
      };
      let output = "";
      const terminal = {
        isTTY: true,
        write(text) { output += text; },
        async readHidden() {
          assert.match(output, /tools.*protect/s);
          return code;
        },
      };
      const prove = () => proveProjectChange(change, db, process.env, {approvalCode: true, yes: undefined}, terminal);
      await assert.rejects(prove, /stepup enroll/);
      assert.equal(output, "");
      const seed = randomBytes(20);
      mkdirSync(join(root, "stepup"), { mode: 0o700 });
      const record = { version: 1, seedHex: seed.toString("hex"), recoveryHashes: ["a".repeat(64)] };
      writeFileSync(join(root, "stepup/owner"), JSON.stringify(record), { mode: 0o600 });
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
      const mac = createHmac("sha1", seed).update(counter).digest();
      const digits = (mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1000000;
      const code = String(digits).padStart(6, "0");
      const proof = await prove();
      assert.equal(proof.proof.method, "totp");
      assert.ok(!output.replace(projectId, "").includes(code) && !output.includes(record.seedHex));

      const other = await db.resolveScope({ ...principal, sessionId: "other" }, "_instance");
      const approval = localStepUp({ ...stepUpStore(other.value), seed, recoveryHashes: [] });
      const challenge = await approval.challenge("approval", "digest");
      for (let left = 4; left > 0; left--)
        assert.deepEqual(await approval.verify(challenge.value, code, "digest"),
          { ok: false, error: { kind: "invalid_code", attemptsLeft: left } });
      await assert.rejects(prove, /locked/);
      assert.equal((await approval.challenge("another", "digest")).error.kind, "locked");
      output = "";
      await assert.rejects(prove, /locked/);
      assert.equal(output, "");
    } finally {
      await db.close();
    }
  `;
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", program, projectId, String(rows[0]?.version)],
      {
        cwd: new URL("../", import.meta.url),
        env: { ...environment(), FACTORY_SECRETS_ROOT: root },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    if (result.stdout !== "") expect.unreachable();
  });

  // The settings must carry a provider that nothing in the factory names, or each new one would need a change here.
  it("a profile of a provider that the factory doesn't know is stored, read back and shown", async () => {
    const profile = { provider: "newcomer", model: "newcomer-1", effort: "high", modelClass: "coding" };
    const { projectId, run } = project("newcomer");
    const db = openRepositories(service);
    testCleanups.push(() => db.close());
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const instance = await db.resolveScope(login.value.actor, "_instance");
    if (!instance.ok) expect.unreachable();
    const own = { layer: "user", subjectId: "owner" } as const;
    const beforeAll = await readSettingsLayer(instance.value, own);
    const key = "user.model_profiles.{id}";
    await recordSettingsLayer(
      instance.value,
      { workflowId: "newcomer", effectSeq: 0 },
      {
        ...own,
        expectedRevision: beforeAll?.revision ?? 0,
        effectiveFrom: new Date().toISOString(),
        values: { ...beforeAll?.values, [key]: { ...beforeAll?.values[key], newcomer: profile } },
      },
    );
    await run();
    expect((await readSettingsLayer(instance.value, own))?.values[key]?.newcomer).toStrictEqual(profile);
    const { members } = await setting(projectId, "explain", key);
    expect(members.find(({ path }: { path: { member: string } }) => path.member === "newcomer").value).toStrictEqual(
      profile,
    );
  });

  // Neither the owner's latest profile nor a layer appended after setup describes the snapshot in use.
  it("settings explain follows the setup revisions and withholds an explanation when defaults change", async () => {
    const { projectId, write, run } = project("pinned");
    await run();
    for (const path of ["release", "publish"]) {
      write(`policy.protected_paths: [${path}/**]`);
      await run();
    }
    const other = project("replacement");
    other.write(undefined, undefined, "claude-test-2");
    await other.run();

    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const stored = await readProjectSetup(scope.value);
    if (!stored?.snapshot) expect.unreachable();
    const { values, provenance } = stored.snapshot;
    const layer = await readSettingsLayer(scope.value, { layer: "project", subjectId: projectId });
    if (!layer) expect.unreachable();
    await recordSettingsLayer(
      scope.value,
      { workflowId: "newer", effectSeq: 0 },
      {
        layer: "project",
        subjectId: projectId,
        expectedRevision: 3,
        effectiveFrom: new Date().toISOString(),
        values: { ...layer.values, [protectedPaths]: [...(layer.values[protectedPaths] ?? []), "newer/**"] },
      },
    );
    const beforeAll = await rows(projectId);
    const explanation = await setting(projectId, "explain");
    expect(explanation.value).toStrictEqual(values[protectedPaths]);
    expect(explanation.contributors.at(-1)).toStrictEqual({
      layer: "project",
      revision: 3,
      value: ["publish/**", "release/**"],
    });
    const profiles = await setting(projectId, "explain", "user.model_profiles.{id}");
    if (
      profiles.members.find(({ path }: { path: { member: string } }) => path.member === "main").value.model !==
      "claude-test-1"
    )
      expect.unreachable();
    const changed = await setting(projectId, "explain", protectedPaths, {
      FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"a".repeat(64)}`,
    });
    expect(changed).toStrictEqual({
      key: protectedPaths,
      status: "cannot_reconstruct",
      value: values[protectedPaths],
      provenance: provenance[protectedPaths],
    });
    expect(await setting(projectId, "explain", protectedPaths, { FACTORY_SANDBOX_IMAGE: "" })).toStrictEqual(changed);
    expect(await rows(projectId)).toStrictEqual(beforeAll);

    // The values still match, but the revision claiming credit for them no longer does.
    await within(
      projectId,
      `update public.project_setups set snapshot=jsonb_set(snapshot,
    '{provenance,policy.protected_paths,revision}', '1')`,
    );
    const mismatch = await setting(projectId, "explain");
    if (mismatch.status !== "cannot_reconstruct") expect.unreachable();
    if (mismatch.contributors !== undefined) expect.unreachable();
  });

  // The first file omits this key. Old layer additions must never be reported as effective defaults or terminal edits.
  it("settings history lists only this key's additions and links terminal snapshots", async () => {
    const { projectId, write, run } = project("history");
    await run();
    for (const path of ["release", "publish", "deploy"]) {
      write(`policy.protected_paths: [${path}/**]`);
      await run();
    }
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const stored = await readProjectSetup(scope.value);
    if (!(stored?.ownerLayer && stored.snapshot)) expect.unreachable();
    const command = crypto.randomUUID();
    await within(
      projectId,
      `insert into public.command_receipts values
    ('${projectId}','owner','one','${command}',sha256('one'),'{}');
    insert into public.project_changes
    (project_id,command_key,actor_id,changed_at,operation,old_revision,new_revision,
     old_snapshot_id,new_snapshot_id,challenge_id,subject_digest)
    select project_id,'${command}','owner',now(),'add_protected_path',3,4,snapshot_id,
      '${stored.snapshot.snapshotRef.id}','proof',sha256('subject')
    from public.settings_snapshots where revision=3`,
    );
    await operator.query("update public.projects set lifecycle=4 where id=$1", [projectId]);
    const { changes } = await setting(projectId, "history", protectedPaths, { FACTORY_SANDBOX_IMAGE: "" });
    const snapshots = {
      before: digest({ project: projectId, machine: "mac", revision: 3 }),
      after: stored.snapshot.snapshotRef.id,
    };
    expect(
      changes.map(({ time, writer, ...change }: { time: string; writer: string }) => {
        expect(new Date(time).toISOString()).toBe(time);
        expect<unknown>(writer).toBe(stored.ownerLayer?.subjectId);
        return change;
      }),
    ).toStrictEqual([
      { revision: 4, source: "terminal", snapshots, additions: ["deploy/**"] },
      { revision: 3, source: "layer", additions: ["publish/**"] },
      { revision: 2, source: "layer", additions: ["release/**"] },
    ]);

    const grant = "update public.project_grants set state=$2 where target_project_id=$1 and grant_kind=1";
    for (const target of [projectId, "00000000-0000-4000-8000-000000000000"]) {
      await operator.query(grant, [target, 2]);
      try {
        const denied = await start(["settings", "history", projectId, protectedPaths]).ended;
        if (denied.ok) expect.unreachable();
        expect(denied.output).toMatch(/login of its owner/);
      } finally {
        await operator.query(grant, [target, 1]);
      }
    }
  });

  // A terminal addition has to survive the same setup file, including its generated denies and file-only protections.
  it("settings add confirms one new path and recovers its receipt after restart", async () => {
    const { projectId, file, write, run } = project("addition");
    write("policy.protected_paths: [tools/old/**]\n  project.parallelism.max_sessions: 1");
    await run();
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const beforeAll = await readProjectSetup(context);
    if (!beforeAll?.snapshot) expect.unreachable();
    const path = "tools/new/**";
    const args = ["settings", "add", projectId, protectedPaths, path];
    appendFileSync(file, "approvalCode: true\n");
    const { env: credentials, record, code } = confirmation();
    const env = { ...credentials, FACTORY_PROJECT_FILE: file };
    const attempt = (words: string[], extra?: Record<string, string>) =>
      start(words, { env: { ...env, ...extra } }).ended;
    const refused = async (words: string[], why: RegExp, extra?: Record<string, string>) => {
      const { ok, output } = await attempt(words, extra);
      if (ok) expect.unreachable();
      expect(output).toMatch(why);
    };
    await refused(args, /interactive terminal/);
    await refused(args, /cannot be reconstructed/, { FACTORY_SANDBOX_IMAGE: "other" });

    const { child, ended } = start(args, { env, terminal: true });
    child.stdin.end(`${code()}\n`);
    const { ok, output } = await ended;
    if (!ok) expect.unreachable(output);
    if (output.includes(record.seedHex)) expect.unreachable();
    const commandId = output.match(/Command (\S+)\nAuthenticator code \(hidden\): \n/)?.[1];
    if (!(commandId && output.includes(path))) expect.unreachable(output);
    const receipt = JSON.parse(output.slice(output.indexOf("{")));
    if (receipt.commandId !== commandId) expect.unreachable();
    if (receipt.disposition !== "applied") expect.unreachable();
    const afterAll = await readProjectSetup(context);
    if (!afterAll?.snapshot) expect.unreachable();
    expect(afterAll.snapshot.snapshotRef).toStrictEqual(receipt.resultingRef);
    expect(afterAll.digest).toBe(beforeAll.digest);
    expect(afterAll.snapshot.values).toStrictEqual({
      ...beforeAll.snapshot.values,
      [protectedPaths]: [...beforeAll.snapshot.values[protectedPaths], path].sort(),
    });
    await (async () => {
      const { draft } = await find(file);
      const parsed = await readDraft(draft);
      expect(parsed.project.settings[protectedPaths]).toStrictEqual([path]);
    })();
    // Terminal snapshots have no setup activity recording the defaults.
    const explanation = await setting(projectId, "explain", "project.parallelism.max_sessions");
    if (explanation.contributors[0].layer !== "installed_defaults") expect.unreachable();
    expect(explanation.overridden).toStrictEqual([explanation.contributors[0]]);
    const { changes } = await setting(projectId, "history");
    expect(changes[0]).toMatchObject({
      source: "terminal",
      additions: [path],
      revision: 2,
      snapshots: { before: beforeAll.snapshot.snapshotRef.id, after: receipt.resultingRef.id },
    });

    const saved = await rows(projectId);
    await run();
    // The push check reads the latest project layer. The gate reads it together with the machine snapshot.
    const current = await readTogether(context, async (read) => ({
      layer: await read.settingsLayer({ layer: "project", subjectId: projectId }),
      latest: await read.settingsSnapshot("mac"),
    }));
    expect(current.layer?.values[protectedPaths]).toStrictEqual([path, "tools/old/**"]);
    expect(current.latest?.snapshotId).toBe(receipt.resultingRef.id);
    expect(current.latest?.snapshot.values).toStrictEqual(afterAll.snapshot.values);
    await refused(args, /already be protected/);
    const retry = ["--command-id", commandId];
    await refused([...args.slice(0, -1), "different", ...retry], /different input/);
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','item','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    await refused([...args.slice(0, -1), "other"], /ticket is still open/);
    const replay = await attempt([...args, ...retry], { FACTORY_SANDBOX_IMAGE: "" });
    if (!replay.ok) expect.unreachable(replay.output);
    expect(JSON.parse(replay.output)).toStrictEqual(receipt);
    expect(await rows(projectId)).toStrictEqual(saved);
  });

  it("settings changes and permanent archive take only the answer chosen in the project file", async () => {
    const { projectId, file, run } = project("plain");
    await run({ olderRelease: true });
    await run();
    const { env, secrets } = await archiving(testCleanups, projectId, file);
    const local = join(root, "project.yaml");
    const original = readFileSync(file, "utf8");
    const options = { ...env, FACTORY_PROJECT_FILE: local };
    const seed = join(secrets, "stepup/owner");
    const enrolled = readFileSync(seed);
    for (const args of [
      ["settings", "allow-questions", projectId, "1"],
      ["settings", "add", projectId, protectedPaths, "tools/new/**"],
      ["launcher", "archive", projectId],
    ]) {
      const answer = (reply: string) => {
        const attempt = start(args, { env: options, terminal: true });
        attempt.child.stdin.end(`${reply}\n`);
        return attempt.ended;
      };
      const script = (...flags: string[]) => start([...args, ...flags], { env: options }).ended;
      const beforeAll = await rows(projectId);
      writeFileSync(local, `${original}approvalCode: true\n`);
      writeFileSync(seed, enrolled, { mode: 0o600 });
      const refused = await answer("yes");
      if (refused.ok) expect.unreachable(refused.output);
      expect(refused.output).toMatch(/Authenticator code/);
      expect((await script("--yes", digest("change"))).output).toMatch(/authenticator code/);
      rmSync(seed);
      writeFileSync(local, original);
      if (args[1] === "allow-questions")
        expect((await setting(projectId, "explain", hardDeny, options)).questions).not.toMatch(/enroll/);
      const preview = await script();
      if (preview.ok) expect.unreachable(preview.output);
      const reviewed = preview.output.match(/Digest: (sha256:[a-f0-9]{64})/)?.[1] ?? expect.unreachable(preview.output);
      if ((await script("--yes")).ok) expect.unreachable();
      const cancelled = await answer("no");
      if (cancelled.ok) expect.unreachable(cancelled.output);
      expect(cancelled.output).toMatch(/Type yes to confirm/);
      expect(await rows(projectId)).toStrictEqual(beforeAll);
      if (args[1] === "archive") {
        await operator.query("update public.projects set version=version+1 where id=$1", [projectId]);
        const stale = await script("--yes", reviewed);
        if (stale.ok) expect.unreachable(stale.output);
        expect(stale.output).toMatch(/Project version .*\nDigest: sha256:/);
        if (stale.output.includes(reviewed)) expect.unreachable();
      }
      const result = args[1] === "add" ? await script("--yes", reviewed) : await answer("yes");
      if (!result.ok) expect.unreachable(result.output);
      expect(result.output).toMatch(/"disposition": "applied"/);
    }
    expect(await lifecycle(projectId)).toBe(4);
  });

  // Why: both commands change the same state, and an archive can't be taken back.
  it("a stop during the review of an archive wins, and a stopped project is archived for good", async () => {
    const { projectId, file, run } = project("archive-stopped");
    await run();
    const { credentials, code, review } = await archiving(testCleanups, projectId, file);
    const folder = mkdtempSync(join(root, "control-"));
    const bootId = crypto.randomUUID();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const { instanceId } = login.value.actor;
    const control = async (variant: "suspend" | "resume") => {
      const [row] = (await operator.query("select version from public.projects where id=$1", [projectId])).rows;
      const file = join(folder, `${projectId}.control.json`);
      const input = { projectId, bootId, instanceId, channel: "cli", commandId: variant, variant };
      writeFileSync(file, JSON.stringify({ ...input, expectedRevision: String(row?.version) }), { mode: 0o600 });
      const env = { ...credentials, FACTORY_BOOT_ID: bootId, FACTORY_PROJECTS: projectId };
      return start(["control", file], { env }).ended;
    };
    const archive = ["launcher", "archive", projectId];
    const overtaken = await review(archive);
    const stop = await control("suspend");
    if (!stop.ok) expect.unreachable(stop.output);
    overtaken.child.stdin.end(`${code()}\n`);
    expect((await overtaken.ended).output).toMatch(/project changed\. Review the archive again/);
    expect(await lifecycle(projectId)).toBe(3);

    const next = await review(archive);
    next.child.stdin.end(`${code()}\n`);
    const { ok, output } = await next.ended;
    if (!ok) expect.unreachable(output);
    expect(await lifecycle(projectId)).toBe(4);
    expect((await control("resume")).output).toMatch(/archived/);
    expect(await lifecycle(projectId)).toBe(4);
  });

  it("permanent archive rechecks work after confirmation, replays offline and keeps the rejected diff readable", async () => {
    const { projectId, file, run, refused } = project("archive");
    await run();
    await rejectedChange(projectId);
    const { secrets, credentials, env, code, review } = await archiving(testCleanups, projectId, file);
    const args = ["launcher", "archive", projectId, "--command-id", "archive-one"];
    const attempt = () => start(args, { env }).ended;
    await operator.query("update public.projects set version=7 where id=$1", [projectId]);
    // A crashed launcher can leave a worker behind after releasing its lock.
    writeFileSync(join(root, "ps"), "#!/bin/sh\necho today\n", { mode: 0o700 });
    writeFileSync(join(root, "running.json"), JSON.stringify([{ name: "worker", pid: process.pid, since: "today" }]));
    expect((await attempt()).output).toMatch(/earlier start still runs/);
    writeFileSync(join(root, "running.json"), "[]");
    const first = await review(args);
    try {
      expect((await attempt()).output).toMatch(/Another start/);
      await within(projectId, `update public.approvals set state='approved'`);
    } finally {
      first.child.stdin.end(`${code()}\n`);
    }
    expect((await first.ended).output).toMatch(/approval rejected/);
    const waiting = (await attempt()).output;
    expect(waiting).toMatch(/approval rejected/);
    expect(waiting).not.toMatch(/settled yet/);
    // Waiting may not help with this one, so the refusal has to say it.
    await within(
      projectId,
      `insert into public.run_fences values ('${projectId}','ended',2,null,'attempt','stop',false,'{"tag":"stopped","runId":"ended"}',2);
     insert into public.runs values ('${projectId}','ended','finished','stage','assignment','provider',null);
     insert into public.attempts values ('${projectId}','ended',1,'attempt');
     insert into public.turns values ('${projectId}','assignment',1,'ended',1,'attempt','[]',true)`,
    );
    expect((await attempt()).output).toMatch(/turn ended\..*can't be settled yet/);
    await within(
      projectId,
      "delete from public.turns; delete from public.attempts; delete from public.runs; delete from public.run_fences",
    );
    expect(await lifecycle(projectId)).toBe(2);
    await within(projectId, "update public.approvals set state='denied'");
    await within(
      projectId,
      `insert into public.intakes values
    ('${projectId}','start','tracker','issue',1,'finished','task','{"disposition":"admitted"}','{"tracker":{"teamId":"team","stateId":"todo"}}',null,null,now());
    insert into public.tracker_updates values ('${projectId}','finished','start','started','todo','working','verifying',null,1,null)`,
    );
    expect((await attempt()).output).toMatch(/tracker_update finished/);
    const { db, scope } = await open("gateway", projectId);
    try {
      if (!scope.ok) expect.unreachable();
      expect(await settleDisabledUpdates(scope.value, () => false)).toStrictEqual([
        { itemId: "finished", desired: "started", reason: "status_updates_off" },
      ]);
    } finally {
      await db.close();
    }
    const next = start(args, { env, terminal: true });
    next.child.stdin.end(`${code()}\n`);
    const { ok, output } = await next.ended;
    if (!ok) expect.unreachable(output);
    expect(output).toMatch(/permanently.*\nProject version 7 → 8\nCommand archive-one/);
    const receipt = JSON.parse(output.slice(output.indexOf("{")));
    if (receipt.disposition !== "applied") expect.unreachable();
    if (receipt.resultingRef.revision !== "8") expect.unreachable();
    expect(await lifecycle(projectId)).toBe(4);
    await operator.query(`set app.project_id='${projectId}'`);
    expect(
      (await operator.query("select operation,old_revision::int,new_revision::int from public.project_changes")).rows,
    ).toStrictEqual([{ operation: "archive", old_revision: 7, new_revision: 8 }]);
    await operator.query("reset app.project_id");
    const replay = await attempt();
    if (!replay.ok) expect.unreachable(replay.output);
    expect(JSON.parse(replay.output)).toStrictEqual(receipt);
    expect(await refused()).toMatch(/archived/);
    // Its services can still open it for its history. A worker left behind must not publish its build again.
    const worker = spawnSync(process.execPath, ["../worker/src/main.ts"], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...environment(),
        ...credentials,
        PGDATABASE: "factory",
        FACTORY_PROJECTS: projectId,
        FACTORY_SCANNER: "/unused",
        FACTORY_APPROVAL_CODE: "false",
      },
    });
    if (worker.status !== 1) expect.unreachable();
    expect(worker.stderr).toMatch(/is not active/);

    mkdirSync(join(secrets, "runner"), { mode: 0o700 });
    writeFileSync(join(secrets, "runner/key"), "synthetic-runner-key", { mode: 0o600 });
    const scanner = execFileSync(
      process.execPath,
      [new URL("../../../packages/platform/scan/scripts/fetch-gitleaks.ts", import.meta.url).pathname],
      { encoding: "utf8" },
    ).trim();
    const server = spawn(process.execPath, ["src/main.ts"], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...environment(),
        ...credentials,
        FACTORY_API_PORT: "0",
        FACTORY_SCANNER: scanner,
        FACTORY_ARCHIVED_PROJECTS: projectId,
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const closed = once(server, "close");
    testCleanups.push(async () => {
      server.kill();
      await closed;
    });
    const [line] = await Promise.race([once(createInterface({ input: server.stdout }), "line"), closed]);
    const address = /^Listening on (http:\S+)$/.exec(String(line))?.[1];
    if (!address) expect.unreachable(String(line));
    const { ApiError, createClient } = await import("@acharapakha/factory-contracts/sdk");
    const history = createClient({ baseUrl: address, token, projectId });
    if ((await history.getAdmission()).draining !== true) expect.unreachable();
    const commandId = "reopen";
    if (!validateCommandId(commandId)) expect.unreachable();
    await expect(
      history.drainAdmission({
        commandId,
        schemaId: "urn:factory:intake:DrainAdmission:1",
        payload: { draining: false },
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => error instanceof ApiError && error.problem.code === "access_denied"));
    const { operations } = await history.getProjectCapabilities();
    if (!(operations.includes("GetAdmission") && !operations.includes("DrainAdmission"))) expect.unreachable();
    const result = spawnSync(process.execPath, ["../cli/src/main.ts", "--project", projectId, "diff", "rejected"], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      timeout: 30_000,
      env: { FACTORY_API_URL: address, FACTORY_TOKEN: token, FACTORY_STATE_DIR: root, PATH: process.env.PATH },
    });
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(result.stdout).toMatch(/^\+new$/m);
  });

  it("find requires package hosts only for listed access", async () => {
    const { file, run } = project("first");
    await run();
    const packageHosts = ["registry.npmjs.org"];
    const open = await find(file, "Docs", { packageHosts }, "open");
    expect((await readDraft(open.draft)).launch.internet).toBe("open");

    const blocked = await find(file, "Docs", { packageHosts }, []);
    expect(blocked.found).toStrictEqual({ ok: false, code: "package_hosts_missing", missingHosts: packageHosts });
    expect(existsSync(blocked.draft)).toBe(false);

    const approved = await find(file, "Docs", { packageHosts }, packageHosts);
    expect(approved.found).toMatchObject({ ok: true, packageHosts, approvedHosts: packageHosts });
    expect((await readDraft(approved.draft)).launch).toMatchObject({ internet: "listed", allowedHosts: packageHosts });
  });

  it("find changes the repository and team while keeping review, profiles and effective denies", async () => {
    const { file, write, run } = project("first");
    const bindings = { lead: { chain: ["main"] }, validator: { chain: ["second"] } };
    const settings = `"project.bindings.{role}": ${JSON.stringify(bindings)}
  policy.protected_paths: ["**/secrets/**", "tools/release/**"]
  project.parallelism.max_sessions: 1`;
    const configure = (deny: boolean) => {
      write(settings + (deny ? "\n  policy.hard_deny: [effect:git_push]" : ""), "ticket_with_review");
      appendFileSync(
        file,
        `profiles:
  second: { provider: claude, model: test, effort: high, modelClass: review }
allowedHosts: [docs.example.org]
approvalCode: false
criticalPaths: ["**/keys/**", "local/**"]
helpers: true
`,
      );
    };
    configure(true);
    await run();
    configure(false);
    await run();
    const { draft, projectId, found } = await find(file);
    expect(found).toStrictEqual({
      ok: true,
      repository: "octo/docs",
      account: "author",
      baseBranch: "trunk",
      team: { key: "DOC", name: "Docs" },
      profile: "main",
      model: "claude-test-1",
      effort: "high",
      workType: "ticket_with_review",
      allowedHosts: [],
      approvedHosts: [],
      skippedPaths: ["tools/release/**", "local/**"],
    });
    const { project: next, launch } = await readDraft(draft);
    if (next.projectId !== projectId) expect.unreachable();
    if (next.workType !== "ticket_with_review") expect.unreachable();
    expect(next.bindings).toStrictEqual(bindings);
    expect(next.profiles.second).toStrictEqual({
      provider: "claude",
      model: "test",
      effort: "high",
      modelClass: "review",
    });
    expect(next.allowedTeamIds).toStrictEqual(["new-team"]);
    expect(next.configuration.repos).toStrictEqual([
      {
        repoId: "main",
        codeHostInstanceId: "github:gh:github.com:author",
        externalRepoId: "octo:docs",
        baseRef: "trunk",
      },
    ]);
    expect(next.configuration.connectors.map((c) => c.connectorInstanceId)).toStrictEqual([
      "github:gh:github.com:author",
      "linear:agent:org:example",
    ]);
    if (next.settings["project.parallelism.max_sessions"] !== 1) expect.unreachable();
    if (!next.settings["policy.hard_deny"]?.includes("effect:git_push")) expect.unreachable();
    if (next.settings["policy.hard_deny"]?.some((entry) => entry.startsWith("skill:") || entry.startsWith("tool:")))
      expect.unreachable();
    expect(next.settings[protectedPaths]).toStrictEqual(["**/secrets/**"]);
    // A chat can ask for this draft, and only the owner's own line may switch helpers on.
    expect(launch).toStrictEqual({
      approvalCode: false,
      passthrough: false,
      reviewApproval: true,
      helpers: false,
      criticalPaths: ["**/keys/**"],
      internet: "listed",
      allowedHosts: [],
    });
    const missing = await find(file, "Other");
    expect(missing.found).toStrictEqual({ ok: false, code: "team_not_found", matches: [{ key: "DOC", name: "Docs" }] });
    if (existsSync(missing.draft)) expect.unreachable();
    // The refusal must be one that a client can be shown: it names at least two different teams and fits its record.
    const many = await find(file, "Many");
    const { ok, ...ambiguous } = many.found;
    if (ok !== false) expect.unreachable();
    if (ambiguous.code !== "team_ambiguous") expect.unreachable();
    if (!(ambiguous.matches.length > 100 && ambiguous.matches.length < 250)) expect.unreachable();
    if (
      !validateContract("urn:factory:projects:InstanceProjects:1", {
        acceptsProjects: true,
        projects: [
          {
            name: "docs",
            repository: "octo/docs",
            linearTeam: "Many",
            state: "refused",
            problem: { step: "checking", ...ambiguous },
          },
        ],
      }).ok
    )
      expect.unreachable();
    if (!(statSync(many.file).size < 63 * 1024)) expect.unreachable();
    expect((await find(file, "Same")).found).toStrictEqual({ ok: false, code: "linear_login" });
    write();
    const changed = await find(file);
    expect(changed.found).toStrictEqual({ ok: false, code: "project_files_invalid" });
    if (existsSync(changed.draft)) expect.unreachable();
  });

  // Why: a project keeps its profile name after its first ticket, and that name can be another project's too. Setup must
  // take the new profiles then, and it must be able to go back: the launcher does that whenever a change fails.
  it("a changed project gets its own model beside a shared profile name, and can go back", async () => {
    const { projectId, file, write, run } = project("edited");
    write("project.parallelism.max_sessions: 2", "ticket_with_review");
    withTracker(file, "linear:agent:org:example");
    await run();
    const item = (id: string, status: string) =>
      within(
        projectId,
        `insert into public.items_projection values ('${projectId}','${id}','ticket_with_review','${status}',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      );
    await item("done", "closed");
    const { draft, earlier, answer } = await edit(file, { linearTeams: ["Docs"], model: "claude-test-2" }, "main");
    const own = `p-${projectId.slice(0, 8)}`;
    expect(answer).toStrictEqual({ ok: true, ownProfile: own });
    expect(readFileSync(earlier, "utf8")).toBe(readFileSync(file, "utf8"));
    const stored = async () => {
      const { db, scope } = await open("worker", projectId);
      try {
        if (!scope.ok) expect.unreachable();
        const setup = await readProjectSetup(scope.value);
        const values = setup?.snapshot?.values;
        const lead = values?.["project.bindings.{role}"].lead?.chain[0] ?? "";
        return [lead, values?.["user.model_profiles.{id}"][lead]?.model, setup?.setup.allowedTeamIds];
      } finally {
        await db.close();
      }
    };
    const beforeAll = await stored();
    for (const [path, expected] of [
      [draft, [own, "claude-test-2", ["new-team"]]],
      [earlier, beforeAll],
      [draft, [own, "claude-test-2", ["new-team"]]],
    ] as const) {
      const { ok, output } = await start(["setup", path]).ended;
      if (!ok) expect.unreachable(output);
      expect<unknown>(await stored()).toStrictEqual(expected);
    }

    const inventory = async () => {
      const { ok, output } = await start(["inventory", projectId]).ended;
      if (!ok) expect.unreachable(output);
      const { projects }: { projects: { projectId: string; ticket?: string }[] } = JSON.parse(output);
      return projects.find((p) => p.projectId === projectId);
    };
    if ((await inventory())?.ticket !== undefined) expect.unreachable();
    await item("open", "running");
    if ((await inventory())?.ticket !== "open") expect.unreachable();
    const { ok, output } = await start(["setup", earlier]).ended;
    if (!(!ok && output.includes("still open"))) expect.unreachable(output);
    await within(projectId, "update public.items_projection set status='closed'");
  });

  it("an edit refuses what the file can't hold and a team of another organization", async () => {
    const { file, write } = project("not-edited");
    withTracker(file, "linear:agent:other:elsewhere");
    for (const [change, code] of [
      [{ linearTeams: ["Docs"] }, "team_not_found"],
      [{ effort: "HIGH" }, "model_choice_unavailable"],
      [{ workType: "research" }, "setup_failed"],
    ] as const) {
      const refused = await edit(file, change);
      expect(refused.answer).toStrictEqual({ ok: false, code });
      if (existsSync(refused.draft)) expect.unreachable();
    }
    const bindings = { lead: { chain: ["main"] }, validator: { chain: ["second"] } };
    write(`"project.bindings.{role}": ${JSON.stringify(bindings)}`, "ticket_with_review");
    appendFileSync(file, "profiles:\n  second: { provider: claude, model: test, effort: high, modelClass: review }\n");
    expect((await edit(file, { model: "claude-test-2" })).answer).toStrictEqual({ ok: false, code: "custom_profiles" });
  });

  it("a completed lookup survives a pool close failure", async () => {
    const { file, run } = project("close");
    await run();
    const completed = await find(file, "Docs", { fail: "close" });
    if (completed.found.ok !== true) expect.unreachable();
    await readDraft(completed.draft);
  });

  it("suspended and archived projects cannot supply drafts", async () => {
    const { file, projectId, run } = project("pattern");
    await run();
    for (const lifecycle of [3, 4]) {
      await operator.query("update public.projects set lifecycle=$1 where id=$2", [lifecycle, projectId]);
      const refused = await find(file);
      expect(refused.found).toStrictEqual({ ok: false, code: "project_files_invalid" });
      if (existsSync(refused.draft)) expect.unreachable();
    }
  });

  it("a list of skipped paths must fit in the stored answer even after JSON escaping", async () => {
    const { file, run } = project("long-path");
    await run();
    // Each path is valid, and the file is small enough. Only the escaped answer is too long.
    const paths = Array.from({ length: 40 }, (_, index) => `'${index}${"\\".repeat(1000)}'`);
    appendFileSync(file, `criticalPaths: [${paths.join(", ")}]\n`);
    const refused = await find(file);
    expect(refused.found).toStrictEqual({ ok: false, code: "project_files_invalid" });
    if (existsSync(refused.draft)) expect.unreachable();
  });

  // Stop setup between the layer and its snapshot, then repeat it with the same file.
  it("the source of an unserved deny survives an interrupted setup and an unchanged retry", async () => {
    const { projectId, file, run, write } = project("sources");
    write("session.skills: [extra_skill]");
    const env = { FACTORY_HOST_ID: "interrupted" };
    const sources = "select revision::int,added_entries from public.project_deny_sources";
    await operator.query("begin");
    try {
      await operator.query(`set local app.project_id='${projectId}'`);
      await operator.query("select pg_advisory_xact_lock(hashtextextended('machine:interrupted',1))");
      const running = start(["setup", file], { env });
      testCleanups.push(() => running.child.kill());
      for (const deadline = Date.now() + 30_000; !(await operator.query(sources)).rows.length; ) {
        if (!(Date.now() < deadline)) expect.unreachable("No project layer was committed");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      running.child.kill("SIGKILL");
      if ((await running.ended).ok) expect.unreachable();
      expect((await operator.query("select from public.settings_snapshots")).rows).toStrictEqual([]);
    } finally {
      await operator.query("rollback");
    }
    await run({ env });
    const rows = await inside(projectId, sources);
    if (rows.length !== 1) expect.unreachable();
    if (rows[0]?.revision !== 1) expect.unreachable();
    if (!(Array.isArray(rows[0]?.added_entries) && rows[0].added_entries.includes("skill:extra_skill")))
      expect.unreachable();
  });

  // Why: the list of denials only grew, so a project set up before the factory shipped a skill would never get it.
  it("the next setup takes back its own denial of a skill that now ships, and no other one", async () => {
    const { projectId, file: path, run, write } = project("skills");
    const file = `policy.hard_deny: ["skill:tdd"]
  policy.protected_paths: ["skill:least-change"]
  session.skills: [extra_skill]`;
    write(file);
    await run({ noSkills: true });
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const read = async () => {
      const release = await readRuntimeRelease(context);
      const values = (await readProjectSetup(context))?.snapshot?.values;
      if (!(release && values)) expect.unreachable();
      const denied = ["least-change", "tdd", "extra_skill"].filter((name) =>
        values[hardDeny].includes(`skill:${name}`),
      );
      return { skills: release.manifest.skills.map(({ family }) => family), denied, values };
    };
    const beforeAll = await read();
    expect([beforeAll.skills, beforeAll.denied]).toStrictEqual([[], ["least-change", "tdd", "extra_skill"]]);
    // The file named this denial once, so it stays even after the line is gone.
    write(file.replace('policy.hard_deny: ["skill:tdd"]\n  ', ""));
    await run();
    const afterAll = await read();
    expect([afterAll.skills, afterAll.denied]).toStrictEqual([
      ["least-change", "tdd"],
      ["tdd", "extra_skill"],
    ]);
    // Only denials can be taken back: a protected path with the same text stays.
    expect(afterAll.values["policy.protected_paths"]).toStrictEqual(beforeAll.values["policy.protected_paths"]);
    if (!afterAll.values["policy.protected_paths"].includes("skill:least-change")) expect.unreachable();

    appendFileSync(path, "approvalCode: true\n");
    // Only the owner's code can lift the one that stayed. A skill that doesn't ship isn't offered.
    const { env: credentials, code } = confirmation();
    const env = { ...credentials, FACTORY_PROJECT_FILE: path };
    const offer = (await setting(projectId, "explain", hardDeny, env)).questions;
    expect(offer).toMatch(/: skill:tdd\. To allow it, run .* 2$/);
    const allow = () => start(["settings", "allow-questions", projectId, "2"], { env, terminal: true });
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','busy','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    expect((await allow().ended).output).toMatch(/ticket is still open/);
    await within(projectId, "update public.items_projection set status='closed'");
    await resetCodes(projectId);
    const pending = allow();
    pending.child.stdin.end(`${code()}\n`);
    const answer = await pending.ended;
    if (!answer.ok) expect.unreachable(answer.output);
    expect(answer.output).toMatch(/for new tickets: skill:tdd\./);
    expect((await read()).denied).toStrictEqual(["extra_skill"]);
    await run();
    expect((await read()).denied).toStrictEqual(["extra_skill"]);
  });

  it("questions survive a deferred update until a setup that no longer serves them", async () => {
    const { projectId, file, run } = project("deferred");
    appendFileSync(file, "approvalCode: false\n");
    await run({ olderRelease: true });
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const snapshot = async () => {
      const stored = await readProjectSetup(context);
      if (!stored?.snapshot) expect.unreachable();
      return stored.snapshot;
    };
    const env = {
      FACTORY_PROJECT_FILE: file,
      FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"c".repeat(64)}`,
    };
    const offer = async () => (await setting(projectId, "explain", hardDeny, env)).questions;
    expect(await offer()).toBe(undefined);
    await run();
    const beforeAll = await snapshot();
    if (!beforeAll.values[hardDeny].includes(questionDeny)) expect.unreachable();
    await within(
      projectId,
      `insert into public.items_projection values ('${projectId}','busy','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    );
    expect(await run({ env })).toMatch(/FACTORY_SANDBOX_IMAGE=/);
    expect(await snapshot()).toStrictEqual(beforeAll);
    expect(await offer()).toMatch(/allow-questions .* 1/);
    const args = ["settings", "allow-questions", projectId, "1", "--command-id", "deferred"];
    const { output } = await start(args, { env }).ended;
    const reviewed = output.match(/Digest: (\S+)/)?.[1] ?? expect.unreachable(output);
    const result = await start([...args, "--yes", reviewed], { env }).ended;
    if (!result.ok) expect.unreachable(result.output);
    const afterAll = await snapshot();
    expect(afterAll.values).toStrictEqual({
      ...beforeAll.values,
      [hardDeny]: beforeAll.values[hardDeny].filter((entry) => entry !== questionDeny),
    });
    expect(afterAll.policyVersion).toBe(beforeAll.policyVersion);
    expect(await readTogether(context, (read) => read.questionsHeld("busy"))).toBe(true);
    await within(projectId, "update public.items_projection set status='closed'");
    await run({ env });
    const updated = await snapshot();
    expect(updated.provenance).toStrictEqual(afterAll.provenance);
    expect(updated.values["machine.providers.claude"].image).toBe(env.FACTORY_SANDBOX_IMAGE);
    expect(updated.values[hardDeny]).toStrictEqual(afterAll.values[hardDeny]);
    expect(updated.values["session.tools"]).toStrictEqual(afterAll.values["session.tools"]);
    const replay = await start(args, { env }).ended;
    if (!replay.ok) expect.unreachable(replay.output);
    expect(JSON.parse(replay.output).resultingRef).toStrictEqual(afterAll.snapshotRef);
    await run({ env, olderRelease: true });
    if (!(await snapshot()).values[hardDeny].includes(questionDeny)) expect.unreachable();
    expect(await offer()).toBe(undefined);
  });

  it("the owner's confirmed place holds after a restart and another setup, and an open ticket keeps its own", async () => {
    const { projectId, file, run } = project("place");
    appendFileSync(file, "approvalCode: false\n");
    await run();
    const env = { ...environment(), ...confirmation().env, FACTORY_PROJECT_FILE: file };
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const ticket = (id: string) =>
      within(
        projectId,
        `insert into public.items_projection values ('${projectId}','${id}','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      );
    /** What the services find, with connections of their own each time, as after a restart. */
    const found = async (itemId: string) => {
      const { db, scope } = await open("worker", projectId);
      try {
        if (!scope.ok) expect.unreachable();
        return { project: await readRunPlace(scope.value), ticket: await readTicketPlace(scope.value, itemId) };
      } finally {
        await db.close();
      }
    };
    const move = async (words: string[], wish: Pick<PlaceWish, "place"> & Partial<PlaceWish>, commandId: string) => {
      if (!validateCommandId(commandId)) expect.unreachable();
      const db = openRepositories(service);
      try {
        const sources = placeSources(env, "darwin");
        const asked = { projectId, commandId, ...wish };
        const shown = await reviewPlace(db, login.value, asked, sources.file, sources.computer);
        if (!("digest" in shown)) expect.unreachable();
        const args = [projectId, ...words, "--command-id", commandId];
        // Nobody was shown these words yet, so their digest alone confirms nothing.
        await expect(placeCommand([...args, "--yes", shown.digest], env, "darwin")).rejects.toThrow(/closed/);
        await expect(placeCommand(args, env, "darwin")).rejects.toThrow(/repeat with --command-id/);
        const wrong = `sha256:${"0".repeat(64)}`;
        await expect(placeCommand([...args, "--yes", wrong], env, "darwin")).rejects.toThrow(/digest differs/);
        return JSON.parse(await placeCommand([...args, "--yes", shown.digest], env, "darwin"));
      } finally {
        await db.close();
      }
    };
    /** The project's row from the services, opened anew in a process of their own on the same database. */
    const reopened = async () => {
      const folder = realpathSync(mkdtempSync(join(root, "reopened-")));
      const api = { ...apiEnvironment(projectId), FACTORY_BOOT_ID: crypto.randomUUID() };
      const ready = join(folder, "ready");
      const served = { bootId: api.FACTORY_BOOT_ID, served: [projectId], ready: [projectId] };
      writeFileSync(ready, JSON.stringify(served), { mode: 0o600 });
      const code = `
      import { openItems } from "./src/bindings/items.ts";
      import { unusedTracker } from "./tests/fixtures/trackers.ts";
      import { ownerLogin } from "./src/bindings/project-operator.ts";
      import { projectReadiness } from "./src/bindings/readiness.ts";
      const items = await openItems(process.env, unusedTracker, { approvalCode: false }, projectReadiness(process.env));
      try {
        const list = new Map(items.bindings).get("ListInstanceProjects");
        const clean = async () => true;
        console.log(JSON.stringify(await list(await ownerLogin(process.env), {}, {}, undefined, undefined, clean)));
      } finally {
        await items.close();
      }
    `;
      const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", code], {
        cwd: new URL("../", import.meta.url),
        env: { ...api, FACTORY_READINESS_FILE: ready, FACTORY_PROJECT_REQUESTS: folder },
        timeout: 30_000,
        encoding: "utf8",
      });
      return JSON.parse(stdout).projects[0];
    };
    await ticket("early");
    const commands = { test: "swift test" };
    const mac = ["mac", "--readable", "/usr/bin", "--test", "swift test"];
    await expect(placeCommand([projectId, ...mac], env, "linux")).rejects.toThrow(/only on a Mac/);
    expect(await move(mac, { place: "machine", readable: ["/usr/bin"], commands }, "to-mac")).toMatchObject({
      disposition: "applied",
    });
    await run();
    expect((await reopened()).place).toStrictEqual({
      current: "machine",
      source: "owner",
      file: "sandbox",
      readable: ["/usr/bin"],
      commands,
    });
    const access = { place: "machine", readable: ["/usr/bin"], commands, choices: 1 };
    expect(await found("early")).toMatchObject({ project: { place: "machine", file: "sandbox" }, ticket: undefined });
    await ticket("later");
    expect<unknown>((await found("later")).ticket).toStrictEqual(access);
    expect(await placeCommand([projectId], env)).toMatch(/last choice. The project file says in the sandbox/);

    // Why: the request of another device waits for the launcher, and the owner can revoke that device meanwhile.
    const phone = (await deviceLogins(logins, fileSecretStore).create("phone"))();
    const caller = await deviceLogins(logins, fileSecretStore).clientAuth(phone).authenticate();
    const commandId = "phone";
    if (!caller.ok || !validateCommandId(commandId)) expect.unreachable();
    const db = openRepositories(service);
    testCleanups.push(() => db.close());
    const back = { projectId, commandId, place: "sandbox" as const };
    const { file: read, computer } = placeSources(env, "darwin");
    const asked = await reviewPlace(db, caller.value, back, read, computer);
    if (!("change" in asked && (await offerProjectChange(asked.change, confirmationHost(db))).ok)) expect.unreachable();
    const challengeId = (await projectChangeOffered(asked.change, confirmationHost(db))) ?? expect.unreachable();
    await deviceLogins(logins, fileSecretStore).revoke("phone");
    await expect(
      runChange({ operation: "run_place", ...back }, env, asked.digest, "darwin", {
        caller: caller.value,
        challengeId,
      }),
    ).rejects.toMatchObject({ code: "identity_closed" });

    expect(await move(["sandbox"], { place: "sandbox" }, "back")).toMatchObject({ disposition: "applied" });
    expect(await found("later")).toMatchObject({ project: { place: "sandbox", choices: 2 }, ticket: access });
    expect((await found("early")).ticket).toBeUndefined();
    expect((await found("last")).ticket).toMatchObject({ place: "sandbox" });
    expect(
      (await inside(projectId, "select operation from public.project_changes order by new_revision")).map(
        ({ operation }) => operation,
      ),
    ).toStrictEqual(["run_on_machine", "run_in_sandbox"]);
  });

  it("only the owner's confirmed removal releases questions, once, for later tickets", async () => {
    const { projectId, file, write, run } = project("questions");
    const named = () => write("policy.hard_deny:\n    - effect:git_push\n    - tool:pipeline_ask");
    const omit = () => write("policy.hard_deny: [effect:git_push]\napprovalCode: true");
    named();
    await run();
    const { env: credentials, code } = confirmation();
    const env = { ...credentials, FACTORY_PROJECT_FILE: file };
    const args = ["settings", "allow-questions", projectId, "1", "--command-id", "questions"];
    const attempt = (words = args, extra = {}) => start(words, { env: { ...env, ...extra }, terminal: true });
    const refuse = async (why: RegExp, words = args, extra = {}) => {
      const { ok, output } = await attempt(words, extra).ended;
      if (ok) expect.unreachable(output);
      expect(output).toMatch(why);
      expect(output).not.toMatch(/Authenticator code/);
    };
    await refuse(/questions.yaml.*line 20/);
    if ((await setting(projectId, "explain", hardDeny, env)).questions !== undefined) expect.unreachable();
    if (!(await readDraft((await find(file)).draft)).project.settings[hardDeny]?.includes(questionDeny))
      expect.unreachable();
    omit();
    await refuse(/last setup/);
    await run();
    await run();
    await refuse(/read/, args, { FACTORY_PROJECT_FILE: `${file}.missing` });
    await refuse(/Set FACTORY_PROJECT_FILE to the project file in force/, args, { FACTORY_PROJECT_FILE: "" });
    await refuse(/revision/, [...args.slice(0, 3), "2"]);
    const origins = await inside(
      projectId,
      "select revision::int,file_entries,added_entries from public.project_deny_sources order by sequence",
    );
    expect(origins.map((r) => [r.revision, r.file_entries])).toStrictEqual([
      [1, ["effect:git_push", questionDeny]],
      [1, ["effect:git_push"]],
    ]);
    if (!(Array.isArray(origins[0]?.added_entries) && origins[0].added_entries.length)) expect.unreachable();
    const draft = await find(file);
    if ((await readDraft(draft.draft)).project.settings[hardDeny]?.includes(questionDeny)) expect.unreachable();
    expect(draft.found.questionNotice).toMatch(/pipeline_ask/);
    const { db, scope } = await open("worker", projectId);
    testCleanups.push(() => db.close());
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    const beforeAll = await readProjectSetup(ctx);
    if (!beforeAll?.snapshot) expect.unreachable();
    const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const directory = openDirectory({
      ...service,
      password: { revealText: () => process.env.FACTORY_MIGRATOR_PASSWORD ?? "" },
    });
    testCleanups.push(() => directory.close());
    const { common, presets } = await loadPacks();
    const pack = { common: { ...common, hardDenyFloor: [...common.hardDenyFloor, questionDeny] }, presets };
    const defaults = { pack, image: environment().FACTORY_SANDBOX_IMAGE, dataRoot: data };
    const sourceFile = parseProjectFileWithLaunch(readFileSync(file, "utf8"), machineDefaults(defaults, pack));
    if (!sourceFile.ok) expect.unreachable();
    const read = async () => ({ project: sourceFile.value.project, name: "questions.yaml" });
    const changed = {
      ...defaults,
      pack: { common: { ...common, commonTools: [...common.commonTools, "new_tool"] }, presets },
    };
    const offered = await questionOffer(db, login.value, projectId, changed, read);
    expect(offered).toStrictEqual({ revision: 1, removals: [questionDeny] });
    expect(await questionOffer(db, login.value, projectId, defaults, read)).toBe(undefined);
    const commandId = "pack";
    if (!validateCommandId(commandId)) expect.unreachable();
    const input = { projectId, commandId, expectedRevision: 1 };
    const noCode = async () => expect.unreachable("Asked for a code");
    await expect(allowQuestions(db, directory, login.value, input, defaults, noCode, read)).rejects.toThrow(
      expect.toSatisfy((error: unknown) => error instanceof QuestionRefusal && /pack forbids/.test(error.sentence)),
    );
    const revision = await readSettingsLayer(ctx, { layer: "project", subjectId: projectId });
    if (!revision) expect.unreachable();
    for (const [index, values] of [
      {},
      { ...revision.values, [hardDeny]: revision.values[hardDeny]?.filter((x) => x !== questionDeny) ?? [] },
    ].entries()) {
      await expect(
        recordSettingsLayer(
          ctx,
          { workflowId: `drop-${index}`, effectSeq: 0 },
          {
            layer: "project",
            subjectId: projectId,
            expectedRevision: 1,
            effectiveFrom: new Date().toISOString(),
            values,
          },
        ),
      ).rejects.toThrow(/deny_entry_dropped/);
    }
    const unenrolled = confirmation().env;
    rmSync(join(unenrolled.FACTORY_SECRETS_ROOT, "stepup/owner"));
    expect((await setting(projectId, "explain", hardDeny, { ...env, ...unenrolled })).questions).toMatch(
      /stepup enroll/,
    );
    await refuse(/stepup enroll/, args, unenrolled);
    const offer = await setting(projectId, "explain", hardDeny, env);
    expect(offer.questions).toMatch(/allow-questions .* 1/);
    const devices = deviceLogins(logins, fileSecretStore);
    const chat = (await devices.create("question-chat", undefined, undefined, true))();
    await refuse(/not a delegated one/, args, { FACTORY_TOKEN: chat });
    const grant = `update public.project_grants set grant_kind=$2 where target_project_id=$1 and principal_id=(
    select principal_id from public.project_grants where target_project_id='00000000-0000-4000-8000-000000000000' and grant_kind=1)`;
    await operator.query(grant, [projectId, 2]);
    try {
      await refuse(/login of its owner/);
    } finally {
      await operator.query(grant, [projectId, 1]);
    }
    const serviceLogin: ClientPrincipal = {
      kind: "client",
      actor: services.worker,
      origin: "connector",
      verifiedOwnerChannel: false,
      sessionId: "service",
      principalScopeId: "worker",
      accountId: "worker",
      clientId: "worker",
    };
    await expect(allowQuestions(db, directory, serviceLogin, input, changed, noCode, read)).rejects.toThrow(
      /not_owner/,
    );

    const reviewing = async (words: string[], extra = {}) => {
      const pending = attempt(words, extra);
      testCleanups.push(() => pending.child.kill());
      await Promise.race([
        pending.ended.then((r) => expect.unreachable(r.output)),
        new Promise<void>((resolve) =>
          pending.child.stdout.on("data", (text) => {
            if (String(text).includes("Authenticator code")) resolve();
          }),
        ),
      ]);
      return pending;
    };
    const instance = await db.resolveScope(login.value, "_instance");
    if (!instance.ok) expect.unreachable();
    const shared = instance.value;
    // A correct code cannot confirm a challenge for another change or one that has expired.
    for (const foreign of [true, false]) {
      await resetCodes(projectId);
      const fresh = confirmation();
      const prompt = await reviewing(args, fresh.env);
      await stepUpStore(shared).store.transact(({ pending }) => {
        if (pending.size !== 1) expect.unreachable();
        for (const [id, challenge] of pending)
          pending.set(
            id,
            foreign
              ? { ...challenge, aggregateDigest: digest("another change") }
              : { ...challenge, issuedAt: challenge.issuedAt - 300_000 },
          );
      });
      prompt.child.stdin.end(`${fresh.code()}\n`);
      const answer = await prompt.ended;
      if (answer.ok) expect.unreachable(answer.output);
      expect(answer.output).toMatch(foreign ? /incorrect or has already been used/ : /expired/);
    }
    expect(await readProjectSetup(ctx)).toStrictEqual(beforeAll);
    expect(await inside(projectId, "select from public.project_changes")).toStrictEqual([]);
    await resetCodes(projectId);
    const wrong = attempt();
    wrong.child.stdin.end("recovery-code\n");
    expect((await wrong.ended).output).toMatch(/six digits/);
    expect(await inside(projectId, "select from public.command_receipts")).toStrictEqual([]);
    const pending = await reviewing(args);
    const spent = code();
    // A start has locked the project but has not committed its intake yet.
    await operator.query("begin");
    try {
      await operator.query(`set local app.project_id='${projectId}'`);
      await operator.query("select from public.projects where id=$1 for share", [projectId]);
      pending.child.stdin.end(`${spent}\n`);
      const blocked = "select from pg_locks where not granted and pg_blocking_pids(pid) @> array[pg_backend_pid()]";
      for (const deadline = Date.now() + 30_000; !(await operator.query(blocked)).rows.length; ) {
        if (!(Date.now() < deadline)) expect.unreachable("The command did not wait for the start");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await operator.query(
        `insert into public.intakes values ('${projectId}','fresh','source','one',1,'waiting','task','{"disposition":"observed"}','{}',null,null,now());
    insert into public.items_projection values ('${projectId}','running','ticket_with_review','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      );
      await operator.query("commit");
    } finally {
      await operator.query("rollback");
    }
    const answer = await pending.ended;
    if (!answer.ok) expect.unreachable(answer.output);
    expect(answer.output).toMatch(/Open tickets.*without/);
    const afterAll = await readProjectSetup(ctx);
    if (!afterAll?.snapshot) expect.unreachable();
    expect(afterAll.snapshot.values).toStrictEqual({
      ...beforeAll.snapshot.values,
      [hardDeny]: beforeAll.snapshot.values[hardDeny].filter((x) => x !== questionDeny),
    });
    expect(afterAll.snapshot.policyVersion).toBe(beforeAll.snapshot.policyVersion);
    expect(afterAll.snapshot.snapshotHash).not.toBe(beforeAll.snapshot.snapshotHash);
    expect(
      await inside(projectId, "select item_id,revision::int from public.question_holds order by item_id"),
    ).toStrictEqual([
      { item_id: "running", revision: 1 },
      { item_id: "waiting", revision: 1 },
    ]);
    expect((await setting(projectId, "history", hardDeny)).changes[0]).toMatchObject({
      removals: [questionDeny],
      reason: "owner_allowed_questions",
      revision: 2,
      writer: beforeAll.ownerLayer?.subjectId,
      snapshots: { before: beforeAll.snapshot.snapshotRef.id, after: afterAll.snapshot.snapshotRef.id },
    });
    const replay = await attempt(args, { FACTORY_PROJECT_FILE: "" }).ended;
    if (!replay.ok) expect.unreachable(replay.output);
    expect(replay.output).not.toMatch(/Authenticator code/);
    await refuse(/different input/, args.with(3, "2"));
    await refuse(/own list/, args.with(3, "2").with(5, "next"));
    await within(
      projectId,
      "update public.items_projection set status='closed'; update public.intakes set record='{\"disposition\":\"dismissed\"}'",
    );
    await run();
    expect((await readProjectSetup(ctx))?.snapshot).toStrictEqual(afterAll.snapshot);
    named();
    await run();
    await refuse(/line 20/, args.with(3, "3").with(5, "again"));
    omit();
    await run();
    const reuse = attempt(args.with(3, "3").with(5, "again"));
    reuse.child.stdin.end(`${spent}\n`);
    expect((await reuse.ended).output).toMatch(/incorrect or has already been used/);
    const again = attempt(args.with(3, "3").with(5, "again"));
    again.child.stdin.end(`${code()}\n`);
    const result = await again.ended;
    if (!result.ok) expect.unreachable(result.output);
    if ((await inside(projectId, "select from public.project_changes")).length !== 2) expect.unreachable();

    // The installation copy can move while the prompt is on screen.
    named();
    await run();
    omit();
    await run();
    const source = { layer: "user", subjectId: login.value.actor.actorId } as const;
    const advance = async (deny: boolean) => {
      const current = await readSettingsLayer(shared, source);
      if (!current) expect.unreachable();
      await recordSettingsLayer(
        shared,
        { workflowId: `questions-user-${current.revision}`, effectSeq: 0 },
        {
          ...source,
          expectedRevision: current.revision,
          effectiveFrom: new Date().toISOString(),
          values: {
            ...current.values,
            ...(deny && { [hardDeny]: [...(current.values[hardDeny] ?? []), questionDeny] }),
          },
        },
      );
    };
    const last = args.with(3, "5").with(5, "race");
    await advance(false);
    await refuse(/older copy/, last);
    await run();
    const pinned = await readProjectSetup(ctx);
    await resetCodes(projectId);
    const race = confirmation();
    const waiting = await reviewing(last, race.env);
    await advance(true);
    waiting.child.stdin.end(`${race.code()}\n`);
    const denied = await waiting.ended;
    if (denied.ok) expect.unreachable(denied.output);
    expect(denied.output).toMatch(/user layer forbids/);
    await refuse(/user layer forbids/, last);
    if ((await setting(projectId, "explain", hardDeny, env)).questions !== undefined) expect.unreachable();
    expect(await readProjectSetup(ctx)).toStrictEqual(pinned);
    if ((await inside(projectId, "select from public.project_changes")).length !== 2) expect.unreachable();
    if ((await inside(projectId, "select from public.command_receipts")).length !== 2) expect.unreachable();
  });
});
