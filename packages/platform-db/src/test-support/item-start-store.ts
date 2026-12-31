import { isDeepStrictEqual } from "node:util";
import type { CommandReceipt, Digest, IntakeRecord, ItemId, Labels, ProjectId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { openRepositoriesFor } from "../repositories/activity.ts";
import * as approvals from "../statements/approvals.ts";
import { direction, researchResult, saveDirection } from "../statements/assemblies.ts";
import * as core from "../statements/core.ts";
import * as delivery from "../statements/delivery.ts";
import * as evidence from "../statements/evidence.ts";
import * as steps from "../statements/human-steps.ts";
import * as intakes from "../statements/intakes.ts";
import * as items from "../statements/items.ts";
import * as lost from "../statements/lost-items.ts";
import { projectActive } from "../statements/project-active.ts";
import { readSetup } from "../statements/projects.ts";
import * as relay from "../statements/relay.ts";
import { item as storedManifest } from "../statements/releases.ts";
import { itemEvidence, itemLabels } from "../statements/run-evidence.ts";
import type { Statement } from "../statements.ts";
import type { ProjectTx, Tx } from "../transaction.ts";

type Row = Readonly<Record<string, unknown>>;
type IntakeRow = {
  record: IntakeRecord;
  ticket: unknown;
  item_id: string;
  try_number: number | null;
  work_type: string;
  repository: string | null;
  base_revision: string | null;
};
type ItemRow = {
  item_id: string;
  status: string;
  end_reason: string | null;
} & Row;
type OutputRow = {
  item_id: string;
  traversal_id: string;
  output_id: string;
  output_ref: string;
  head_revision: string | null;
};
type StepRow = {
  item_id: string;
  state: string;
  waiter: string;
  closed: boolean;
} & Record<string, unknown>;

const rows = <T>(row: T | undefined): T[] => (row === undefined ? [] : [row]);
const parse = (input: string): unknown => JSON.parse(input);

export class ItemStartStore {
  readonly #intakes = new Map<string, IntakeRow>();
  readonly #items = new Map<string, ItemRow>();
  readonly #directions = new Map<string, Row>();
  readonly #research: {
    item_id: string;
    traversal_id: string;
    checkpoint_id: string;
    run_id: string;
    digest: Digest;
    labels: Labels;
    media_kind: string;
  }[] = [];
  readonly #outputs: OutputRow[] = [];
  readonly #steps = new Map<string, StepRow>();
  readonly #receipts = new Map<string, CommandReceipt>();
  readonly #outbox = new Map<string, Row>();
  readonly #effects = new Map<string, Row>();
  readonly #turns = new Map<
    string,
    { traversal_id: string; kind: string; returned: boolean; claim_id: string | null }
  >();
  readonly #handlers = new Map<object, (args: readonly unknown[]) => readonly unknown[]>();
  #tail = Promise.resolve();
  #position = 0;
  readonly #revisions = new Map<string, number>();
  #delivery = 0;

  readonly projectId: ProjectId;

  constructor(projectId: ProjectId) {
    this.projectId = projectId;
    this.#bindStatements();
  }

  #on<P extends readonly unknown[], R>(
    statement: Statement<P, R>,
    run: (...args: NoInfer<P>) => readonly NoInfer<R>[],
  ) {
    this.#handlers.set(statement, (args) => run(...(args as P)));
  }

  #raw<P extends readonly unknown[], R>(statement: Statement<P, R>, run: (...args: NoInfer<P>) => readonly Row[]) {
    this.#on(statement, (...args) => run(...args).map(statement.decode));
  }

  #bindStatements() {
    this.#on(storedManifest, () => []);
    this.#on(itemLabels, () => []);
    this.#raw(itemEvidence, () => [{ evidence: { entries: [], artifacts: [] } }]);
    this.#on(projectActive, () => [true]);
    this.#on(readSetup, () => []);
    this.#on(intakes.lockStarts, () => []);
    this.#on(intakes.lockEndedItem, (id) => {
      const row = this.#items.get(id);
      return row && !row.takeover_resolution && ["cancelled", "failed"].includes(row.status) ? [true] : [];
    });
    this.#on(intakes.takeOver, (_project, id, key) => {
      const row = this.#items.get(id);
      const actor = this.#receipts.get(key)?.actor;
      if (row && !row.taken_at)
        this.#items.set(id, {
          ...row,
          taken_at: new Date(),
          takeover_actor_id: actor?.actorId,
          takeover_agent: actor?.via,
        });
      return [];
    });
    this.#on(intakes.unresolvedTakeover, (id) => {
      const row = this.#items.get(id);
      return row?.taken_at && !row.takeover_resolution ? [true] : [];
    });
    this.#on(intakes.resolveTakeover, (_project, id, resolution, _key) => {
      const row = this.#items.get(id);
      if (row) this.#items.set(id, { ...row, takeover_resolution: resolution });
      return [];
    });
    this.#on(intakes.supersedeTrackerUpdates, () => []);
    this.#on(intakes.lockOrigin, () => []);
    this.#on(intakes.admissionPolicy, () => []);
    this.#on(intakes.deliveryWaits, () => []);
    this.#on(intakes.trackerStartConflict, () => []);
    this.#on(intakes.supersedeEarlierTries, () => []);
    this.#on(intakes.insertIntake, (_project, id, _connector, _source, number, item, type, record, ticket, _at) => {
      this.#intakes.set(id, {
        record: JSON.parse(record),
        ticket: parse(ticket),
        item_id: item,
        try_number: number,
        work_type: type,
        repository: null,
        base_revision: null,
      });
      return [];
    });
    this.#raw(intakes.byIntake, (id) => rows(this.#intakes.get(id)));
    const tries = () =>
      [...this.#intakes.values()]
        .filter((row) => row.try_number !== null)
        .map((row) => ({
          ...row,
          status: this.#items.get(row.item_id)?.status ?? null,
          end_reason: this.#items.get(row.item_id)?.end_reason ?? null,
          undelivered: false,
        }));
    this.#raw(intakes.latestTry, (connector, id) =>
      rows(
        tries().findLast(
          ({ record }) =>
            record.sourceObject.connectorInstanceId === connector && record.sourceObject.sourceObjectId === id,
        ),
      ),
    );
    this.#raw(intakes.triesOfItems, (ids) => tries().filter(({ item_id }) => ids.includes(item_id)));
    this.#raw(intakes.openTries, () =>
      tries().filter(({ status }) => !["failed", "closed", "cancelled"].includes(status ?? "")),
    );
    this.#on(intakes.settleIntake, (id, record, repository, base_revision) => {
      const row = this.#intakes.get(id);
      if (!row) throw new Error("Missing intake");
      this.#intakes.set(id, { ...row, record: JSON.parse(record), repository, base_revision });
      return [];
    });
    this.#on(intakes.dismissObserved, (id, reason) => {
      for (const [key, row] of this.#intakes) {
        if (row.item_id === id && row.record.disposition === "observed")
          this.#intakes.set(key, { ...row, record: { ...row.record, disposition: "dismissed", rejectionRef: reason } });
      }
      return [];
    });

    this.#on(delivery.receipt, (scope, id) =>
      rows([...this.#receipts.values()].find((r) => r.principalScopeId === scope && r.commandId === id)),
    );
    this.#on(delivery.receiptByKey, (key) => rows(this.#receipts.get(key)));
    this.#raw(delivery.deliveredCommand, (key) => {
      const receipt = this.#receipts.get(key);
      const dispatch = [...this.#outbox.values()].find((row) => row.kind === 1 && row.receipt_key === key);
      return receipt && dispatch ? [{ receipt, target_ref: dispatch.target_ref, payload: dispatch.payload }] : [];
    });
    this.#on(delivery.recordChannel, () => []);
    this.#raw(delivery.accept, (_project, _scope, _id, key, _digest, proposed) => {
      this.#receipts.set(key, JSON.parse(proposed));
      return [{}];
    });
    this.#on(relay.settleReceipt, (key, disposition, detail) => {
      const row = this.#receipts.get(key);
      if (!row || (disposition !== "applied" && disposition !== "declined")) throw new Error("Invalid settlement");
      const saved: CommandReceipt = {
        ...row,
        disposition,
        ...(disposition === "applied" ? { resultingRef: JSON.parse(detail) } : { decline: JSON.parse(detail) }),
      };
      this.#receipts.set(key, saved);
      return [saved];
    });
    this.#on(
      delivery.enqueue,
      (_project, kind, key, event, topic, target, contract, payload, receipt, preconditions) => {
        const id = `delivery-${++this.#delivery}`;
        this.#outbox.set(id, {
          id,
          kind,
          event_id: event,
          topic,
          target_ref: target,
          contract,
          payload: payload && parse(payload),
          receipt_key: receipt,
          preconditions: preconditions && parse(preconditions),
          dedupe_key: key,
          claim_id: id,
          attempt_count: 1,
          age: 0,
          ended: false,
        });
        return [true];
      },
    );
    this.#raw(relay.claim, (_project, _lease, kind) =>
      rows([...this.#outbox.values()].find((row) => row.kind === kind)),
    );
    this.#on(relay.finish, (_project, id, _nonce, _state, _delay, _outcome, _code, _published, _delivered) => [
      this.#outbox.delete(id),
    ]);
    this.#on(delivery.settledStepSignal, (id) => {
      const signal = this.#outbox.get(id);
      if (signal?.contract !== "urn:factory:human-desk:HumanStepClosedSignal:1") return [];
      const payload = signal.payload;
      const settled = [...this.#steps.values()].some(
        (step) =>
          step.item_id === signal.target_ref &&
          step.closed &&
          typeof payload === "object" &&
          payload !== null &&
          "assignmentId" in payload &&
          payload.assignmentId === step.assignment_id &&
          "outcome" in payload &&
          isDeepStrictEqual(payload.outcome, step.outcome) &&
          (["closed", "failed", "cancelled"].includes(this.#items.get(step.item_id)?.status ?? "") ||
            (!this.#items.has(step.item_id) &&
              [...this.#intakes.values()].some(
                (row) =>
                  row.item_id === step.item_id && row.try_number !== null && row.record.disposition === "dismissed",
              ))),
      );
      return settled ? [true] : [];
    });

    this.#raw(items.item, (id) => rows(this.#items.get(id)));
    this.#raw(items.itemsOf, (ids) =>
      ids.flatMap((id) => rows(this.#items.get(id)).map((row) => ({ ...row, last_run_change_at: null }))),
    );
    this.#raw(intakes.originalStart, (intake, item, open) => {
      if (open && !["running", "paused"].includes(this.#items.get(item)?.status ?? "")) return [];
      const row = [...this.#outbox.values()].find((o) => o.dedupe_key === intake && o.target_ref === item);
      const envelope = row?.preconditions;
      return envelope && typeof envelope === "object" && "start" in envelope ? [{ input: envelope.start }] : [];
    });
    this.#raw(direction, (id) => rows(this.#directions.get(id)));
    this.#on(saveDirection, (_project, id, traversal_id, result_digest, choice, command_key) => {
      this.#directions.set(id, { traversal_id, result_digest, choice, command_key });
      return [];
    });
    this.#raw(researchResult, (item_id, traversal_id) => {
      const item = this.#items.get(item_id);
      const route = Array.isArray(item?.route) ? (item.route as { stageId?: string; traversalId?: string }[]) : [];
      const reviewing = traversal_id === null && item?.work_type === "research" && route.at(-1)?.stageId === "review";
      const target = traversal_id ?? (reviewing ? route.at(-2)?.traversalId : route.at(-1)?.traversalId);
      const found = this.#research.findLast(
        (row) =>
          row.item_id === item_id &&
          row.traversal_id === target &&
          (!reviewing ||
            this.#outputs.some(
              (o) =>
                o.item_id === item_id &&
                o.traversal_id === row.traversal_id &&
                o.output_id === "report" &&
                o.output_ref === row.checkpoint_id,
            )),
      );
      return rows(found);
    });
    this.#on(items.saveOutput, (_project, item_id, traversal_id, output_id, output_ref, head_revision) => {
      if (
        this.#outputs.some((o) => o.item_id === item_id && o.traversal_id === traversal_id && o.output_id === output_id)
      )
        return [];
      this.#outputs.push({ item_id, traversal_id, output_id, output_ref, head_revision });
      return [true];
    });
    this.#on(items.matchingOutput, (item_id, traversal_id, output_id, output_ref, head_revision) =>
      this.#outputs.some(
        (o) =>
          o.item_id === item_id &&
          o.traversal_id === traversal_id &&
          o.output_id === output_id &&
          o.output_ref === output_ref &&
          o.head_revision === head_revision,
      )
        ? [true]
        : [],
    );
    this.#raw(items.outputs, (item_id) => {
      const item = this.#items.get(item_id);
      const route = Array.isArray(item?.route) ? (item.route as { traversalId?: string }[]) : [];
      const active = new Map(route.map((step, index) => [step.traversalId, index]));
      const latest = new Map<string, OutputRow>();
      for (const row of this.#outputs) {
        const seq = active.get(row.traversal_id);
        if (row.item_id !== item_id || seq === undefined) continue;
        const prior = latest.get(row.output_id);
        if (!prior || (active.get(prior.traversal_id) ?? -1) <= seq) latest.set(row.output_id, row);
      }
      return [...latest.values()].sort((a, b) => a.output_id.localeCompare(b.output_id));
    });
    this.#on(items.takeEdge, (_project, item_id, edge_id, cap, revision) => {
      const item = this.#items.get(item_id);
      const edges = Array.isArray(item?.edges)
        ? [...(item.edges as { edgeId: string; count: number; cap: number | null; revision: number }[])]
        : [];
      const index = edges.findIndex((e) => e.edgeId === edge_id);
      const count = (edges[index]?.count ?? 0) + 1;
      const entry = { edgeId: edge_id, count, cap, revision };
      if (index >= 0) edges[index] = entry;
      else edges.push(entry);
      if (item) this.#items.set(item_id, { ...item, edges });
      return [count];
    });
    this.#on(approvals.newestOfItem, () => []);
    this.#on(items.traversalRuns, () => []);
    this.#on(items.factTimes, () => []);
    this.#on(items.usedTraversal, () => []);
    this.#on(items.pendingShipment, () => []);
    this.#on(items.roundShipment, () => []);
    this.#on(items.activeTurns, () => []);
    this.#on(
      items.saveItem,
      (
        _project,
        item_id,
        work_type,
        status,
        depth,
        cohort,
        manifest_id,
        route,
        revision,
        fact_ref,
        end_reason,
        ci_wait_until,
      ) => {
        this.#items.set(item_id, {
          item_id,
          work_type,
          status,
          depth,
          cohort: parse(cohort),
          manifest_id,
          route: parse(route),
          revision: String(revision),
          fact_ref,
          end_reason,
          ci_wait_until,
          edges: [],
          links: [],
        });
        return [];
      },
    );
    this.#on(items.queueStageTurn, (_project, id, traversal_id, kind, returned) => {
      this.#turns.set(id, { traversal_id, kind, returned, claim_id: null });
      return [];
    });
    this.#raw(items.stageTurn, (id, traversal) => {
      const turn = this.#turns.get(id);
      return turn?.traversal_id === traversal
        ? [{ ...turn, status: this.#items.get(id)?.status, waiting: false, requested: false }]
        : [];
    });
    this.#raw(items.stageTurns, (kind, _contendersOnly) =>
      [...this.#turns].flatMap(([item_id, row]) =>
        row.kind === kind ? [{ ...row, item_id, sequence: "1", held: row.claim_id !== null }] : [],
      ),
    );
    this.#on(items.blockedTurn, () => []);
    this.#on(items.claimStageTurn, (id, traversal, claim) => {
      const row = this.#turns.get(id);
      if (row?.traversal_id !== traversal || row.claim_id !== null) return [];
      row.claim_id = claim;
      return [true];
    });
    this.#on(items.endWait, () => []);
    this.#on(items.releaseFinished, (id) => {
      this.#turns.delete(id);
      return [];
    });
    this.#raw(items.releaseStageTurn, (id, traversal_id) => {
      const turn = this.#turns.get(id);
      if (turn?.traversal_id !== traversal_id) return [];
      this.#turns.delete(id);
      return [{ kind: turn.kind }];
    });
    this.#on(lost.lockItem, () => []);
    this.#on(lost.itemRuns, () => []);
    this.#on(lost.sentOperation, () => []);
    this.#on(approvals.openOfItem, () => []);
    this.#on(approvals.itemEndedAlone, (id) => rows(this.#items.has(id) || undefined));

    this.#on(steps.create, (_project, id, item_id, assignment_id, setup) => {
      this.#steps.set(id, {
        ...JSON.parse(setup),
        item_id,
        assignment_id,
        state: "preparing",
        waiter: "waiting",
        closed: false,
        latest: null,
        observations: "0",
        notices: "0",
        judged: "0",
      });
      return [true];
    });
    this.#on(steps.lock, () => []);
    this.#raw(steps.read, (id) =>
      rows(this.#step(id)).map((row) => ({ ...row, withdrawn: row.waiter === "cancelled" })),
    );
    this.#on(steps.progress, (id, state, _progress) => {
      this.#step(id).state = state;
      return [];
    });
    this.#on(steps.notice, (_project, id, seq, _notice) => {
      this.#step(id).notices = String(seq);
      return [];
    });
    this.#on(steps.observation, (_project, id, seq, observation) => {
      Object.assign(this.#step(id), { observations: String(seq), latest: parse(observation) });
      return [];
    });
    this.#on(steps.withdraw, (id) => {
      this.#step(id).waiter = "cancelled";
      return [];
    });
    this.#on(steps.close, (id, state, outcome) => {
      Object.assign(this.#step(id), { state, waiter: state, closed: true, outcome: parse(outcome) });
      return [];
    });
    const stepsOf = (itemId: string) => [...this.#steps].filter(([, row]) => row.item_id === itemId);
    this.#on(steps.ofItem, (id) => stepsOf(id).map(([stepId]) => stepId));
    this.#on(steps.orphan, (id) =>
      stepsOf(id)
        .filter(([, row]) => !row.closed)
        .map(([stepId]) => stepId),
    );

    const activityKey = (workflow: string, seq: number) => JSON.stringify([workflow, seq]);
    this.#raw(core.priorActivity, (workflow, seq) => rows(this.#effects.get(activityKey(workflow, seq))));
    this.#on(core.claimActivity, (_project, workflow, seq, operation, digest) => {
      this.#effects.set(activityKey(workflow, seq), { operation, input_digest: digest });
      return [true];
    });
    this.#on(core.saveActivity, (workflow, seq, result, _events) => {
      const key = activityKey(workflow, seq);
      this.#effects.set(key, { ...this.#effects.get(key), result: parse(result) });
      return [true];
    });
    this.#on(evidence.lockLabels, () => [0]);
    this.#on(evidence.appendContent, () => ["inserted"]);
    this.#on(core.revisions, (_project, kind, id, count) => {
      const key = JSON.stringify([kind, id]);
      const next = (this.#revisions.get(key) ?? 0) + count;
      this.#revisions.set(key, next);
      return [next];
    });
    this.#on(core.advance, (_project, count) => {
      this.#position += count;
      return [this.#position];
    });
    this.#on(core.publish, () => []);
  }

  #step(id: string) {
    const row = this.#steps.get(id);
    if (!row) throw new Error(`Missing step ${id}`);
    return row;
  }

  step(id: ItemId) {
    return [...this.#steps.values()]
      .filter(({ item_id }) => item_id === id)
      .map(({ state, waiter }) => ({ state, waiter }));
  }

  sealResearch(entry: {
    itemId: ItemId;
    traversalId: string;
    runId: string;
    artifactId: string;
    resultDigest: Digest;
    mediaKind: string;
    labels?: Labels;
  }) {
    this.#research.push({
      item_id: entry.itemId,
      traversal_id: entry.traversalId,
      checkpoint_id: entry.artifactId,
      run_id: entry.runId,
      digest: entry.resultDigest,
      media_kind: entry.mediaKind,
      labels: entry.labels ?? { untrusted: true, sensitive: false, uSources: [entry.runId], sSources: [] },
    });
  }

  async open({ verifiedOwnerChannel = false }: { verifiedOwnerChannel?: boolean } = {}) {
    const actor = { instanceId: "test", actorId: "worker", kind: "service" } as const;
    const run = <T>(fn: (tx: ProjectTx) => Promise<T>) => {
      const query: Tx["query"] = async (statement, ...args) => {
        const handle = this.#handlers.get(statement);
        if (!handle) throw new Error(`Unhandled memory statement: ${statement.text}`);
        // Each handler was registered with the parameter and result types of this same statement.
        return handle(args) as readonly ReturnType<typeof statement.decode>[];
      };
      const answer = this.#tail.then(() => fn({ query, duringWrite: (write) => write({ query }) }));
      this.#tail = answer.then(
        () => {},
        () => {},
      );
      return answer;
    };
    const db = openRepositoriesFor({
      close: async () => {},
      isOwner: () => true,
      listProjects: async () => [this.projectId],
      resolveScope: async () => ok({ projectId: this.projectId }),
      withProjectTx: (_context, fn) => run(fn),
      withMachineTx: run,
    });
    const service = await db.resolveScope(actor, this.projectId);
    const owner = await db.resolveScope(
      verifiedOwnerChannel
        ? {
            kind: "client",
            actor: { instanceId: "owners-login", actorId: "owner", kind: "human" },
            principalScopeId: "owner",
            clientId: "cli",
            accountId: "owner",
            sessionId: "owner",
            verifiedOwnerChannel: true,
            origin: "human",
            channel: "cli",
          }
        : {
            kind: "client",
            actor,
            principalScopeId: "owner",
            clientId: "owner",
            accountId: "owner",
            sessionId: "owner",
            verifiedOwnerChannel: false,
            origin: "connector",
          },
      this.projectId,
    );
    if (!service.ok || !owner.ok) throw new Error("Could not open in-memory item-start project");
    return { context: service.value, owner: owner.value, actor, db };
  }
}
