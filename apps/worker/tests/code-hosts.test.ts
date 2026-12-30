import { afterEach, describe, expect, it, mock } from "bun:test";
import {
  appendFileSync,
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
import { githubEntry, githubReadGuide } from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import {
  type ChangeSummary,
  type ProjectConfiguration,
  validateApprovalEvidenceBundle,
  validateApprovalScope,
  validateItemId,
  validateSettingsSnapshot,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type BrokerApproval,
  type BrokerTransaction,
  brokerActivities,
  publicationFindings,
  readFailedMerge,
  readShipment,
} from "@acharapakha/factory-features/broker/activities";
import { acceptedLookup, shipActivities, shipStore } from "@acharapakha/factory-features/ship/activities";
import { acceptOwn, addOwn, findOwnConnector, type listOwn } from "@acharapakha/factory-platform/own";
import type { Reads } from "@acharapakha/factory-platform-db";
import * as platformDb from "@acharapakha/factory-platform-db";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { parse } from "yaml";
import { readCheckLog } from "../src/bindings/check-log.ts";
import { chooseCodeHost, codeHosts, loadCodeHosts, type WorkerHost } from "../src/bindings/code-hosts.ts";
import { shipping } from "../src/bindings/shipping.ts";
import { fixture, ids, service } from "./fixtures.ts";
import {
  baseRevision,
  change,
  headRevision,
  item,
  itemId,
  options,
  read,
  run,
  scope,
  stored,
} from "./shipping-fixture.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  mock.restore();
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

standInFor({
  git({ args }) {
    let at = 0;
    while (args[at] === "-c") at += 2;
    const command = args[at];
    const values = args.slice(at + 1).filter((arg) => !arg.startsWith("-"));
    if (command === "init") return {};
    if (command === "cat-file" && args.includes("-t"))
      return values[0] === baseRevision || values[0] === headRevision ? { stdout: "commit\n" } : { status: 128 };
    if (command === "merge-base" && args.includes("--is-ancestor"))
      return { status: values[0] === baseRevision && values[1] === headRevision ? 0 : 1 };
    throw new Error(`Unexpected git call: ${args.join(" ")}`);
  },
});

function ownGit(): NonNullable<Parameters<typeof listOwn>[1]> {
  let head = "";
  let staged = "";
  let committed = "";
  let commits = 0;
  return async (dir, args) => {
    const [command] = args;
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile() && !file.parentPath.startsWith(join(dir, ".git")))
      .map((file) => join(file.parentPath, file.name).slice(dir.length + 1));
    if (command === "init") writeFileSync(join(dir, ".git/HEAD"), "ref: refs/heads/main");
    else if (command === "add")
      staged = JSON.stringify(files.map((file) => [file, readFileSync(join(dir, file), "utf8")]));
    else if (command === "ls-files") {
      const stdout = files.map((file) => `${args.includes("--stage") ? "100644 " : ""}${file}\0`).join("");
      return { code: 0, stdout, bytes: Buffer.from(stdout) };
    } else if (command === "rev-parse") return { code: head ? 0 : 1, stdout: head, bytes: Buffer.from(head) };
    else if (command === "diff") return { code: staged === committed ? 0 : 1, stdout: "", bytes: Buffer.alloc(0) };
    else if (command === "commit") {
      head = (++commits).toString(16).padStart(40, "0");
      committed = staged;
    } else if (command === "log") {
      const stdout = `${head}\0${"1767323045"}\0Install guide code host\n`;
      return { code: 0, stdout, bytes: Buffer.from(stdout) };
    }
    return { code: 0, stdout: "", bytes: Buffer.alloc(0) };
  };
}

const pack: unknown = parse(
  readFileSync(
    new URL("../../../packages/packs/pack-ticket/work-types/ticket-with-review.yaml", import.meta.url),
    "utf8",
  ),
);

