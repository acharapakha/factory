// What the factory would have stored, in memory. Every stand-in reads and writes this one state, so an ID or
// digest that one activity gives and another does not know is refused here, and the test that caused it fails.

import type {
  ApprovalScope,
  Digest,
  EffectProposal,
  Fence,
  LogicalTurn,
  ReviewAnswer,
  StepDisposition,
} from "@acharapakha/factory-contracts";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import type { WorkInterval } from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/workflow";

/** A whole Git commit ID made of one repeated character. */
export const commit = (character: string): string => character.repeat(40);

export const sameFence = (a: Fence, b: Fence): boolean =>
  a.runId === b.runId && a.attemptId === b.attemptId && a.generation === b.generation;

interface Recorded {
  readonly request: string;
  readonly revision: number;
}

/** Transitions as stored: one for each place in the workflow's sequence. */
interface Ledger {
  state: string;
  readonly transitions: Map<number, Recorded>;
}

export interface ItemRow extends Ledger {
  readonly itemId: string;
  readonly intakeId: string;
  readonly manifestId: string;
  readonly objectiveRef: string;
  assessmentRef?: string;
  accepted?: { readonly revisionRef: string; readonly traversalId: string };
}

interface Session {
  readonly assignmentId: string;
  readonly runtimeManifestRef: string;
  readonly selectionRevision: number;
  assemblyDigest?: Digest;
  tokenHash?: Digest;
  tokenBound?: boolean;
  open?: boolean;
}

export interface RunRow extends Ledger {
  readonly runId: string;
  fence: Fence;
  /** What the run works on. `session.fenceAttempt.v1` does not name it, so it is unknown until the profile is chosen. */
  work?: { readonly itemId: string; readonly traversalId: string; readonly assignmentId: string };
  /** Its last fence is a stop: nothing of it can write any more. A new attempt opens it again. */
  stopped: boolean;
}

export interface TurnRow {
  readonly turn: LogicalTurn;
  fence: Fence;
  state: "reserved" | "committed" | "abandoned";
  readonly batchId: string;
  objectiveRef?: string;
  contentDigest?: Digest;
  /** Sealed by the host when the turn ended. */
  journal?: { readonly ref: string; readonly digest: Digest; readonly head?: string };
  /** What the turn of a review answered. */
  review?: ReviewAnswer["answer"];
  checkpointId?: string;
  outcome?: "continue" | "result";
}

export interface OperationRow {
  readonly operationId: string;
  readonly proposalId: string;
  readonly proposal: EffectProposal;
  assessmentRef?: string;
}

export interface ApprovalRow {
  readonly scope: ApprovalScope;
  /** The operation it is for, by ID. */
  readonly operationId: string;
  state: "pending" | "approved" | "denied" | "expired";
  /** The steps that used their one invocation. */
  readonly used: Set<string>;
}

/** A queue of things that happened. A test waits for the next one instead of asking again and again. */
class Events<T> {
  readonly #ready: T[] = [];
  readonly #waiting: ((value: T) => void)[] = [];

  push(value: T): void {
    const take = this.#waiting.shift();
    if (take) take(value);
    else this.#ready.push(value);
  }

  next(): Promise<T> {
    const value = this.#ready.shift();
    return value === undefined ? new Promise((resolve) => this.#waiting.push(resolve)) : Promise.resolve(value);
  }
}

export class World {
  readonly projectId: ProjectId;
  /** Everything a stand-in refused. A test that expects none fails on the first. */
  readonly problems: string[] = [];
  readonly calls: ActivityName[] = [];
  /** Turns the host loses before one ends well. */
  losses = 0;
  /** Set, the first turn begins and ends without a result once this is resolved. */
  hold: PromiseWithResolvers<void> | null = null;
  /** In a timed review, let the deadline pass while an activity is still running. */
  passLimit?: (afterRun?: Fence["runId"]) => Promise<void>;
  skipUntil?: (event: Promise<void>) => Promise<void>;
  /** The profile's provider can't be used any more once a run was lost. */
  providerGone = false;
  /** Turns that end with a check-in due and no result, before one ends with a result. */
  checkIns = 0;
  /** Asks for the merge that find CI still running. */
  ciPending = 1;

  readonly intakes = new Map<string, "received" | "admitted">();
  readonly items = new Map<string, ItemRow>();
  /** The item of each traversal. */
  readonly traversals = new Map<string, string>();
  readonly sessions = new Map<string, Session>();
  /** The session of each start of an agent's sandbox. */
  readonly opened: string[] = [];
  readonly runs = new Map<string, RunRow>();
  readonly intervals: WorkInterval[] = [];
  readonly turns: TurnRow[] = [];
  /** The request that holds the one slot. */
  slot: string | null = null;
  /** What the gate planned, by operation key. */
  readonly plans = new Map<string, EffectProposal>();
  readonly operations = new Map<string, OperationRow>();
  /** Every dispatch attempt with its one answer. */
  readonly attempts = new Map<string, { readonly request: string; readonly answer: StepDisposition }>();
  readonly approvals = new Map<string, ApprovalRow>();
  readonly roundStarted = new Events<string>();
  readonly approvalAsked = new Events<ApprovalRow>();
  readonly turnCommitted = new Events<TurnRow>();
  readonly turnBegun = new Events<TurnRow>();
  /** Every state a run came to, in order. */
  readonly runStates = new Events<{ readonly runId: string; readonly state: string }>();
  /** The run of each turn that a test holds open. */
  readonly turnStarted = new Events<Fence["runId"]>();
  /** The fake code host: one repository with one branch besides main. */
  readonly codeHost: { main: string; branch: string | null; pullRequest: "none" | "open" | "merged" } = {
    main: commit("0"),
    branch: null,
    pullRequest: "none",
  };
  #ids = 0;

