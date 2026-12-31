import { expect } from "bun:test";
import * as wire from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { activityNames } from "@acharapakha/factory-contracts/temporal";
import { deliveryTransition } from "@acharapakha/factory-domain/channel";
import { type ControlOptions, sessionActivities } from "@acharapakha/factory-features/session/activities";
import * as db from "@acharapakha/factory-platform-db";
import { ControlMemory } from "@acharapakha/factory-platform-db/control-memory";
import { resolveTestSettings } from "@acharapakha/factory-testkit";
import { head, hostFiles, service, untrusted } from "./control-lab.ts";
import { fixture, turnContentDigest } from "./harness.ts";

const at = "2026-01-01T00:00:00.000Z";
const clear = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
const json = (value: object): import("@acharapakha/factory-contracts/digest").JsonValue =>
  JSON.parse(JSON.stringify(value));

export async function project(options: Partial<ControlOptions> = {}, updateBegun?: () => boolean) {
  const f = fixture(crypto.randomUUID(), crypto.randomUUID());
  const memory = new ControlMemory(f.start);
  const store = memory.repositories(updateBegun);
  const scope = await store.resolveScope(service, f.start.projectId);
  if (!scope.ok) expect.unreachable();
  const context = scope.value;
  const machineId = "machine";
  const placement = { workflowId: "settings", effectSeq: 1, machineId, resolvedAt: at };
  const { snapshotRef } = await db.recordSnapshot(
    context,
    { ...placement, labels: clear, provenanceRef: "settings" },
    { scope: { projectId: context.projectId }, applyPoint: "next_session" },
    resolveTestSettings,
  );
  const host = hostFiles();
  const control = sessionActivities({
    modelPrices: [],
    context,
    files: host.files,
    tokenLifetimeMs: 60 * 60 * 1000,
    service: { ...service, build: "proof" },
    interruption: async () => undefined,
    ...options,
  });
  const answers: { name: string; input: unknown; output: unknown }[] = [];
  for (const name of activityNames) {
    if (!(name in control)) continue;
    const run: (input: never) => Promise<unknown> = Reflect.get(control, name);
    // The first answer of every call is lost, so each result the workflow sees is a repeated one.
    const repeated = async (input: never) => {
      const lost = await run(input);
      const output = await run(input);
      expect(output, `${name} gave another answer to the same call`).toStrictEqual(lost);
      answers.push({ name, input, output });
      return output;
    };
    Reflect.set(f.fakes, name, repeated);
  }
  const digestOf = (kind: string) => digest(kind);
  /** Set before the run to make it a review. */
  const launch: Pick<wire.LaunchContent, "review"> = {};
  f.fakes["session.recordAssembly.v1"] = async (request) => {
    const { fence, selectionRevision: _, roleMode: _mode, purpose: _purpose, resumeFromDigest, ...selectors } = request;
    const sandboxImageDigest = digestOf("image");
    const first = resumeFromDigest ? memory.sessionAttempt(request.sessionId) : undefined;
    const attemptId = first ?? fence.attemptId;
    const assembly = {
      ...selectors,
      runId: fence.runId,
      attemptId,
      machineId,
      itemManifestRef: "item-manifest",
      resolvedComponents: ["sandbox_image", "cli", "adapter"].map((kind) => ({
        kind,
        family: kind,
        version: "1",
        digest: kind === "sandbox_image" ? sandboxImageDigest : digestOf(kind),
        sourceRevision: "source",
        provenanceRef: "provenance",
        contractRefs: [],
      })),
      toolSchemaRefs: [],
      toolDigests: [],
      skillDigests: [],
      sandboxImageDigest,
      cliDigest: digestOf("cli"),
      adapterDigest: digestOf("adapter"),
      contractVersions: {},
      policyRevision: "policy",
      authorityCeilingRef: "ceiling",
      credentialProbeRef: "probe",
      credentialIsolationEvidenceRef: "isolated",
    };
    if (!wire.validateSessionAssembly(assembly)) expect.unreachable();
    const workspace = { repository: "repo", baseRevision: "a".repeat(40) };
    const content = {
      model: "m",
      effort: "medium",
      sandboxImageDigest,
      skills: [],
      rules: "work",
      workspace,
      ...launch,
    };
    return db.recordAssembly(context, request, { assembly, content, snapshotId: snapshotRef.id });
  };
  const provision = f.fakes["session.provision.v1"];
  if (!provision) expect.unreachable();
  f.fakes["session.provision.v1"] = async (receipt) => {
    const ready = await provision(receipt);
    return ready.variant === "ready" ? { ...ready, tokenHash: digest(crypto.randomUUID()) } : ready;
  };
  f.fakes["messaging.bindBatch.v1"] = async (request) => {
    const { logicalTurn } = request;
    const batch = {
      variant: "objective_only" as const,
      logicalTurn,
      batchId: `batch-${logicalTurn.assignmentId}-${logicalTurn.logicalTurnSeq}`,
      objectiveRef: "work",
      possiblySeen: false,
      refused: [],
    };
    return db.bindBatch(context, request, batch, { deliveryTransition }, turnContentDigest);
  };
  // By default the agent reads the ticket, which is untrusted, and ends with a commit.
  f.fakes["session.runTurn.v1"] = async (execution) => {
    f.executions.push(execution);
    await readTicket(execution.fence.runId);
    return host.seal(execution, { wipCommit: head }).result;
  };
  async function readTicket(runId = f.start.runId) {
    const read = { workflowId: `read/${runId}`, effectSeq: 0, operation: "read", input: {} };
    await db.recordActivity(context, read, async (ops) => ({
      result: await ops.raiseContextLabels({ kind: "run", id: runId }, untrusted, "ticket"),
    }));
  }
  f.fakes["session.readJournal.v1"] = async (request) => {
    const { projectId, runId, logicalTurn, originalAttemptId } = request;
    const missing = { variant: "missing", projectId, runId, logicalTurn } as const;
    // Like the real host, it asks control what the original attempt was given before it opens a file.
    const origin = await db.readTurnOrigin(context, request);
    const raw = host.journals.get(
      `journal-${digest(json({ logicalTurn, runId, attemptId: originalAttemptId })).slice(7)}`,
    );
    if (!origin || !raw) return missing;
    const { record, execution }: { record: unknown; execution: wire.TurnExecution } = JSON.parse(raw);
    expect(origin).toStrictEqual({ batchId: execution.batchId, turnContentDigest: execution.turnContentDigest });
    if (!wire.validateJournalRef(record)) expect.unreachable();
    return record;
  };
  return { f, context, control, host, launch, memory, store, answers, readTicket };
}
export type Project = Awaited<ReturnType<typeof project>>;

