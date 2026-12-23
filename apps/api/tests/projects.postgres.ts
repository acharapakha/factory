import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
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
import { after, before, test } from "node:test";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import {
  type ProjectId,
  validateCommonPackDefaults,
  validateItemId,
  validateLaunchContent,
  validatePolicyPreset,
  validateProjectId,
  validateRoleDefinition,
  validateSessionAssembly,
  validateToolCatalogueEntry,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { SERVED_TOOLS, serviceIdentities } from "@acharapakha/factory-features/projects/api";
import { promotionActivities } from "@acharapakha/factory-features/promotion/activities";
import { schedulingActivities } from "@acharapakha/factory-features/scheduling/activities";
import { type AssemblyHost, recordAssembly } from "@acharapakha/factory-features/session/activities";
import { takeSnapshot } from "@acharapakha/factory-features/settings/activities";
import {
  fenceAttempt,
  openRepositories,
  readActiveRelease,
  readCapacityPools,
  readProjectSetup,
  readRuntimeRelease,
  readSettingsLayer,
  recordItemTransition,
  recordSettingsLayer,
} from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { parse } from "yaml";

const root = realpathSync(mkdtempSync(join(tmpdir(), "project-setup-")));
const data = join(root, "data");
const logins = join(root, "logins");
for (const path of [data, logins]) mkdirSync(path, { mode: 0o700 });
chmodSync(root, 0o700);
const services = serviceIdentities("local");
// Stands for the installed program. Setup asks for its version and never starts a session.
const program = join(root, "claude");
writeFileSync(program, "#!/bin/sh\necho '2.0.0 (Claude Code)'\n", { mode: 0o755 });

/** The real command with a stand-in for GitHub, and for Temporal unless it runs. One of them can fail or wait. */
const command = `
  import { mkdirSync } from "node:fs";
  import { once } from "node:events";
  import { projectCommand, setupMessage } from "./src/bindings/projects.ts";
  const { args, fail, wait, live } = JSON.parse(process.argv[1]);
  const broken = async () => { throw new Error("driver said gho_synthetic_canary"); };
  const outside = {
    async copy({ repo }, branch, path) {
      if (fail === "copy") return broken();
      if (wait) {
        process.stdout.write("copying\\n");
        process.stdin.resume();
        await once(process.stdin, "end");
      }
      if (repo.owner + "/" + repo.name + " " + branch !== "octo/widget main") return broken();
      mkdirSync(path, { recursive: true, mode: 0o700 });
    },
    ...(fail === "namespace" ? { namespace: broken } : live ? {} : { namespace: async () => {} }),
  };
  try {
    console.log(await projectCommand(args, process.env, outside));
  } catch (error) {
    console.error(setupMessage(error));
    process.exitCode = 1;
  }`;
interface Conditions {
  fail?: "copy" | "namespace";
  wait?: boolean;
  env?: Record<string, string>;
}
function start(args: string[], { env, ...conditions }: Conditions = {}) {
  const input = JSON.stringify({ args, live: process.env.TEMPORAL_ADDRESS !== undefined, ...conditions });
  const child = spawn(process.execPath, ["--input-type=module", "--eval", command, input], {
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
      assert.ok(!output.includes(secret), "The output holds a secret");
    return { ok: code === 0, output };
  });
  return { child, ended };
}
const operator = await operatorClient();
const canary = "gho_synthetic_canary";
let token = "";
before(async () => {
  token = (await deviceLogins(logins, fileSecretStore).create("desk"))();
});
after(async () => {
  await operator.end();
  rmSync(root, { recursive: true, force: true });
});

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
  FACTORY_DATA_ROOT: data,
  FACTORY_HOST_ID: "mac",
  FACTORY_INSTANCE_ID: "local",
  FACTORY_WORKFLOW_BUILD: "build-1",
  FACTORY_CLAUDE_PROGRAM: program,
  FACTORY_CLAUDE_MODEL: "claude-test-1",
  FACTORY_CLAUDE_EFFORT: "high",
  FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
});
/** One project file with its command. */
function project(name: string) {
  const projectId: string = crypto.randomUUID();
  assert.ok(validateProjectId(projectId));
  const file = join(root, `${name}.yaml`);
  const write = (settings = "project.parallelism.max_sessions: 1", repoId = "repo") =>
    writeFileSync(
      file,
      `projectId: ${projectId}
provider: claude
profileId: main
workType: ticket_without_validation
allowedTeamIds: [team]
configuration:
  configId: config
  repos:
    - repoId: ${repoId}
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
    assert.ok(ok, output);
    return output;
  };
  const refused = async (conditions?: Conditions) => {
    const { ok, output } = await start(["setup", file], conditions).ended;
    assert.ok(!ok, output);
    return output;
  };
  return { projectId, file, write, run, refused };
}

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
/** Every row with the transaction that wrote it last. A row that is written again gets another one. */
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
async function open(who: keyof typeof services, projectId: ProjectId) {
  const db = openRepositories(service);
  const scope = await db.resolveScope(services[who], projectId);
  return { db, scope };
}

// An operator repeats the command after every doubt, so a repetition must be free of effects.
test("a second run changes nothing, and only the project's own services can read it", async () => {
  const [first, second] = [project("first"), project("second")];
  const said = await first.run();
  assert.match(said, /restart the worker and the runner/);
  assert.ok(said.includes(first.projectId));
  const once = await rows(first.projectId);
  assert.equal(await first.run(), said);
  assert.deepEqual(await rows(first.projectId), once);
  assert.ok(existsSync(join(data, "sources", first.projectId, "repo")));

  await second.run();
  for (const name of ["worker", "gateway"] as const) {
    const { db, scope } = await open(name, first.projectId);
    assert.ok(scope.ok);
    assert.equal((await readProjectSetup(scope.value))?.setup.workType, "ticket_without_validation");
    // The reserved project holds every project's shared settings, so no service opens it.
    assert.equal((await db.resolveScope(services[name], "_instance")).ok, false);
    await db.close();
  }
  await operator.query("begin");
  await operator.query(`set local app.project_id='${second.projectId}'`);
  const { rows: seen } = await operator.query("select project_id from public.project_setups");
  await operator.query("rollback");
  assert.deepEqual(seen, [{ project_id: second.projectId }]);
  assert.deepEqual(readdirSync(join(data, "sources", second.projectId)), ["repo"]);
});

// A half-made project must stay closed, say which step is missing and be finished by the same command.
test("a failed step is named, keeps the project closed and can be repeated", async () => {
  const { projectId, run, refused } = project("failing");
  const steps: [string, Conditions][] = [
    ["temporal_route", { fail: "namespace" }],
    ["repository_copy", { fail: "copy" }],
    ["runtime_release", { env: { FACTORY_CLAUDE_PROGRAM: join(root, "missing") } }],
  ];
  for (const [step, conditions] of steps) {
    const text = await refused(conditions);
    assert.match(text, new RegExp(`failed at step ${step}.*isn't open yet`));
    assert.equal(await lifecycle(projectId), 5);
    const { db, scope } = await open("worker", projectId);
    assert.equal(scope.ok, false);
    await db.close();
  }
  await run();
  assert.equal(await lifecycle(projectId), 2);
  // An outage later on must not close a project that works.
  assert.match(await refused({ fail: "copy" }), /repository_copy.*stays active/);
  assert.equal(await lifecycle(projectId), 2);
});