  constructor(projectId: ProjectId) {
    this.projectId = projectId;
  }

  id(prefix: string): string {
    this.#ids += 1;
    return `${prefix}-${this.#ids}`;
  }

  count(name: ActivityName): number {
    return this.calls.filter((call) => call === name).length;
  }

  /** Refuses for good, so a mismatch ends the workflow instead of being repeated for ever. */
  refuse(problem: string, code = "invalid_request"): never {
    this.problems.push(problem);
    throw ApplicationFailure.nonRetryable(problem, code);
  }

  must(holds: boolean, problem: string): asserts holds {
    if (!holds) this.refuse(problem);
  }

  known<T>(value: T | undefined, what: string): T {
    return value ?? this.refuse(`${what} is not known`);
  }

  item(itemId: string | undefined): ItemRow {
    return this.known(this.items.get(itemId ?? ""), `item ${itemId}`);
  }

  /** The item and traversal a scope names, which must belong together. */
  traversal(scope: { readonly itemId?: string; readonly traversalId?: string }): ItemRow {
    const { itemId, traversalId } = scope;
    const owner = this.known(this.traversals.get(traversalId ?? ""), `traversal ${traversalId}`);
    this.must(owner === itemId, `traversal ${traversalId} belongs to ${owner}, not ${itemId}`);
    return this.item(itemId);
  }

  /** The run under its current fence. An older attempt is refused, as storage would. */
  live(fence: Fence): RunRow {
    const run = this.known(this.runs.get(fence.runId), `run ${fence.runId}`);
    if (!sameFence(run.fence, fence)) {
      this.refuse(`run ${fence.runId}: ${fence.attemptId} is not its current attempt`, "attempt_superseded");
    }
    return run;
  }

  session(sessionId: string): Session {
    return this.known(this.sessions.get(sessionId), `session ${sessionId}`);
  }

  turn(turn: LogicalTurn): TurnRow {
    const same = ({ turn: row }: TurnRow) =>
      row.assignmentId === turn.assignmentId && row.logicalTurnSeq === turn.logicalTurnSeq;
    return this.known(this.turns.find(same), `turn ${turn.logicalTurnSeq} of ${turn.assignmentId}`);
  }

  /** The turn that the live attempt holds. */
  reserved(turn: LogicalTurn, fence: Fence): TurnRow {
    this.live(fence);
    const row = this.turn(turn);
    this.must(
      row.state === "reserved" && sameFence(row.fence, fence),
      `turn ${turn.logicalTurnSeq} is not reserved by ${fence.attemptId}`,
    );
    return row;
  }

  /** The committed result of the item's last run in the traversal, or in any. */
  result(itemId: string, traversalId?: string): TurnRow | undefined {
    return this.turns.findLast(({ state, fence }) => {
      const work = this.runs.get(fence.runId)?.work;
      return (
        state === "committed" &&
        work?.itemId === itemId &&
        (traversalId === undefined || work.traversalId === traversalId)
      );
    });
  }

  /** The commit of the item's last run that made one. */
  head(itemId: string): string | undefined {
    const made = this.turns.findLast(
      ({ state, fence, journal }) =>
        state === "committed" && journal?.head && this.runs.get(fence.runId)?.work?.itemId === itemId,
    );
    return made?.journal?.head;
  }

  lastTraversal(itemId: string): string | undefined {
    return [...this.traversals].findLast(([, owner]) => owner === itemId)?.[0];
  }

  /** The answer of a review, as the owner is shown it: its run completed, and the item has gone on from there. */
  answered(itemId: string): ReviewAnswer["answer"] | undefined {
    const given = this.turns.findLast(({ state, review }) => state === "committed" && review !== undefined);
    const run = this.runs.get(given?.fence.runId ?? "");
    const last = this.lastTraversal(itemId);
    return run?.state === "completed" && run.work?.traversalId !== last ? given?.review : undefined;
  }

  operation(operationId: string): OperationRow {
    const found = [...this.operations.values()].find((operation) => operation.operationId === operationId);
    return this.known(found, `operation ${operationId}`);
  }

  /** Stores one transition for its place in the sequence. A repeat gets the first answer, another request a conflict. */
  record(ledger: Ledger, input: { readonly effectSeq: number; readonly fromState: string; readonly toState: string }) {
    const request = JSON.stringify(input);
    const { effectSeq, fromState, toState } = input;
    const stored = ledger.transitions.get(effectSeq);
    if (stored) {
      if (stored.request !== request) this.refuse(`effect ${effectSeq} was another transition`, "IDEMPOTENCY_CONFLICT");
      return stored.revision;
    }
    this.must(ledger.state === fromState, `a transition from ${fromState}, but the stored state is ${ledger.state}`);
    ledger.state = toState;
    const revision = ledger.transitions.size + 1;
    ledger.transitions.set(effectSeq, { request, revision });
    return revision;
  }

  /** What must not be left when the item has ended. */
  leftovers(): string[] {
    return [
      ...(this.slot === null ? [] : [`slot of ${this.slot}`]),
      ...[...this.sessions].filter(([, { open }]) => open).map(([sessionId]) => `session ${sessionId}`),
      ...this.turns.filter(({ state }) => state === "reserved").map(({ turn }) => `turn ${turn.logicalTurnSeq}`),
      ...[...this.runs.values()].filter(({ stopped }) => !stopped).map(({ runId }) => `run ${runId}`),
    ];
  }
}
