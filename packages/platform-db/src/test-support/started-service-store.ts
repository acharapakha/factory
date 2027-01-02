import {
  type ActorRef,
  type CommandReceipt,
  type Fence,
  type IntakeRecord,
  type LogicalTurn,
  type RunId,
  validateCommandReceipt,
  validateContract,
  validateIntakeRecord,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { instanceProject, lifecycle } from "../directory.ts";
import { ProvisionError } from "../errors.ts";
import type { IntakeTicket, ReservedTurn, StoredRunState } from "../index.ts";
import { openRepositoriesFor, repository } from "../repositories/activity.ts";
import { applyChange } from "../repositories/project-change.ts";
import type { openDirectory } from "../repositories/projects.ts";
import * as approvalSql from "../statements/approvals.ts";
import * as assembliesSql from "../statements/assemblies.ts";
import * as capacitySql from "../statements/capacity.ts";
import * as channelSql from "../statements/channel.ts";
import { byItem } from "../statements/citations.ts";
import * as coreSql from "../statements/core.ts";
import { stageFinal } from "../statements/delegations.ts";
import * as deliverySql from "../statements/delivery.ts";
import * as effectsSql from "../statements/effects.ts";
import { recordQuestion } from "../statements/handoffs.ts";
import { forOwner } from "../statements/human-steps.ts";
import * as intakesSql from "../statements/intakes.ts";
import * as itemsSql from "../statements/items.ts";
import * as lostSql from "../statements/lost-items.ts";
import { itemIntervals, itemTurnTimings } from "../statements/observations.ts";
import * as projectSql from "../statements/project-active.ts";
import { insertChange, insertPlace, placeChoice, readSetup, storedSetup, ticketPlace } from "../statements/projects.ts";
import * as relaySql from "../statements/relay.ts";
import { holdPlaces } from "../statements/releases.ts";
import * as remarksSql from "../statements/remarks.ts";
import { itemEvidence } from "../statements/run-evidence.ts";
import * as runSql from "../statements/runs.ts";
import { latestLayer, lockSettings, machinePointer } from "../statements/settings.ts";
import { bySubject, lastReturns, returns } from "../statements/ship.ts";
import * as spendSql from "../statements/spend.ts";
import * as stepUpSql from "../statements/step-up.ts";
import * as talkSql from "../statements/talk.ts";
import * as chatSql from "../statements/ticket-chat.ts";
import type { Statement } from "../statements.ts";
import type { ProjectTx } from "../transaction.ts";

export { ItemStartStore } from "./item-start-store.ts";

type IntakeRow = {
  record: IntakeRecord;
  ticket: IntakeTicket;
  item_id: string;
  try_number: number;
  work_type: string;
  repository: null;
  base_revision: null;
  status: null;
  end_reason: null;
  undelivered: boolean;
  received_at: Date;
};

type OutboxRow = {
  target: string;
  payload: JsonValue;
};
type PolicyRow = { mode: "manual" | "auto"; max_open: number; revision: number; draining: boolean };

type RunRow = {
  fence: Fence;
  state: Pick<StoredRunState, "tag"> & { runId: RunId; turn?: LogicalTurn; attachActive?: boolean };
  reservation?: ReservedTurn;
};

export function openMemoryProject(id: string = crypto.randomUUID()) {
  if (!validateProjectId(id)) throw new Error("Invalid fixture project");
  return {
    projectId: id,
    grants: new Map<string, number>(),
    intakes: new Map<string, IntakeRow>(),
    items: new Map<string, Row>(),
    traversalRuns: [] as Row[],
    spendStarts: [] as Row[],
    spendRuns: [] as Row[],
    chats: new Map<string, { ticket: string; deadline: number; turn: object; session: unknown }>(),
    returns: [] as Row[],
    citations: [] as Row[],
    questions: [] as Row[],
    joins: [] as Row[],
    findings: [] as Row[],
    summaries: [] as Row[],
    earlierLabels: [] as Row[],
    finals: [] as Row[],
    reviews: [] as Row[],
    spendAttempts: [] as Row[],
    runs: new Map<string, RunRow>(),
    receipts: new Map<string, CommandReceipt>(),
    outbox: [] as OutboxRow[],
    policy: undefined as PolicyRow | undefined,
    setup: undefined as Row | undefined,
    places: [] as Row[],
    /** The choice that an open ticket began under. */
    holds: new Map<string, number>(),
    challenges: new Set<unknown>(),
    /** Of the owner, in the installation: the time of the last save and the state. */
    stepUp: { mark: 0, snapshot: null } as Row,
  };
}

/** What setup would have stored for the project of this owner, with a valid snapshot of settings. */
export function setUpMemoryProject(project: Project, ownerId: string, snapshot: Row, run?: "machine") {
  const { projectId } = project;
  const empty = digest({});
  const ref = (layer: string, id: string) => ({
    projectId,
    kind: `settings_${layer}`,
    id,
    revision: "1",
    digest: empty,
    schemaId: "urn:factory:settings:SettingsPatch:1",
    labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    provenanceRef: "setup",
  });
  const repo = { repoId: "main", codeHostInstanceId: "host", externalRepoId: "remote", baseRef: "main" };
  project.setup = {
    setup: {
      provider: "claude",
      profileId: "main",
      workType: "ticket",
      allowedTeamIds: ["team"],
      configuration: { configId: "config", repos: [repo], connectors: [], profileImports: [] },
      ...(run && { run }),
    },
    digest: empty.slice(7),
    failed_step: null,
    snapshot: {
      ...snapshot,
      snapshotRef: { ...ref("snapshot", "snapshot"), schemaId: "urn:factory:settings:SettingsSnapshot:1" },
      layerRevisionRefs: [ref("user", ownerId), ref("project", projectId)],
      effectiveScope: { projectId, machineId: "machine" },
    },
    owner_layer: { layer: "user", subjectId: ownerId, values: {}, revision: 1, hash: empty },
  };
}

type Project = ReturnType<typeof openMemoryProject>;
type Row = Readonly<Record<string, unknown>>;

function transaction(project: Project): ProjectTx {
  const { receipts, intakes, runs, outbox, projectId } = project;
  function rows(statement: { text: string }, values: readonly unknown[]): readonly Row[] {
    const [first, second, third] = values;
    switch (statement) {
      case chatSql.history:
        return [...project.chats.values()]
          .filter((r) => r.ticket === first)
          .map((r) => ({ ...structuredClone(r), project_id: projectId, expired: r.deadline <= Date.now() }));
      case chatSql.insert:
        project.chats.set(String(values[3]), {
          ticket: String(second),
          deadline: Number(values[4]),
          turn: JSON.parse(String(values[5])),
          session: null,
        });
        return [];
      case chatSql.finish: {
        const row = project.chats.get(String(second));
        if (row && row.deadline > Date.now()) {
          Object.assign(row.turn, JSON.parse(String(third)));
          row.session = JSON.parse(String(values[3]));
          return [{ ms: "0" }];
        }
        return [];
      }
      // This store lists no handoffs.
      case recordQuestion:
        return [];
      case stepUpSql.clock:
        return [{ ms: String(Date.now()) }];
      case effectsSql.serialize:
      case approvalSql.newestOfItem:
      case itemIntervals:
      case itemTurnTimings:
      case forOwner:
        return [];
      case bySubject:
        return project.joins.filter((r) => r.kind === first && r.subject_id === second);
      case projectSql.projectActive:
      case projectSql.projectStatus:
        return [{ lifecycle: lifecycle.active, version: 1 }];
      case intakesSql.admissionPolicy:
        return project.policy ? [project.policy] : [];
      case intakesSql.saveAdmissionPolicy: {
        const [, mode, max_open, revision, draining] = values;
        if (
          (mode !== "manual" && mode !== "auto") ||
          typeof max_open !== "number" ||
          typeof revision !== "number" ||
          typeof draining !== "boolean"
        )
          throw new Error("Invalid policy");
        project.policy = { mode, max_open, revision, draining };
        return [];
      }
      case deliverySql.receipt:
        return [...receipts.values()]
          .filter((receipt) => receipt.principalScopeId === first && receipt.commandId === second)
          .map((receipt) => ({ receipt }));
      case deliverySql.accept: {
        const [, , , key, , json] = values;
        const receipt: unknown = JSON.parse(String(json));
        if (typeof key !== "string" || !validateCommandReceipt(receipt)) throw new Error("Invalid receipt");
        receipts.set(key, receipt);
        return [{}];
      }
      case relaySql.settleReceipt: {
        const receipt = receipts.get(String(first));
        if (!receipt || (second !== "declined" && second !== "applied")) throw new Error("Invalid receipt transition");
        const settled: unknown = {
          ...receipt,
          disposition: second,
          [second === "declined" ? "decline" : "resultingRef"]: JSON.parse(String(third)),
        };
        if (!validateCommandReceipt(settled)) throw new Error("Invalid settled receipt");
        receipts.set(String(first), settled);
        return [{ receipt: settled }];
      }
      case deliverySql.enqueue: {
        const [, , , , , target, contract, json] = values;
        const payload = JSON.parse(String(json)) as JsonValue;
        if (typeof target !== "string" || typeof contract !== "string" || !validateContract(contract, payload).ok)
          throw new Error("Invalid outbox row");
        outbox.push({ target, payload });
        return [{}];
      }
      case intakesSql.insertIntake: {
        const [, , , , tryNumber, itemId, workType, recordJson, ticketJson, receivedAt] = values;
        const record: unknown = JSON.parse(String(recordJson));
        if (
          typeof tryNumber !== "number" ||
          typeof itemId !== "string" ||
          typeof workType !== "string" ||
          !validateIntakeRecord(record)
        )
          throw new Error("Invalid intake insert");
        intakes.set(itemId, {
          record,
          ticket: JSON.parse(String(ticketJson)) as IntakeTicket,
          item_id: itemId,
          try_number: tryNumber,
          work_type: workType,
          base_revision: null,
          repository: null,
          status: null,
          end_reason: null,
          undelivered: false,
          received_at: new Date(String(receivedAt)),
        });
        return [];
      }
      case intakesSql.heldTickets:
        return [...intakes.values()].filter((i) => project.items.get(i.item_id)?.taken_at);
      case intakesSql.lockEndedItem: {
        const item = project.items.get(String(first));
        return item?.status === "failed" || item?.status === "cancelled" ? [{}] : [];
      }
      case intakesSql.takeOver: {
        const item = project.items.get(String(second));
        if (!item) throw new Error("Missing item");
        if (!item.taken_at) project.items.set(String(second), { ...item, taken_at: new Date() });
        return [];
      }
      case intakesSql.latestTry:
        return [...intakes.values()]
          .filter(
            ({ record: { sourceObject } }) =>
              sourceObject.connectorInstanceId === first && sourceObject.sourceObjectId === second,
          )
          .slice(-1)
          .map((i) => ({
            ...i,
            taken_over: !!project.items.get(i.item_id)?.taken_at,
          }));
      case intakesSql.deliveryWaits:
        return [];
      case intakesSql.openTries:
      case intakesSql.startedItems:
        return [...intakes.values()];
      case intakesSql.triesOfItems:
        return [...intakes.values()].filter(({ item_id }) => Array.isArray(first) && first.includes(item_id));
      case assembliesSql.workRuns:
        return project.traversalRuns
          .filter((r) => r.item_id === first && r.run_id)
          .map((r) => ({ ...r, model: null, review: false }));
      case runSql.endedRuns:
        return project.traversalRuns
          .filter((r) => Array.isArray(first) && first.includes(r.run_id))
          .map((r) => ({ ...r, ...project.items.get(String(r.item_id)) }));
      case runSql.itemOfRun:
        return project.spendRuns.filter(({ run_id }) => run_id === first);
      case runSql.itemAttemptUsage:
        return project.spendAttempts.filter(({ item_id }) => item_id === first);
      case runSql.readRun: {
        const row = runs.get(String(first));
        if (!row) return [];
        const { fence, state, reservation } = row;
        return [
          {
            project_id: projectId,
            run_id: fence.runId,
            generation: String(fence.generation),
            prior_attempt_id: fence.attemptId,
            attempt_id: fence.generation ? fence.attemptId : null,
            reason: "new_attempt",
            terminal: false,
            run_state: state,
            revision: "0",
            assignment_id: reservation?.logicalTurn.assignmentId ?? null,
            logical_turn_seq: String(reservation?.logicalTurn.logicalTurnSeq),
            turn_generation: String(reservation?.fence.generation),
            turn_attempt: reservation?.fence.attemptId,
          },
        ];
      }
      case itemsSql.item: {
        const item = project.items.get(String(first));
        return item ? [item] : [];
      }
      case itemsSql.itemsOf:
        return [...project.items.values()]
          .filter(({ item_id }) => Array.isArray(first) && first.includes(item_id))
          .map((row) => ({
            ...row,
            last_run_change_at: project.traversalRuns
              .filter(({ item_id }) => item_id === row.item_id)
              .map(({ changed_at }) => changed_at)
              .filter((at): at is Date => at instanceof Date)
              .reduce<Date | null>((latest, at) => (!latest || at > latest ? at : latest), null),
          }));
      case itemsSql.traversalRuns:
        return project.traversalRuns
          .filter(
            ({ item_id, traversal_id }) =>
              Array.isArray(first) &&
              Array.isArray(second) &&
              first.some((id, i) => id === item_id && second[i] === traversal_id),
          )
          .map((row) => ({
            ...row,
            reserved: runs.get(String(row.run_id))?.reservation !== undefined,
          }));
      case spendSql.spendStarts:
        return project.spendStarts;
      case spendSql.spendAttempts:
        return project.spendAttempts;
      case spendSql.runSpendAttempts:
        return project.spendAttempts.filter(({ item_id }) => Array.isArray(first) && first.includes(item_id));
      case spendSql.spendRuns:
        return project.spendRuns.filter(({ item_id }) => Array.isArray(first) && first.includes(item_id));
      case runSql.reviewLabels:
        return project.reviews.filter((row) => row.run_id === first).map(({ labels }) => ({ labels, reviewed: true }));
      case returns:
        return project.returns.filter((r) => r.subject_id === first);
      case byItem:
        return project.citations.filter((r) => r.item_id === first);
      case itemEvidence:
        return [{ evidence: { entries: [], artifacts: project.findings.filter((r) => r.item_id === first) } }];
      case stageFinal:
        return project.finals.filter((r) => r.item_id === first && r.traversal_id === second);
      case assembliesSql.itemChangeLabels: {
        const summaries = project.summaries.filter((r) => r.item_id === first);
        const heads = new Set(summaries.map((r) => r.head_revision));
        for (const run of project.traversalRuns) {
          if (run.item_id !== first) continue;
          if (run.head_revision) heads.add(run.head_revision);
          if (run.start) heads.add((run.start as Row).headRevision);
        }
        return [
          ...Array.from(heads, (head_revision) => {
            const body = summaries.find((r) => r.head_revision === head_revision)?.body as Row | undefined;
            return { head_revision, revision: body?.headRevision, labels: body?.labels };
          }),
          ...project.earlierLabels.filter((r) => r.item_id === first).map((r) => ({ ...r, revision: r.head_revision })),
        ];
      }
      case assembliesSql.earlierLabels:
        return project.earlierLabels.filter((r) => r.item_id === first && r.head_revision === second);
      case assembliesSql.summary:
        return project.summaries.filter((r) => r.item_id === first && r.head_revision === second);
      case assembliesSql.itemReviews:
        return project.reviews.filter(({ item_id }) => item_id === first);
      case assembliesSql.itemReviewHistory:
        return project.reviews
          .filter(({ item_id }) => item_id === first)
          .map((row) => ({ phase: "completed", focus: null, revoked: false, ...row }));
      case channelSql.sequence:
        return [{ last: String(project.questions.filter((q) => q.item_id === first).length) }];
      case remarksSql.openQuestions:
        return project.questions.filter((q) => q.item_id === first && q.open);
      case talkSql.questions:
        return project.questions.filter((q) => q.item_id === first);
      case remarksSql.writer:
      case remarksSql.remarks:
      case itemsSql.factTimes:
      case assembliesSql.reviewPlan:
      case readSetup:
      case storedSetup:
        return project.setup ? [project.setup] : [];
      case latestLayer:
        return [{ revision: "1", layer_values: {}, hash: digest({}).slice(7) }];
      case placeChoice:
        return project.places.slice(-1);
      case ticketPlace: {
        const held = project.holds.get(String(first));
        return held === undefined
          ? project.places.slice(-1)
          : project.places.filter(({ choice }) => choice === String(held));
      }
      case stepUpSql.lockOwner:
        return [{ owner: project.stepUp }];
      case stepUpSql.saveOwner:
        project.stepUp = { mark: Number(second), snapshot: JSON.parse(String(third)) };
        return [{ saved: true }];
      case insertPlace:
        project.places.push({
          choice: String(second),
          place: third,
          readable: JSON.parse(String(values[3])),
          commands: JSON.parse(String(values[4])),
        });
        return [];
      case holdPlaces:
        for (const item of intakes.keys()) if (!project.holds.has(item)) project.holds.set(item, Number(second));
        return [];
      case insertChange:
        if (project.challenges.has(values[9])) return [];
        project.challenges.add(values[9]);
        return [{}];
      case assembliesSql.lastAssignmentReview:
      case assembliesSql.lastReviews:
      case coreSql.head:
      case effectsSql.bodiesOfItems:
      case approvalSql.list:
      case capacitySql.waitingForSlot:
      case capacitySql.holdingSlot:
      case deliverySql.recordChannel:
      case intakesSql.lockStarts:
      case intakesSql.supersedeTrackerUpdates:
      case intakesSql.lastTryStates:
      case lastReturns:
      case lockSettings:
      case machinePointer:
      case intakesSql.repairWaits:
      case assembliesSql.providerWaits:
      case itemsSql.pendingShipment:
      case itemsSql.anyShipment:
      case itemsSql.deliveryClaims:
      case itemsSql.stageTurns:
      case lostSql.missingWorkflows:
      case lostSql.standstills:
      case runSql.itemTurns:
      case runSql.itemUsage:
      case capacitySql.agentSeconds:
        return [];
      default:
        throw new Error(`Unhandled statement: ${statement.text}`);
    }
  }
  const tx: ProjectTx = {
    async query<P extends readonly unknown[], R>(statement: Statement<P, R>, ...values: P) {
      return rows(statement, values).map(statement.decode);
    },
    duringWrite: (write) => write(tx),
  };
  return tx;
}

export function memoryRepositories(ownerActorId: string, project: Project, others: readonly Project[]) {
  const installation = openMemoryProject(instanceProject);
  const projects = new Map([...others, project, installation].map((target) => [target.projectId, target]));
  const grant = (right: number, target = project) => {
    projects.set(target.projectId, target);
    target.grants.set(ownerActorId, right);
  };
  const contexts = new WeakMap<object, { target: Project; actorId: string }>();
  const database = openRepositoriesFor({
    async close() {},
    async withMachineTx() {
      throw new Error("Unexpected machine transaction");
    },
    isOwner(context) {
      const bound = contexts.get(context);
      return bound?.target.grants.get(bound.actorId) === 1;
    },
    async resolveScope(actor: ActorRef, ref: string) {
      const target = validateProjectId(ref) ? projects.get(ref) : ref === "_instance" ? installation : undefined;
      if (!target?.grants.has(actor.actorId)) return err("not_found");
      const context = { projectId: target.projectId };
      contexts.set(context, { target, actorId: actor.actorId });
      return ok(context);
    },
    async listProjects(actor, owned) {
      return [...projects.values()]
        .filter(({ projectId, grants }) => {
          const grant = grants.get(actor.actorId);
          return projectId !== instanceProject && (owned ? grant === 1 : grant !== undefined);
        })
        .map(({ projectId }) => projectId);
    },
    withProjectTx(context, work) {
      const bound = contexts.get(context);
      if (!bound) throw new Error("Unknown project context");
      return work(transaction(bound.target));
    },
  });
  /** Like the operator's directory, which takes only an owner's verified login and then checks the proof. */
  const directory: Pick<ReturnType<typeof openDirectory>, "commitChange"> = {
    async commitChange(context, request, proof, check, guard) {
      const { owner, client } = repository(context);
      const bound = contexts.get(context);
      if (!owner || !client?.verifiedOwnerChannel || !bound) throw new ProvisionError("not_owner");
      const { receipts } = bound.target;
      const before = new Map(receipts);
      try {
        const tx = transaction(bound.target);
        return await applyChange(tx, context, client, { tag: "active", version: 1 }, request, proof, check, guard);
      } catch (error) {
        // A refused change rolls back its receipt. It wrote nothing else yet.
        receipts.clear();
        for (const entry of before) receipts.set(...entry);
        throw error;
      }
    },
  };
  return { database, directory, grant, grantInstance: () => grant(1, installation) };
}