// A crash leaves the rows without the rest, and an impatient operator starts the command twice.
test("a crash after the rows and two setups at once end in one project", async (t) => {
  const { projectId, run } = project("twice");
  await run();
  await operator.query("update public.projects set lifecycle=1 where id=$1", [projectId]);
  await run();
  assert.equal(await lifecycle(projectId), 2);
  // A project from before a service existed gets that service's grant by a repetition.
  await operator.query("delete from public.project_grants where target_project_id=$1 and grant_kind=2", [projectId]);
  await run();
  const { db, scope } = await open("gateway", projectId);
  assert.ok(scope.ok);
  await db.close();
  const other = project("parallel");
  const slow = start(["setup", other.file], { wait: true });
  t.after(() => slow.child.kill());
  await once(slow.child.stdout, "data");
  assert.match(await other.refused(), /Another project setup is running/);
  slow.child.stdin.end();
  assert.ok((await slow.ended).ok);
  assert.equal(await lifecycle(other.projectId), 2);
});

// Setup hands out access, so it must not serve a delegated or foreign login, reopen closed access or loosen a rule.
test("setup refuses other logins, closed identities, changed files and loosened settings", async () => {
  const { projectId, run, refused, write } = project("guarded");
  const store = deviceLogins(logins, fileSecretStore);
  const delegated = (await store.create("bot", "bridge"))();
  assert.match(await refused({ env: { FACTORY_TOKEN: delegated } }), /not a delegated one/);
  assert.match(await refused({ env: { FACTORY_TOKEN: "wrong" } }), /no valid login/);
  write(`policy.widen.{ruleId}:
    ship:
      widen: true
      targetKey: project.ship_gate.policy
      fromBaseline: always_ask
      toValue: two_way_auto
      reason: reviewed
      citationRef: evidence`);
  assert.match(await refused(), /line \d+: .*owner's proof/);
  assert.equal(await lifecycle(projectId), undefined);

  write();
  await run();
  write("project.parallelism.max_sessions: 2");
  assert.match(await refused(), /its file changed/);
  write();
  await operator.query(
    "update public.project_grants set state=2,revision=revision+1 where target_project_id=$1 and grant_kind=2",
    [projectId],
  );
  assert.match(await refused(), /never opens it again/);
  assert.match((await start(["archive", projectId]).ended).output, /isn't supported yet/);

  const foreign = project("foreign");
  await operator.query("insert into public.principals values (sha256('other'),1,1)");
  await operator.query(
    "insert into public.project_grants values (sha256('other'),'00000000-0000-4000-8000-000000000000',1,1,1)",
  );
  assert.match(await foreign.refused(), /belongs to another login/);
  assert.equal(await lifecycle(foreign.projectId), undefined);
  await operator.query("delete from public.project_grants where principal_id=sha256('other')");
});

const packages = new URL("../../../packages/", import.meta.url);
function shipped<T>(path: string, valid: (value: unknown) => value is T): T {
  const value: unknown = parse(readFileSync(new URL(path, packages), "utf8"));
  assert.ok(valid(value), path);
  return value;
}

// Nothing but this command prepares a project, so what it stores has to be enough for a first run.
test("a run of the small ticket type is admitted, gets its profile and is assembled from what setup stored", async (t) => {
  const { projectId, run } = project("runnable");
  // The owner forbids something for all projects before this one is set up.
  const directory = openRepositories(service);
  t.after(() => directory.close());
  const login = await deviceLogins(logins, fileSecretStore).clientAuth(token).authenticate();
  assert.ok(login.ok);
  const shared = await directory.resolveScope(login.value.actor, "_instance");
  assert.ok(shared.ok);
  const own = { layer: "user", subjectId: "owner" } as const;
  const before = await readSettingsLayer(shared.value, own);
  assert.ok(before);
  await recordSettingsLayer(
    shared.value,
    { workflowId: "owner-deny", effectSeq: 0 },
    {
      ...own,
      expectedRevision: before.revision,
      effectiveFrom: new Date().toISOString(),
      values: { ...before.values, "policy.hard_deny": ["skill:owner-denied"] },
    },
  );
  await run();
  const { db, scope } = await open("worker", projectId);
  t.after(() => db.close());
  assert.ok(scope.ok);
  const context = scope.value;
  const setup = await readProjectSetup(context);
  const release = await readActiveRelease(context);
  assert.ok(setup?.ownerLayer && setup.snapshot && release);
  const pinned = (await readRuntimeRelease(context))?.manifest.components ?? [];
  const digests = Object.fromEntries(
    pinned.filter(({ kind }) => kind === "work_type_pack").map(({ family, digest }) => [family, digest]),
  );
  const pools = await readCapacityPools(context, "main", "mac");
  assert.deepEqual(
    pools.map(({ totalSlots, provider }) => [totalSlots, provider]),
    [[1, "claude"]],
  );

  const common = shipped("packs/pack-core/defaults/common.yaml", validateCommonPackDefaults);
  const lead = shipped("packs/pack-core/roles/lead.yaml", validateRoleDefinition);
  const ticket = shipped("packs/pack-ticket/work-types/ticket-first.yaml", validateWorkTypePackEntry);
  const isTools = (value: unknown): value is { tools: unknown[] } =>
    typeof value === "object" && value !== null && "tools" in value && Array.isArray(value.tools);
  const catalogue = shipped("contracts/documents/mcp-catalogue.v1.json", isTools).tools.filter(
    validateToolCatalogueEntry,
  );
  const at = new Date().toISOString();
  const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
  const disabled = { adapter: "disabled", image: "disabled" };
  const defaults = {
    host: {
      providers: { claude: disabled, codex: disabled, agy: disabled },
      capabilities: [],
      artifactsRoot: join(data, "artifacts"),
      localDecisionEndpoint: "http://localhost",
      localDecisionModel: "none",
    },
    pack: { common, presets: [shipped("packs/pack-core/policy/presets/supervised.yaml", validatePolicyPreset)] },
  };
  // As the worker does it: a service can't open the reserved project that holds the owner's settings.
  const settings = { context, machineId: "mac", workTypes: [ticket], defaults };
  const snapshot: AssemblyHost["snapshot"] = (identity, request) => takeSnapshot(settings, identity, request);

  const itemId = "item";
  assert.ok(validateItemId(itemId));
  const promotion = promotionActivities({ context, workTypes: [{ packId: "ticket", entry: ticket }], snapshot });
  const scheduling = schedulingActivities({ context, hostId: "mac" });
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
  assert.ok(runtime.variant === "resolved");

  const { runId, attemptId } = aFence({ runId: "run", attemptId: "attempt" });
  const fence = await fenceAttempt(
    context,
    { projectId, runId, variant: "new_attempt", attemptId, requestId: "attempt" },
    testRunRules,
  );
  const { assignmentId } = aLogicalTurn();
  const { runtimeManifestRef, selectionRevision } = runtime;
  const choice = await scheduling["scheduling.chooseProfile.v1"]({
    ...stage,
    assignmentId,
    fence,
    runtimeManifestRef,
    selectionRevision,
  });
  assert.ok(choice.variant === "selected");
  assert.equal(choice.profileId, "main");
  const slot = { projectId, runId, assignmentId, fence, requestId: "slot", profileId: choice.profileId };
  assert.equal((await scheduling["scheduling.admit.v1"](slot)).variant, "granted");

  const files = new Map<string, unknown>();
  const receipt = await recordAssembly({
    context,
    packs: { common, roles: [lead], workTypes: [ticket], digests },
    catalogue,
    servedTools: SERVED_TOOLS,
    snapshot,
    workspace: async () => ({ repository: "repo", baseRevision: "a".repeat(40) }),
    artifacts: {
      async put(owner, bytes) {
        const digest = digestBytes(bytes);
        files.set(digest, JSON.parse(Buffer.from(bytes).toString()));
        return { ok: true, value: { projectId: owner, digest, size: bytes.byteLength } };
      },
    },
  }).run({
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
  });
  assert.ok(!("refused" in receipt), JSON.stringify(receipt));
  const assembly = files.get(receipt.assemblyDigest);
  const content = files.get(receipt.launchContentDigest);
  assert.ok(validateSessionAssembly(assembly) && validateLaunchContent(content));
  const tools = assembly.resolvedComponents.filter(({ kind }) => kind === "tool").map(({ family }) => family);
  assert.deepEqual(tools.toSorted(), SERVED_TOOLS);
  assert.deepEqual([content.model, content.effort, content.skills], ["claude-test-1", "high", []]);
  assert.equal(content.sandboxImageDigest, `sha256:${"b".repeat(64)}`);
  const { values } = await snapshot(
    { workflowId: "denies", effectSeq: 0 },
    { scope: { ...stage, runId, sessionId: "session" }, applyPoint: "next_turn" },
  );
  assert.ok(values["policy.hard_deny"].includes("skill:owner-denied"));
});
