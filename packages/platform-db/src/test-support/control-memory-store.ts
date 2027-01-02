import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { openRepositoriesFor } from "../repositories/activity.ts";
import * as assemblies from "../statements/assemblies.ts";
import { releaseLostRun } from "../statements/capacity.ts";
import * as channel from "../statements/channel.ts";
import type { Statement } from "../statements/core.ts";
import * as core from "../statements/core.ts";
import * as evidence from "../statements/evidence.ts";
import { recordHandoff } from "../statements/handoffs.ts";
import { abandonReserved } from "../statements/lost-items.ts";
import * as meter from "../statements/meter.ts";
import * as releases from "../statements/releases.ts";
import * as runs from "../statements/runs.ts";
import * as settings from "../statements/settings.ts";
import * as spend from "../statements/spend.ts";
import type { ProjectTx, Tx } from "../transaction.ts";

type Rows<S> = S extends { decode: (...args: never[]) => infer R } ? R : never;
type Turn = runs.StoredTurn & { logicalTurn: C.LogicalTurn; review?: C.ReviewAnswer | undefined };
type Ledger = Rows<typeof evidence.ledgerPage>;
type Decision = NonNullable<Rows<typeof meter.admission>["previous"]>;
const key = (...parts: readonly unknown[]) => JSON.stringify(parts);
const parse = <T>(value: string): T => JSON.parse(value);
const hex = (value: Buffer): C.Digest => `sha256:${value.toString("hex")}`;
const one = <T>(value: T | undefined): T[] => (value === undefined ? [] : [value]);
const at = "2026-01-01T00:00:00.000Z";
const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("Missing memory row");
  return value;
};

function tables() {
  return {
    activities: new Map<string, Rows<typeof core.priorActivity>>(),
    fences: new Map<string, Rows<typeof runs.readRun>>(),
    attempts: new Set<string>(),
    turns: new Map<string, Turn>(),
    reservations: new Map<string, Rows<typeof runs.reservation>>(),
    identities: new Map<string, [string, string, string, string]>(),
    sessions: new Map<string, Rows<typeof assemblies.session>>(),
    assemblyResults: new Map<string, Rows<typeof assemblies.result>>(),
    bindings: new Map<string, Rows<typeof channel.binding>>(),
    tokens: new Map<string, NonNullable<Rows<typeof assemblies.lookupToken>>>(),
    snapshots: new Map<string, C.SettingsSnapshot>(),
    policies: [] as Rows<typeof settings.lastPolicy>[],
    decisions: new Map<string, { snapshotId: string; decision: Decision; seq: number }>(),
    usage: new Map<string, runs.AttemptUsage>(),
    summaries: new Map<string, { body: C.ChangeSummary; hash: C.Digest }>(),
    labels: new Map<string, C.Labels>(),
    ledger: new Map<string, { body: Ledger["body"] }>(),
    feed: [] as Ledger[],
    notLaunched: new Set<string>(),
    revisions: new Map<string, number>(),
    position: 0,
    labelCursor: 0,
  };
}

/** Implements rows at the transaction seam so the actual repositories and domain rules still run. */
export class ControlMemory {
  #data = tables();
  #tail = Promise.resolve();
  readonly #handlers = new Map<object, (...args: never[]) => readonly unknown[]>();
  readonly #context;