async function installGuideConnector(
  ownRoot: string,
  name: string,
  git: NonNullable<Parameters<typeof listOwn>[1]>,
  transform = (source: string) => source,
) {
  const guide = new URL("../../../packages/ports/guide/code-host/", import.meta.url);
  await addOwn(
    ownRoot,
    {
      kind: "connector",
      name,
      why: "Install guide code host",
      files: ["connector.yaml", "index.ts", "conformance.ts"].map((path) => {
        const source = readFileSync(new URL(path, guide), "utf8");
        return {
          path,
          bytes:
            path === "connector.yaml"
              ? `id: ${name}\nkind: code-host\n`
              : transform(source.replace('id: "code-host"', `id: "${name}"`)),
        };
      }),
    },
    git,
  );
}

async function shipHarness(host: WorkerHost, dataRoot: string) {
  const validItemId = itemId;
  if (!validateWorkTypePackEntry(pack) || !validateItemId(validItemId)) throw new Error("invalid pack");
  const repo = { owner: "example", name: "project", defaultBranch: "main" };
  const connectorInstanceId = "example:host";
  const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
  const cleanLabels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const context = { projectId: ids.projectId };
  const namespaces = new Map<string, { kind: string; id: string; subjectId?: string; body: unknown }>();
  const mirrorPath = join(dataRoot, ids.projectId, "host", "journal.git");
  mkdirSync(join(mirrorPath, "objects", "pack"), { recursive: true });

  const summary: ChangeSummary = {
    ...change,
    headRevision,
    diffDigest: digest(headRevision),
    labels: cleanLabels,
    files: [{ path: "source.ts", status: "added", additions: 1, deletions: 0, binary: false }],
  };
  const worker = shipping(
    {
      ...options,
      dataRoot,
      repository: { repoId: "repo", baseRef: "main", connectorInstanceId, place: { repo } },
      workTypes: [{ ...pack, definition: { ...pack.definition, typeId: "work" }, mergePolicy: "ship_gate" }],
    },
    {
      publishedTexts: async () => ({
        ok: true,
        value: { commits: [{ id: headRevision, message: "Ship with own code host" }], names: ["source.ts"], added: [] },
      }),
      changedFiles: async () => ({ ok: true, value: [{ path: "source.ts", change: "added" }] }),
    },
  );

  let approval: NonNullable<Awaited<ReturnType<Reads["approval"]>>> | null = null;
  let grant: BrokerApproval | null = null;
  let nowMs = Date.parse("2026-01-01T00:00:00Z");
  const clock = {
    now: () => nowMs as ReturnType<Parameters<typeof brokerActivities>[0]["clock"]["now"]>,
  };
  const advanceTime = (ms: number) => {
    nowMs += ms;
  };
  let db: Reads;
  const tx: BrokerTransaction = {
    operation: null,
    claim: async () => {},
    waitsUntil: async () => null,
    otherWrite: async () => false,
    lockApproval: async () => grant,
    resolve: (input, recorded) => worker.resolve(input, db, recorded),
    access: (request, decision) => worker.access(request, decision, db),
  };
  db = read({
    item: async () => ({
      ...item,
      route: [
        { stageId: "writer", traversalId: "writer" },
        { stageId: "ship", traversalId: "ship" },
      ],
    }),
    intake: async () => ({
      ...stored,
      ticket: {
        identifier: "EX-1",
        objective: { text: 'Ticket:\n{"description":{"text":"Ship"}}', labels: cleanLabels },
      },
    }),
    traversalRuns: async () => [{ ...run, headRevision }],
    changeSummary: async () => summary,
    settingsSnapshot: async () => ({
      snapshotId: snapshot.snapshotHash,
      snapshot: {
        ...snapshot,
        values: { ...snapshot.values, "policy.protected_paths": [], "project.ship_gate.policy": "always_ask" },
      },
    }),
    settingsLayer: async () => null,
    openQuestions: async () => [],
    ownerInput: async () => [],
    latestApprovalId: async () => undefined,
    approval: async () => approval,
    effect: async (ref) => {
      const op = tx.operation;
      if (!op || (typeof ref === "string" ? ref !== op.operationId : ref.operationKey !== op.proposal.operationKey))
        return null;
      const state = op.plan.tag === "complete" ? "complete" : op.plan.tag === "abandoned" ? "refused" : "planned";
      return {
        operationId: op.operationId,
        proposal: op.proposal,
        state,
        bindingDigest: op.bindingDigest,
        body: op,
        steps: op.steps.map((step) => step.facts),
      };
    },
    shipRecords: async (kind, subject) =>
      [...namespaces.values()]
        .filter((record) => record.kind === kind && record.subjectId === subject)
        .map(({ body }) => body),
    shipRecord: async (kind, id) => namespaces.get(`${kind}:${id}`) ?? null,
  });

  const readTogether: typeof platformDb.readTogether = (_, work) => work(db);
  const keepShipRecord: typeof platformDb.keepShipRecord = async (_, kind, id, work) => {
    const key = `${kind}:${id}`;
    const existing = namespaces.get(key);
    if (existing) return existing.body;
    const record = await work(db);
    namespaces.set(key, { kind, id, ...record });
    return record.body;
  };
  mock.module("@acharapakha/factory-platform-db", () => ({ ...platformDb, readTogether, keepShipRecord }));

  const store = shipStore(context, {
    ...worker,
    closeConflictedMerge: async () => expect.unreachable(),
    closeForJoin: async () => expect.unreachable(),
    shipment: readShipment,
    privateText: async (input, reads) => publicationFindings(await worker.resolve(input, reads)),
  });
  const gate = shipActivities(store, host);
  const broker = brokerActivities({
    host,
    repositories: [repo],
    connectorInstanceId,
    clock,
    store: { transaction: (_, work) => work(tx) },
  });

  const request = { ...scope, itemId: validItemId, projectId: ids.projectId, requestId: "req-1", stageId: "ship" };
  const plan = await gate["gate.planShip.v1"](request);
  const { proposal, mergeStepId } = plan;
  const { operationId } = await broker["effect.propose.v1"](proposal);
  if (!operationId) throw new Error("missing operationId");
  const verdict = await gate["gate.assess.v1"]({
    scope: proposal.scope,
    operationKey: proposal.operationKey,
    gateKind: "ship",
  });
  if (verdict.variant !== "owner_required") throw new Error(`unexpected verdict: ${verdict.variant}`);
  const assessment = namespaces.get(`assessment:${verdict.assessmentRef}`)?.body;
  if (
    !assessment ||
    typeof assessment !== "object" ||
    !("approvalScope" in assessment) ||
    !validateApprovalScope(assessment.approvalScope) ||
    !("bundle" in assessment) ||
    !validateApprovalEvidenceBundle(assessment.bundle) ||
    !tx.operation
  )
    throw new Error("missing assessment");
  const { approvalScope, bundle } = assessment;
  const owner = { kind: "human" as const, instanceId: service.instanceId, actorId: "owner" };
  approval = {
    waiter: { kind: "item", itemId },
    state: { tag: "approved", scope: approvalScope },
    bundle,
    bindingDigest: tx.operation.bindingDigest,
    approver: owner,
    previousApprovalId: null,
    successorApprovalId: null,
    voidedAt: null,
    startedSteps: [],
    openedAt: 1,
    changedAt: 1,
  };
  grant = { ...approval, rows: [], notifications: [] };
  return {
    context,
    request,
    proposal,
    mergeStepId,
    operationId,
    approvalScope,
    gate,
    broker,
    tx,
    advanceTime,
    isDelivered: (acceptedRevisionRef: string) =>
      acceptedLookup(context)({
        projectId: ids.projectId,
        itemId: validItemId,
        traversalId: "ship",
        acceptedRevisionRef,
      }),
  };
}