/** The steps of the workflow up to the sealed turn, without Temporal. */
export function steps(p: Project, ids: Pick<wire.RunStart, "runId" | "assignmentId"> = p.f.start) {
  const { control, f, host } = p;
  const { projectId, itemId, traversalId, provider, profileId } = f.start;
  const { runId, assignmentId } = ids;
  const fence = () =>
    control["session.fenceAttempt.v1"]({
      variant: "new_attempt",
      requestId: crypto.randomUUID(),
      attemptId: crypto.randomUUID() as wire.Fence["attemptId"],
      projectId,
      runId,
    });
  async function assemble(current: wire.Fence) {
    const record = f.fakes["session.recordAssembly.v1"];
    if (!record) expect.unreachable();
    await record({
      ...{ projectId, itemId, traversalId, assignmentId, provider, profileId, fence: current },
      ...{ runtimeManifestRef: "resolved", selectionRevision: 2, sessionId: crypto.randomUUID() },
      ...{ roleMode: "default", purpose: "standard" },
    });
  }
  async function sealed(
    current: wire.Fence,
    { publicationSlot, ...fields }: Parameters<typeof host.seal>[1] & { publicationSlot?: number } = {
      wipCommit: head,
    },
  ) {
    const reservation = { requestId: crypto.randomUUID(), projectId, assignmentId, fence: current };
    const logicalTurn = await control["session.reserveTurn.v1"](reservation);
    const bind = f.fakes["messaging.bindBatch.v1"];
    const batch = await bind?.({ logicalTurn, fence: current });
    if (!(batch && batch.variant !== "empty")) expect.unreachable();
    const { batchId, objectiveRef } = batch;
    const execution = { logicalTurn, fence: current, batchId, objectiveRef, deliveryIds: [], possiblySeen: false };
    const { result } = host.seal(
      { ...execution, turnContentDigest: `sha256:${"b".repeat(64)}` },
      {
        ...fields,
        ...(publicationSlot !== undefined && { stagedRequests: [{ logicalTurn, publicationSlot }] }),
      },
    );
    if (!(result.variant === "completed")) expect.unreachable();
    const { journalRef, journalDigest } = result;
    return { logicalTurn, fence: current, batchId, journalRef, journalDigest };
  }
  return { fence, assemble, sealed };
}