  constructor(start: C.RunStart) {
    const { projectId, itemId, traversalId } = start;
    this.#context = { projectId };
    const on = <P extends readonly unknown[], R>(
      statement: Statement<P, R>,
      handle: NoInfer<(data: ReturnType<typeof tables>, ...params: P) => readonly R[]>,
    ) => this.#handlers.set(statement, (...params: never[]) => handle(this.#data, ...(params as unknown as P)));
    const turn = (d: ReturnType<typeof tables>, assignment: string, seq: number) =>
      required(d.turns.get(key(assignment, seq)));
    const live = (d: ReturnType<typeof tables>, run: string) => required(d.fences.get(run));
    const open = (runId: string, attemptId: string, generation: number): Rows<typeof runs.readRun> => ({
      fence: { runId, attemptId, generation } as C.Fence,
      state: { tag: "requested", runId: runId as C.RunId },
      reason: "new_attempt",
      active: generation > 0,
      terminal: false,
      ended: false,
      revision: 0,
      turn: null,
    });
    const revoke = (d: ReturnType<typeof tables>, runId: string) => {
      for (const [hash, token] of d.tokens) if (token.fence.runId === runId) d.tokens.delete(hash);
    };
    const held = (d: ReturnType<typeof tables>, run: string) => one(d.fences.get(run));
    on(runs.lockCreation, () => []);
    on(runs.shareFence, held);
    on(runs.lockFence, held);
    on(runs.openRun, (d, _, run) => {
      if (!d.fences.has(run)) d.fences.set(run, open(run, "none", 0));
      return [];
    });
    on(runs.firstFence, (d, _, run, attempt) => {
      d.fences.set(run, open(run, attempt, 1));
      return [];
    });
    on(runs.insertAttempt, (d, _, run, generation, attempt) => {
      const id = key(run, generation, attempt);
      if (d.attempts.has(id)) return [];
      d.attempts.add(id);
      return [true];
    });
    on(runs.advanceFence, (d, run, generation, attempt, reason, terminal) => {
      const row = live(d, run);
      if (row.fence.generation !== generation) return [];
      row.fence = {
        ...row.fence,
        generation: generation + 1,
        attemptId: (attempt ?? row.fence.attemptId) as C.AttemptId,
      };
      row.reason = reason as runs.Bump;
      row.active = attempt !== null;
      row.terminal = terminal;
      revoke(d, run);
      return [generation + 1];
    });
    on(runs.readRun, (d, run) => {
      const row = d.fences.get(run);
      if (!row) return [];
      const current = [...d.turns.values()].find((t) => t.fence.runId === run && !t.committed && !t.reason);
      return [{ ...row, turn: current ? { logicalTurn: current.logicalTurn, fence: current.fence } : null }];
    });
    on(runs.transition, (d, run, state) => {
      const row = live(d, run);
      row.state = parse(state);
      row.ended = runs.hasEnded(row.state);
      return [{ runId: row.fence.runId, revision: ++row.revision, recordedAt: at }];
    });
    // Runs of this store have no item, so the statement would find none to write for.
    on(recordHandoff, () => []);
    on(runs.endTokens, (d, run) => {
      revoke(d, run);
      return [];
    });
    on(runs.eligible, (d, run, generation, attempt, assignment) =>
      one(
        (d.identities.get(run)?.[2] === assignment && d.assemblyResults.has(key(run, generation, attempt))) ||
          undefined,
      ),
    );
    on(runs.agentRecords, (d, present) =>
      [...d.fences.values()].flatMap(({ fence, revision, state, ended }) => {
        const { runId, generation } = fence;
        const held = [...d.turns.values()].some(
          (turn) => turn.fence.runId === runId && !turn.reason && !turn.committed,
        );
        return ended && !held && !present.includes(runId)
          ? []
          : [
              {
                runId,
                itemId: d.identities.get(runId)?.[0] ?? runId,
                generation,
                revision,
                ended,
                held,
                working: state.tag === "in_turn",
              },
            ];
      }),
    );
    on(abandonReserved, (d, runId) => {
      for (const turn of d.turns.values())
        if (turn.fence.runId === runId && !turn.reason && !turn.committed) turn.reason = "stop_or_cancel";
      return [];
    });
    on(releaseLostRun, () => []);
    on(runs.releaseEndedTurn, (d, assignment) => {
      for (const turn of d.turns.values()) {
        if (
          turn.logicalTurn.assignmentId === assignment &&
          !turn.reason &&
          !turn.committed &&
          d.fences.get(turn.fence.runId)?.ended
        )
          turn.reason = "stop_or_cancel";
      }
      return [];
    });
    on(runs.reserve, (d, _, assignment, runId, generation, attemptId, lineage) => {
      const prior = [...d.turns.values()].filter((row) => row.logicalTurn.assignmentId === assignment);
      if (prior.some((row) => !row.reason && !row.committed)) return [];
      const seq = prior.length + 1;
      const logicalTurn = { projectId, assignmentId: assignment as C.AssignmentId, logicalTurnSeq: seq };
      if (!C.validateLogicalTurn(logicalTurn)) throw new Error("Invalid memory turn");
      d.turns.set(key(assignment, seq), {
        logicalTurn,
        fence: { runId, generation, attemptId } as C.Fence,
        lineage: parse(lineage),
        sealed: null,
        reason: null,
        committed: null,
      });
      return [seq];
    });
    const findTurn = (d: ReturnType<typeof tables>, assignment: string, seq: number) =>
      one(d.turns.get(key(assignment, seq)));
    on(runs.lockTurn, findTurn);
    on(runs.shareTurn, findTurn);
    on(runs.readTurn, (d, assignment, seq, checkpoint) =>
      findTurn(d, assignment, seq).filter((row) => row.committed?.disposition.checkpointId === checkpoint),
    );
    on(runs.committedTurn, (d, run, reference) =>
      [...d.turns.values()].flatMap((t) =>
        t.fence.runId === run &&
        t.committed &&
        [t.committed.outcome.resultRef, t.committed.disposition.checkpointId].includes(reference)
          ? [t.committed.outcome]
          : [],
      ),
    );
    on(runs.adopt, (d, assignment, seq, generation, attemptId, lineage, seal) => {
      const row = turn(d, assignment, seq);
      row.fence = { ...row.fence, generation, attemptId: attemptId as C.AttemptId };
      row.lineage = parse(lineage);
      row.sealed = seal && hex(seal);
      return [true];
    });
    on(runs.abandon, (d, assignment, seq, reason) => {
      turn(d, assignment, seq).reason = reason as C.TurnAbandonEvent;
      return [true];
    });
    on(runs.notLaunched, (d, run, generation, _attempt, seq) => {
      d.notLaunched.add(key(run, generation, seq));
      return [];
    });
    on(runs.commit, (d, assignment, seq, _, hash, checkpoint) => {
      const row = turn(d, assignment, seq);
      const { review, ...committed } = parse<NonNullable<Turn["committed"]> & { review?: C.ReviewAnswer }>(checkpoint);
      row.committed = { ...committed, digest: hex(hash) };
      row.review = review;
      return [true];
    });
    on(runs.reservation, (d, request) => one(d.reservations.get(request)));
    on(runs.rememberReservation, (d, _, id, assignment, seq, request) => {
      d.reservations.set(id, { request: parse(request), turn: turn(d, assignment, seq).logicalTurn });
      return [];
    });
    on(runs.heldTurn, (d, run, generation, seq) =>
      one(
        [...d.turns.values()].some(
          (t) =>
            t.logicalTurn.logicalTurnSeq === seq &&
            t.lineage.some((f) => f.runId === run && f.generation === generation),
        ) || undefined,
      ),
    );
    on(
      runs.saveUsage,
      (d, _, runId, generation, seq, newInputTokens, cachedInputTokens, outputTokens, cacheWriteTokens, atMost) => {
        const id = key(runId, generation, seq);
        if (d.usage.has(id)) return [];
        d.usage.set(id, {
          runId: runId as C.RunId,
          generation,
          turn: seq,
          provider: required(d.identities.get(runId))[3] as C.Id,
          model: "m",
          counts: {
            newInputTokens,
            cachedInputTokens,
            outputTokens,
            ...(cacheWriteTokens !== null && { cacheWriteTokens }),
            ...(atMost && { atMost: true }),
          },
          receivedAt: new Date(at),
        });
        return [];
      },
    );
    on(runs.itemOfRun, (d, run) => (d.identities.has(run) ? [itemId] : []));
    on(assemblies.activeItem, (_, item, traversal) =>
      item === itemId && traversal === traversalId ? ["item-manifest"] : [],
    );
    on(assemblies.summaryItem, (_, item, traversal) =>
      one((item === itemId && traversal === traversalId) || undefined),
    );
    on(assemblies.saveRun, (d, _, run, ...identity) => {
      if (!d.identities.has(run)) d.identities.set(run, identity);
      return [];
    });
    on(assemblies.matchingRun, (d, run, ...identity) =>
      one(isDeepStrictEqual(d.identities.get(run), identity) || undefined),
    );
    on(assemblies.saveAssembly, (d, _, session, _run, _gen, _attempt, snapshotId, _hash, assembly, content) => {
      if (d.sessions.has(session)) return [];
      d.sessions.set(session, { snapshotId, assembly: parse(assembly), content: parse(content) });
      return [true];
    });
    on(assemblies.session, (d, id) => one(d.sessions.get(id)));
    on(assemblies.saveResult, (d, _, run, gen, attempt, _session, _hash, request, result) => {
      d.assemblyResults.set(key(run, gen, attempt), { request: parse(request), result: parse(result) });
      return [];
    });
    on(assemblies.result, (d, run, gen, attempt) => one(d.assemblyResults.get(key(run, gen, attempt))));
    on(assemblies.launchOf, (d, run, gen, attempt) => {
      const id = d.assemblyResults.get(key(run, gen, attempt))?.request.sessionId;
      return one(id ? d.sessions.get(id)?.content : undefined);
    });
    on(assemblies.bind, (d, runId, generation, attemptId, hash, token, expiresAt) => {
      const row = live(d, runId);
      const result = d.assemblyResults.get(key(runId, generation, attemptId))?.result;
      if (
        !row.active ||
        row.ended ||
        row.terminal ||
        row.fence.generation !== generation ||
        row.fence.attemptId !== attemptId
      )
        return ["attempt_superseded"];
      if (!result || !("assemblyDigest" in result) || result.assemblyDigest !== hex(hash))
        return ["IDEMPOTENCY_CONFLICT"];
      const binding = { projectId, fence: row.fence, assemblyDigest: hex(hash), expiresAt };
      const prior = d.tokens.get(hex(token));
      if (prior) {
        const { expiresAt: _, ...previous } = prior;
        const { expiresAt: __, ...requested } = binding;
        return [isDeepStrictEqual(previous, requested) ? "bound" : "IDEMPOTENCY_CONFLICT"];
      }
      d.tokens.set(hex(token), binding);
      return ["bound"];
    });
    on(assemblies.lookupToken, (d, token) => one(d.tokens.get(hex(token))));
    on(assemblies.insertSummary, (d, _, item, revision, hash, body) => {
      const id = key(item, revision);
      if (d.summaries.has(id)) return [];
      d.summaries.set(id, { hash: hex(hash), body: parse(body) });
      return [true];
    });
    on(assemblies.sameSummary, (d, item, revision, hash) =>
      one(d.summaries.get(key(item, revision))?.hash === hex(hash) || undefined),
    );
    on(assemblies.summary, (d, item, revision) => one(d.summaries.get(key(item, revision))?.body));
    on(assemblies.saveHead, () => []);
    on(assemblies.selectedRun, (d, item, traversal) =>
      [...d.identities].flatMap(([run, [i, t]]) => (item === i && traversal === t ? [run as C.RunId] : [])).slice(-1),
    );
    on(assemblies.reviewPlan, () => []);
    on(assemblies.lastAssignmentReview, () => []);
    on(assemblies.lastReviews, (d, item) =>
      item !== itemId
        ? []
        : [...d.assemblyResults.values()].flatMap(({ request }) => {
            const { fence, sessionId } = request;
            const session = d.sessions.get(sessionId);
            const review = session?.content.review;
            if (!review || !session.content.workspace) return [];
            const rows = [...d.turns.values()].filter((t) => t.fence.runId === fence.runId);
            return [
              {
                runId: fence.runId,
                traversalId,
                headRevision: session.content.workspace.baseRevision,
                phase: live(d, fence.runId).state.tag,
                answer: rows.find((t) => t.review)?.review ?? null,
                launched: rows.length > 0,
                revoked: false,
                focus: null,
              },
            ];
          }),
    );
    on(releases.release, () => []);
    on(channel.bind, (d, _, assignment, seq, _batchId, hash, batch) => {
      d.bindings.set(key(assignment, seq), { batch: parse(batch), objectiveDigest: hash && hex(hash) });
      return [];
    });
    on(channel.binding, (d, assignment, seq) => one(d.bindings.get(key(assignment, seq))));
    on(channel.slots, () => []);
    on(channel.lockSlots, () => []);
    on(channel.bound, () => []);
    on(channel.mail, () => []);
    on(channel.labelSources, (d, run) => one(d.labels.get(run)));
    on(evidence.raiseLabels, (d, body) => {
      const { id, labels } = parse<{ id: string; labels: C.Labels }>(body);
      d.labels.set(id, labels);
      return [++d.labelCursor];
    });
    on(evidence.lockLabels, (d) => [d.labelCursor]);
    on(evidence.appendContent, (d, body) => {
      const entry = parse<{ id: string; body: Ledger["body"] }>(body);
      if (d.ledger.has(entry.id)) return ["replay"];
      d.ledger.set(entry.id, entry);
      return ["inserted"];
    });
    on(evidence.ledgerPage, (d, after, limit) => d.feed.filter(({ position }) => position > after).slice(0, limit));
    on(core.claimActivity, (d, _, workflow, seq, operation, digest) => {
      const id = key(workflow, seq);
      if (d.activities.has(id)) return [];
      d.activities.set(id, { operation, digest, result: null });
      return [true];
    });
    on(core.priorActivity, (d, workflow, seq) => one(d.activities.get(key(workflow, seq))));
    on(core.saveActivity, (d, workflow, seq, result) => {
      required(d.activities.get(key(workflow, seq))).result = parse(result);
      return [true];
    });
    on(core.revisions, (d, _, kind, id, count) => {
      const name = key(kind, id);
      const revision = (d.revisions.get(name) ?? 0) + count;
      d.revisions.set(name, revision);
      return [revision];
    });
    on(core.advance, (d, _, count) => {
      d.position += count;
      return [d.position];
    });
    on(core.head, (d) => [d.position]);
    on(core.publish, (d, _, position, eventId, kind, id, revision) => {
      const aggregate = { kind, id, revision };
      if (!C.validateAggregate(aggregate)) throw new Error("Invalid memory aggregate");
      d.feed.push({ position, eventId, aggregate, body: required(d.ledger.get(eventId)).body });
      return [];
    });
    on(settings.lockSettings, () => []);
    on(settings.machinePointer, () => []);
    on(settings.latestLayer, () => []);
    on(settings.lastPolicy, (d) => one(d.policies.at(-1)));
    on(settings.insertPolicy, (d, _, version, hash, _refs, rules) => {
      d.policies.push({ version, hash: hash.toString("hex"), rules: parse(rules) });
      return [];
    });
    on(settings.lastSnapshot, (d, machine) =>
      one([...d.snapshots.values()].filter((s) => s.machineId === machine).at(-1)),
    );
    on(settings.insertSnapshot, (d, _, _machine, _revision, id, _policy, _phash, _shash, _refs, body) => {
      d.snapshots.set(id, parse(body));
      return [];
    });
    on(meter.admission, (d, run, generation, _attempt, seq, id) => {
      const snapshot = d.snapshots.get(id);
      if (!snapshot) return [];
      const prior = d.decisions.get(key(run, generation, seq));
      return [
        {
          provider: required(d.identities.get(run))[3],
          model: "m",
          cap: snapshot.values["spend.hard_cap"] ?? null,
          revision: String(snapshot.revision),
          digest: snapshot.snapshotHash,
          previous: prior?.decision ?? null,
          snapshotId: prior?.snapshotId ?? null,
        },
      ];
    });
    const spendAttempts = (d: ReturnType<typeof tables>) =>
      [...d.turns.values()].flatMap((row) =>
        row.lineage.flatMap((fence) => {
          const { runId, generation } = fence;
          const turn = row.logicalTurn.logicalTurnSeq;
          const id = key(runId, generation, turn);
          const assembly = d.assemblyResults.get(key(runId, generation, fence.attemptId));
          const session = assembly && d.sessions.get(assembly.request.sessionId);
          if (!session) return [];
          const adopted = [...d.reservations.values()].some(
            ({ request }) =>
              request.adoption?.variant === "adopt_completed_journal" &&
              isDeepStrictEqual(request.adoption.turn, row.logicalTurn) &&
              isDeepStrictEqual(request.fence, fence),
          );
          if (adopted) return [];
          const usage = d.usage.get(id);
          const decision = d.decisions.get(id)?.decision;
          const current = isDeepStrictEqual(fence, row.fence);
          if (
            !usage &&
            (decision ? decision !== "allow" || d.notLaunched.has(id) : current && row.reason === "nothing_presented")
          )
            return [];
          const run = live(d, runId);
          const pending =
            !usage &&
            current &&
            !row.committed &&
            !row.reason &&
            run.active &&
            !run.terminal &&
            !run.ended &&
            run.fence.generation === generation;
          const { provider } = session.assembly;
          const { model } = session.content;
          return [
            {
              runId,
              generation,
              turn,
              provider,
              model,
              itemId,
              pending,
              counts: usage?.counts ?? null,
              receivedAt: usage?.receivedAt ?? null,
              decidedAt: decision ? at : null,
            },
          ];
        }),
      );
    on(meter.earlierUsage, (d) => spendAttempts(d).filter(({ decidedAt, pending }) => decidedAt !== null || !pending));
    on(meter.saveDecision, (d, _, run, generation, _attempt, seq, snapshotId, decision) => {
      d.decisions.set(key(run, generation, seq), { snapshotId, decision, seq });
      return [];
    });
    on(spend.spendStarts, (d) => {
      const values = [...d.snapshots.values()].at(-1)?.values;
      const cap = values?.["spend.hard_cap"];
      const warnThresholds = values?.["spend.warn_thresholds"];
      return [
        { itemId, workType: null, ticket: null, settings: cap && warnThresholds ? { cap, warnThresholds } : null },
      ];
    });
    on(spend.spendAttempts, (d) =>
      spendAttempts(d).map(({ receivedAt, ...row }) => ({ ...row, receivedAt: receivedAt?.toISOString() ?? null })),
    );
  }