describe("code hosts", () => {
  it("the project's code-host connector picks the entry that reads the repository", () => {
    const repository = { codeHostInstanceId: "github:gh:github.com:octo", externalRepoId: "example:shop" };
    const place = { hostname: "github.com", account: "reader", repo: { owner: "second", name: "shop" } };
    const host = githubEntry.open(place);
    const guide = githubReadGuide(place);
    const second: (typeof codeHosts)[number] = {
      id: "connector-second",
      place: () => ({ repo: place.repo }),
      open: (bound) => {
        expect(bound.repo).toEqual(place.repo);
        return host;
      },
      readGuide: (bound) => {
        expect(bound.repo).toEqual(place.repo);
        return guide;
      },
    };
    const bind = (connector: string, connectorInstanceId = repository.codeHostInstanceId) =>
      ({
        port: "code-host",
        connector,
        connectorInstanceId,
        slot: "code",
        requiredCapabilities: [],
        enrollmentGeneration: 1,
        configDigest: digest(connector),
      }) satisfies ProjectConfiguration["connectors"][number];
    const choose = (connectors: ProjectConfiguration["connectors"], changed = repository) =>
      chooseCodeHost({ connectors }, changed, [...codeHosts, second]);
    const githubPlace = {
      hostname: "github.com",
      account: "octo",
      repo: { owner: "example", name: "shop" },
    };
    expect(choose([bind("connector-github")]).place).toEqual(githubPlace);
    const selected = choose([bind("connector-second")]);
    expect(selected.place).toEqual({ repo: place.repo });
    expect(selected.open()).toBe(host);
    expect(selected.readGuide()).toBe(guide);
    expect(() => choose([bind("connector-other")])).toThrow(
      "This worker has no code host for the connector connector-other",
    );
    expect(() => choose([bind("connector-github")], { ...repository, externalRepoId: "shop" })).toThrow(
      "The connector connector-github can't read the repository's IDs",
    );
    expect(() => choose([bind("connector-github", "another"), bind("connector-other")])).toThrow(
      "This worker has no code host for the connector connector-other",
    );
    expect(() => choose([bind("connector-github", "another")])).toThrow(
      "The project's configuration has no code host for its repository",
    );
  });

  // Why: the accepted guide connector must execute the full ship lifecycle through broker and ship activities.
  it("ships an approved revision end to end through the accepted guide connector and blocks if edited", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "worker-own-host-")));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const ownRoot = join(folder, "own");
    const ownSecretsRoot = join(folder, "secrets");
    mkdirSync(ownSecretsRoot, { mode: 0o700 });
    const git = ownGit();
    const name = "connector-code-host";
    await installGuideConnector(ownRoot, name, git);

    const repository = { codeHostInstanceId: "example:host", externalRepoId: "example:project" };
    const connectors: ProjectConfiguration["connectors"] = [
      {
        port: "code-host",
        connector: name,
        connectorInstanceId: repository.codeHostInstanceId,
        slot: "main",
        requiredCapabilities: [],
        enrollmentGeneration: 1,
        configDigest: digest(name),
      },
    ];
    const waiting = `Own connector ${name} is waiting for acceptance until you run factory.ts own accept ${name}.`;

    const reported: string[] = [];
    const beforeAccept = await loadCodeHosts({ ownRoot, ownSecretsRoot }, (line) => reported.push(line));
    expect(reported).toEqual([waiting]);
    expect(() => chooseCodeHost({ connectors }, repository, beforeAccept)).toThrow(waiting);

    const found = await findOwnConnector(ownRoot, name, undefined, git);
    if (!found) return expect.unreachable();
    expect(await acceptOwn(ownRoot, name, found.digest, "connector", git)).toBe(true);
    expect((await fileSecretStore({ root: ownSecretsRoot }).put(`${name}/token`, "host-secret-token")).ok).toBe(true);

    const loaded = await loadCodeHosts({ ownRoot, ownSecretsRoot });
    const chosen = chooseCodeHost({ connectors }, repository, loaded);
    expect(chosen.readGuide()).toBeUndefined();
    const host = chosen.open();

    const sourceMirror = join(folder, "sources", "main.git");
    expect(await host.mirrorRepository({ repo: chosen.place.repo, branch: "main", path: sourceMirror })).toEqual({
      ok: true,
      value: { revision: baseRevision },
    });

    const liveBefore = await host.liveFacts({
      repo: chosen.place.repo,
      branch: `factory/${itemId}`,
      baseBranch: "main",
      effectClass: "git_push",
    });
    if (!liveBefore.ok) return expect.unreachable();
    expect(liveBefore.value.repo_visibility).toEqual({ status: "unknown", reason: "missing_permission" });
    expect(
      await readCheckLog(host, {
        repo: chosen.place.repo,
        headSha: headRevision,
        baseSha: baseRevision,
        checks: { headSha: headRevision, overall: "failed", entries: [] },
        provenanceId: "check-1",
        publicVisibility:
          liveBefore.value.repo_visibility.status === "known" &&
          liveBefore.value.repo_visibility.visibility === "public",
      }),
    ).toEqual({ kind: "unavailable", reason: "log_withheld" });

    const harness = await shipHarness(host, folder);
    for (const [index, step] of harness.approvalScope.steps.entries()) {
      const dispatched = await harness.broker["effect.dispatch.v1"]({
        operationId: harness.operationId,
        operationKey: harness.proposal.operationKey,
        scope: harness.proposal.scope,
        stepId: step.stepId,
        dispatchAttemptId: `attempt-${index}`,
        approval: { approvalId: harness.approvalScope.approvalId, stepScopeDigest: step.stepScopeDigest },
      });
      expect(dispatched.receiptState, step.stepId).toBe("observed");
      const probed = await harness.broker["effect.probe.v1"]({
        operationId: harness.operationId,
        scope: harness.proposal.scope,
        stepId: step.stepId,
        from: "observed",
      });
      expect(probed, step.stepId).toMatchObject({ variant: "present_matching" });
    }

    const accepted = await harness.gate["gate.recordAccepted.v1"]({
      scope: harness.proposal.scope,
      operationKey: harness.proposal.operationKey,
      approvalId: harness.approvalScope.approvalId,
      mergeStepId: harness.mergeStepId,
    });
    expect(accepted.target).toMatchObject({
      system: "example:host",
      object: "example/project:refs/heads/main",
    });
    expect(accepted.target.revision).not.toBe(baseRevision);
    expect(await harness.isDelivered(accepted.revisionRef)).toBe(true);

    // Changing any file of the connector after the user's yes requires a new yes.
    appendFileSync(join(ownRoot, "connectors", name, "index.ts"), "// changed after acceptance\n");
    const afterEdit = await loadCodeHosts({ ownRoot, ownSecretsRoot });
    expect(() => chooseCodeHost({ connectors }, repository, afterEdit)).toThrow(waiting);
  });

  // Why: a connector whose open() returns a class instance has its methods on the prototype rather than own enumerable fields.
  it("ships through an accepted connector whose open returns a class instance", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "worker-own-class-")));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const ownRoot = join(folder, "own");
    const ownSecretsRoot = join(folder, "secrets");
    mkdirSync(ownSecretsRoot, { mode: 0o700 });
    const git = ownGit();
    const name = "connector-class-host";
    await installGuideConnector(ownRoot, name, git, (source) =>
      source.replace(
        "export const connector = connectorFor(memoryRemote());",
        `class ClassCodeHost {
  #inner: CodeHost & MergeQueue;
  #disposed = false;
  constructor(inner: CodeHost & MergeQueue) {
    this.#inner = inner;
  }
  manifest() {
    if (this.#disposed) throw new Error("disposed");
    return this.#inner.manifest();
  }
  render(req: RenderRequest) {
    return this.#inner.render(req);
  }
  liveFacts(target: Parameters<CodeHost["liveFacts"]>[0]) {
    return this.#inner.liveFacts(target);
  }
  mirrorRepository(mirror: Parameters<CodeHost["mirrorRepository"]>[0]) {
    return this.#inner.mirrorRepository(mirror);
  }
  pushBranch(req: Parameters<CodeHost["pushBranch"]>[0]) {
    return this.#inner.pushBranch(req);
  }
  probeRef(req: Parameters<CodeHost["probeRef"]>[0]) {
    return this.#inner.probeRef(req);
  }
  openPr(req: OpenPrRequest) {
    return this.#inner.openPr(req);
  }
  updatePr(req: UpdatePrRequest) {
    return this.#inner.updatePr(req);
  }
  closePr(req: Parameters<CodeHost["closePr"]>[0]) {
    return this.#inner.closePr(req);
  }
  probePr(req: Parameters<CodeHost["probePr"]>[0]) {
    return this.#inner.probePr(req);
  }
  mergePr(req: Parameters<CodeHost["mergePr"]>[0]) {
    return this.#inner.mergePr(req);
  }
  probeMerge(req: Parameters<CodeHost["probeMerge"]>[0]) {
    return this.#inner.probeMerge(req);
  }
  getChecks(...args: Parameters<CodeHost["getChecks"]>) {
    return this.#inner.getChecks(...args);
  }
  readQueue(req: Parameters<MergeQueue["readQueue"]>[0]) {
    return this.#inner.readQueue(req);
  }
  enqueuePr(req: Parameters<MergeQueue["enqueuePr"]>[0]) {
    return this.#inner.enqueuePr(req);
  }
  dequeuePr(req: Parameters<MergeQueue["dequeuePr"]>[0]) {
    return this.#inner.dequeuePr(req);
  }
  async dispose() {
    this.#disposed = true;
  }
}
const baseConnector = connectorFor(memoryRemote());
export const connector: CodeHostConnector = {
  id: baseConnector.id,
  title: baseConnector.title,
  open: (input) => Object.freeze(new ClassCodeHost(baseConnector.open(input))),
};`,
      ),
    );

    const found = await findOwnConnector(ownRoot, name, undefined, git);
    if (!found) return expect.unreachable();
    expect(await acceptOwn(ownRoot, name, found.digest, "connector", git)).toBe(true);
    expect((await fileSecretStore({ root: ownSecretsRoot }).put(`${name}/token`, "class-host-token")).ok).toBe(true);

    const repository = { codeHostInstanceId: "example:host", externalRepoId: "example:project" };
    const connectors: ProjectConfiguration["connectors"] = [
      {
        port: "code-host",
        connector: name,
        connectorInstanceId: repository.codeHostInstanceId,
        slot: "main",
        requiredCapabilities: [],
        enrollmentGeneration: 1,
        configDigest: digest(name),
      },
    ];
    const chosen = chooseCodeHost({ connectors }, repository, await loadCodeHosts({ ownRoot, ownSecretsRoot }));
    const host = chosen.open();

    expect(
      await host.mirrorRepository({
        repo: chosen.place.repo,
        branch: "main",
        path: join(folder, "sources", "main.git"),
      }),
    ).toEqual({ ok: true, value: { revision: baseRevision } });

    const harness = await shipHarness(host, folder);
    for (const [index, step] of harness.approvalScope.steps.entries()) {
      const dispatched = await harness.broker["effect.dispatch.v1"]({
        operationId: harness.operationId,
        operationKey: harness.proposal.operationKey,
        scope: harness.proposal.scope,
        stepId: step.stepId,
        dispatchAttemptId: `class-attempt-${index}`,
        approval: { approvalId: harness.approvalScope.approvalId, stepScopeDigest: step.stepScopeDigest },
      });
      expect(dispatched.receiptState, step.stepId).toBe("observed");
      const probed = await harness.broker["effect.probe.v1"]({
        operationId: harness.operationId,
        scope: harness.proposal.scope,
        stepId: step.stepId,
        from: "observed",
      });
      expect(probed, step.stepId).toMatchObject({ variant: "present_matching" });
    }

    const accepted = await harness.gate["gate.recordAccepted.v1"]({
      scope: harness.proposal.scope,
      operationKey: harness.proposal.operationKey,
      approvalId: harness.approvalScope.approvalId,
      mergeStepId: harness.mergeStepId,
    });
    expect(await harness.isDelivered(accepted.revisionRef)).toBe(true);

    await host.dispose?.();
    expect(() => host.manifest()).toThrow("disposed");
  });

  // Why: a connector cannot loosen core merge rules by omitting checks, claiming another merged commit or leaving visibility unknown.
  it("keeps unknown visibility private, waits when checks are absent, and refuses delivery if another commit was merged", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "worker-own-guards-")));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const ownRoot = join(folder, "own");
    const ownSecretsRoot = join(folder, "secrets");
    mkdirSync(ownSecretsRoot, { mode: 0o700 });
    const git = ownGit();

    // 1. A host with no checks (or failed checks with unknown visibility) never counts as green, and unknown visibility counts as private.
    const noChecksName = "connector-no-checks";
    await installGuideConnector(ownRoot, noChecksName, git, (source) =>
      source
        .replace(
          '      if (branch !== repo.defaultBranch && !checks.has(revision))\n        checks.set(revision, [{ name: "check", kind: "check_run", status: "completed", conclusion: "success" }]);\n',
          "",
        )
        .replace(
          "gaps: { mergeQueue: true, branchProtection: true, repoVisibility: true },",
          "gaps: { mergeQueue: true, hostChecks: true, branchProtection: true, repoVisibility: true },",
        )
        .replace("remote.setChecks(revision, checks);", ""),
    );
    const noChecksFound = await findOwnConnector(ownRoot, noChecksName, undefined, git);
    if (!noChecksFound) return expect.unreachable();
    expect(await acceptOwn(ownRoot, noChecksName, noChecksFound.digest, "connector", git)).toBe(true);
    expect((await fileSecretStore({ root: ownSecretsRoot }).put(`${noChecksName}/token`, "token-1")).ok).toBe(true);

    // 2. A host whose merge probe claims "present_matching" for another commit than the approved headRevision.
    const wrongCommitName = "connector-wrong-merge";
    const otherCommit = "e".repeat(40);
    await installGuideConnector(ownRoot, wrongCommitName, git, (source) =>
      source.replace(
        "probeMerge: (req) =>",
        `probeMerge: async () => ({
          ok: true,
          result: {
            variant: "present_matching",
            targetId: "example/project#1",
            evidence: {
              probe: "pr_merged_at_sha",
              observedAtMs: Date.now(),
              prNumber: 1,
              headSha: "${otherCommit}",
              baseRef: "main",
              baseSha: "${baseRevision}",
              merged: true,
              mergeCommitSha: "${"f".repeat(40)}",
              firstParentSha: "${baseRevision}",
              representationDigest: "sha256:${"0".repeat(64)}",
            },
          },
        }),
        unusedProbeMerge: (req) =>`,
      ),
    );
    const wrongFound = await findOwnConnector(ownRoot, wrongCommitName, undefined, git);
    if (!wrongFound) return expect.unreachable();
    expect(await acceptOwn(ownRoot, wrongCommitName, wrongFound.digest, "connector", git)).toBe(true);
    expect((await fileSecretStore({ root: ownSecretsRoot }).put(`${wrongCommitName}/token`, "token-2")).ok).toBe(true);

    const loaded = await loadCodeHosts({ ownRoot, ownSecretsRoot });
    const openNamed = (connector: string) =>
      chooseCodeHost(
        {
          connectors: [
            {
              port: "code-host",
              connector,
              connectorInstanceId: "example:host",
              slot: "main",
              requiredCapabilities: [],
              enrollmentGeneration: 1,
              configDigest: digest(connector),
            },
          ],
        },
        { codeHostInstanceId: "example:host", externalRepoId: "example:project" },
        loaded,
      ).open();

    // Check 1: missing checks never count as green.
    const noChecksHost = openNamed(noChecksName);
    await noChecksHost.mirrorRepository({
      repo: { owner: "example", name: "project" },
      branch: "main",
      path: join(folder, "no-checks-source.git"),
    });
    const firstHarness = await shipHarness(noChecksHost, join(folder, "run-1"));
    const [pushStep, prStep, mergeStep] = firstHarness.approvalScope.steps;
    if (!pushStep || !prStep || !mergeStep) return expect.unreachable();
    for (const step of [pushStep, prStep]) {
      const d = await firstHarness.broker["effect.dispatch.v1"]({
        operationId: firstHarness.operationId,
        operationKey: firstHarness.proposal.operationKey,
        scope: firstHarness.proposal.scope,
        stepId: step.stepId,
        dispatchAttemptId: `d-${step.stepId}`,
        approval: { approvalId: firstHarness.approvalScope.approvalId, stepScopeDigest: step.stepScopeDigest },
      });
      expect(d.receiptState).toBe("observed");
      await firstHarness.broker["effect.probe.v1"]({
        operationId: firstHarness.operationId,
        scope: firstHarness.proposal.scope,
        stepId: step.stepId,
        from: "observed",
      });
    }
    const blockedMerge = await firstHarness.broker["effect.dispatch.v1"]({
      operationId: firstHarness.operationId,
      operationKey: firstHarness.proposal.operationKey,
      scope: firstHarness.proposal.scope,
      stepId: mergeStep.stepId,
      dispatchAttemptId: "d-merge",
      approval: { approvalId: firstHarness.approvalScope.approvalId, stepScopeDigest: mergeStep.stepScopeDigest },
    });
    expect(blockedMerge).toMatchObject({ receiptState: "proposed", recoveryRef: "ci_never_started" });
    expect(
      readFailedMerge(firstHarness.tx.operation, {
        ...firstHarness.request,
        operationId: firstHarness.operationId,
        approvalId: firstHarness.approvalScope.approvalId,
        dispatchAttemptId: "d-merge",
      }),
    ).toBeNull();

    // Check 2: claiming "merged" for another commit than the approved headRevision cannot deliver the ticket.
    const wrongHost = openNamed(wrongCommitName);
    await wrongHost.mirrorRepository({
      repo: { owner: "example", name: "project" },
      branch: "main",
      path: join(folder, "wrong-source.git"),
    });
    const secondHarness = await shipHarness(wrongHost, join(folder, "run-2"));
    for (const [index, step] of secondHarness.approvalScope.steps.entries()) {
      const dispatched = await secondHarness.broker["effect.dispatch.v1"]({
        operationId: secondHarness.operationId,
        operationKey: secondHarness.proposal.operationKey,
        scope: secondHarness.proposal.scope,
        stepId: step.stepId,
        dispatchAttemptId: `w-attempt-${index}`,
        approval: { approvalId: secondHarness.approvalScope.approvalId, stepScopeDigest: step.stepScopeDigest },
      });
      expect(dispatched.receiptState).toBe("observed");
      const probed = await secondHarness.broker["effect.probe.v1"]({
        operationId: secondHarness.operationId,
        scope: secondHarness.proposal.scope,
        stepId: step.stepId,
        from: "observed",
      });
      if (step.stepId === secondHarness.mergeStepId) {
        expect(probed).toMatchObject({ code: "probe_target_mismatch", retryable: false });
      } else {
        expect(probed).toMatchObject({ variant: "present_matching" });
      }
    }
    expect(secondHarness.tx.operation?.plan.tag).not.toBe("complete");
    await expect(
      secondHarness.gate["gate.recordAccepted.v1"]({
        scope: secondHarness.proposal.scope,
        operationKey: secondHarness.proposal.operationKey,
        approvalId: secondHarness.approvalScope.approvalId,
        mergeStepId: secondHarness.mergeStepId,
      }),
    ).rejects.toThrow(/gate\.recordAccepted\.v1/);
  });
});