  repositories(updateBegun?: () => boolean) {
    const store = {
      close: async () => {},
      isOwner: () => false,
      listProjects: async () => [this.#context.projectId],
      resolveScope: async () => ok(this.#context),
      withMachineTx: (read) => this.#transaction(read),
      withProjectTx: (_, read) => this.#transaction(read),
    } satisfies Parameters<typeof openRepositoriesFor>[0];
    return openRepositoriesFor(store, undefined, updateBegun);
  }

  async #transaction<T>(run: (tx: ProjectTx) => Promise<T>): Promise<T> {
    const previous = this.#tail;
    const slot = Promise.withResolvers<void>();
    this.#tail = slot.promise;
    await previous;
    const saved = structuredClone(this.#data);
    const tx: Tx = {
      query: async <P extends readonly unknown[], R>(statement: Statement<P, R>, ...params: P) => {
        const handle = this.#handlers.get(statement);
        if (!handle) throw new Error(`No memory implementation for ${statement.text}`);
        // Registration checks the row and parameter types for each statement identity.
        return structuredClone(handle(...(params as unknown as never[]))) as readonly R[];
      },
    };
    try {
      return await run({ ...tx, duringWrite: (write) => write(tx) });
    } catch (error) {
      this.#data = saved;
      throw error;
    } finally {
      slot.resolve();
    }
  }

  sessionAttempt(id: string) {
    return this.#data.sessions.get(id)?.assembly.attemptId;
  }

  turnRows() {
    return [...this.#data.turns.values()].map(({ logicalTurn, fence, reason, committed }) => ({
      seq: Number(logicalTurn.logicalTurnSeq),
      generation: fence.generation,
      reserved: !reason && !committed,
      abandon_reason: reason,
      checkpoint_id: committed?.disposition.checkpointId ?? null,
    }));
  }

  checkpointLabels() {
    return [...this.#data.turns.values()].map((row) => ({ labels: row.committed?.disposition.labels }));
  }

  summaryRows() {
    return [...this.#data.summaries.values()].map(({ body }) => ({ head_revision: body.headRevision }));
  }

  decisions() {
    return [...this.#data.decisions.values()].sort((a, b) => a.seq - b.seq).map(({ decision }) => ({ decision }));
  }

  liveTokens(run: string) {
    return [...this.#data.tokens.values()].filter((token) => token.fence.runId === run).length;
  }
}
