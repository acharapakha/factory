import {
  type ActorRef,
  type ClientPrincipal,
  type Digest,
  validateClientPrincipal,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err } from "@acharapakha/factory-contracts/kernel";
import { instanceProject } from "../directory.ts";
import { StorageRefusal, TransactionError } from "../errors.ts";
import { lookupToken } from "../statements/assemblies.ts";
import {
  advance,
  claimActivity,
  positions,
  priorActivity,
  publish,
  revisions,
  saveActivity,
} from "../statements/core.ts";
import { consume } from "../statements/delivery.ts";
import { ledgerPage } from "../statements/evidence.ts";
import { openStore, type ProjectContext } from "../store.ts";
import { isProject, type Options, type ProjectTx, type Tx } from "../transaction.ts";
import { appendQuote, checkedQuote, type Quote } from "./citing.ts";
import { type Artifact, appendEntries, type LedgerEntry, labelCursor, raise } from "./evidence.ts";
import { enqueueIntent, type Intent } from "./outbox.ts";
import { conflict, invalid } from "./refusal.ts";

interface Repository {
  updateWaiting: () => boolean;
  updateBegun: () => boolean;
  client: ClientPrincipal | undefined;
  ownerChannel: string | undefined;
  takeoverGrant: boolean;
  actor: ActorRef;
  principalScopeId: string | undefined;
  owner: boolean;
  /** The owner for whom a chat reads what is addressed to them. Never set for anybody else. */
  chatOf: ActorRef | undefined;
  run<T>(write: (tx: ProjectTx) => Promise<T>): Promise<T>;
  /** Read-only, with every read on the same commit. */
  snapshot<T>(read: (tx: Tx) => Promise<T>): Promise<T>;
  /** As `run`, with every read on the same commit. A row committed by another since then gives `conflict`. */
  runOnSnapshot<T>(write: (tx: Tx) => Promise<T>): Promise<T>;
}
const issued = new WeakMap<ProjectContext, Repository>();
export function repository(ctx: ProjectContext) {
  const bound = issued.get(ctx);
  if (!bound) throw new TransactionError("not_found");
  return bound;
}

/** Whether the context was opened by an owner of the project, and not only by a member. */
export const isOwner = (ctx: ProjectContext): boolean => repository(ctx).owner;

/** Whether the context reads what is for the owner alone: the owner does, and so does a chat of theirs. */
export const readsAsOwner = (ctx: ProjectContext): boolean =>
  repository(ctx).owner || repository(ctx).chatOf !== undefined;

/** Whether the login store issued this login to a program or a chat on behalf of `sponsor`. */
const actsFor = ({ actor, origin }: ClientPrincipal, sponsor: ActorRef): boolean =>
  (origin === "connector" ||
    origin === "chat" ||
    origin === "takeover" ||
    origin === "mcp-read" ||
    origin === "mcp-takeover") &&
  actor.kind === "client" &&
  actor.via !== undefined &&
  actor.onBehalfOf === sponsor.actorId &&
  actor.instanceId === sponsor.instanceId;

export const openRepositories = (options: Options, updateWaiting?: () => boolean, updateBegun?: () => boolean) =>
  openRepositoriesFor(openStore(options), updateWaiting, updateBegun);

export function openRepositoriesFor(
  store: Pick<
    ReturnType<typeof openStore>,
    "close" | "isOwner" | "listProjects" | "resolveScope" | "withMachineTx" | "withProjectTx"
  >,
  updateWaiting = () => false,
  updateBegun = () => false,
) {
  return {
    close: store.close,
    /** Before a project is known. Recheck the live fence with `checkRunTokenBinding` in the scope it names. */
    lookupRunToken: async (tokenHash: Digest) =>
      validateDigest(tokenHash)
        ? (await store.withMachineTx((tx) => tx.query(lookupToken, Buffer.from(tokenHash.slice(7), "hex"))))[0]
        : undefined,
    /** The projects this client can open. With `sponsor` a login issued on their behalf gets what that person owns. */
    listProjects: (client: ClientPrincipal, sponsor?: ActorRef) =>
      validateClientPrincipal(client)
        ? sponsor && actsFor(client, sponsor)
          ? store.listProjects(sponsor, true)
          : store.listProjects(client.actor)
        : Promise.resolve([]),
    /**
     * With `sponsor` a login that was issued to a program or a chat on this person's behalf opens a project that this person
     * owns, as a member and never as the owner. What it does is recorded under its own name.
     */
    async resolveScope(principal: ActorRef | ClientPrincipal, ref: string, sponsor?: ActorRef) {
      if (!principal || typeof principal !== "object") return err("not_found" as const);
      const identity = structuredClone(principal);
      const client = validateClientPrincipal(identity) ? identity : undefined;
      if ("actor" in identity && !client) return err("not_found" as const);
      const actor = "actor" in identity ? identity.actor : identity;
      const own = isProject(ref) && ref !== instanceProject;
      const grantee = own && sponsor && client && actsFor(client, sponsor) ? sponsor : actor;
      if (
        (client?.origin === "takeover" || client?.origin === "mcp-read" || client?.origin === "mcp-takeover") &&
        grantee === actor
      )
        return err("not_found" as const);
      const scope = await store.resolveScope(grantee, ref);
      // Being a member is not enough to let a program in.
      if (scope.ok && grantee !== actor && !store.isOwner(scope.value)) return err("not_found" as const);
      if (scope.ok) {
        const context = scope.value;
        issued.set(context, {
          updateWaiting,
          updateBegun,
          client,
          ownerChannel: client?.verifiedOwnerChannel ? client.channel : undefined,
          takeoverGrant: (client?.origin === "takeover" || client?.origin === "mcp-takeover") && grantee !== actor,
          actor,
          principalScopeId: client?.principalScopeId,
          owner: grantee === actor && store.isOwner(context),
          chatOf: client?.origin === "chat" && grantee !== actor ? grantee : undefined,
          run: (fn) => store.withProjectTx(context, fn),
          snapshot: (fn) => store.withProjectTx(context, fn, "read"),
          runOnSnapshot: (fn) => store.withProjectTx(context, fn, "write"),
        });
      }
      return scope;
    },
  };
}
export async function listPositions(ctx: ProjectContext) {
  return repository(ctx).run((tx) => tx.query(positions));
}

export async function page(tx: Tx, after: number, limit: number) {
  if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    invalid("Invalid ledger page");
  return tx.query(ledgerPage, after, limit);
}

export function readLedger(ctx: ProjectContext, after: number, limit: number) {
  return repository(ctx).run((tx) => page(tx, after, limit));
}

// PostgreSQL text and jsonb cannot represent NUL, including in an object key.
export function rejectNul(value: unknown) {
  if (typeof value === "string" && value.includes("\0")) invalid("INVALID_NUL");
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      rejectNul(key);
      rejectNul(item);
    }
  }
}

interface Request {
  workflowId: string;
  effectSeq: number;
  operation: string;
  input: JsonValue;
}
interface Batch {
  result: JsonValue;
  entries?: readonly LedgerEntry[];
  artifacts?: readonly Artifact[];
  intents?: readonly Intent[];
  /** Words of the caller that belong to this write. They are stored with it or not at all. */
  quotes?: readonly Quote[];
}

function operations(tx: Tx, project: string) {
  return {
    async consume(consumer: string, eventId: string) {
      if (!validateId(consumer) || !validateId(eventId)) throw new Error("Invalid inbox identity");
      return (await tx.query(consume, project, consumer, eventId)).length === 1;
    },
    readLedger: (after: number, limit: number) => page(tx, after, limit),
    labelCursor: () => labelCursor(tx),
    raiseContextLabels: raise.bind(undefined, tx),
  };
}

type Emitted = Awaited<ReturnType<typeof appendEntries>>;
async function assignPositions(tx: Tx, project: string, events: Emitted) {
  if (!events.length) return;
  // Neither validated identifier contains NUL. It sorts before every permitted character.
  const key = ({ aggregate: { kind, id } }: Emitted[number]) => `${kind}\0${id}`;
  const groups = new Map<string, { kind: string; id: string; count: number; revision: number }>();
  for (const event of events) {
    const group = groups.get(key(event)) ?? { ...event.aggregate, count: 0, revision: 0 };
    group.count++;
    groups.set(key(event), group);
  }
  for (const name of [...groups.keys()].sort()) {
    const group = groups.get(name);
    if (!group) throw new Error("Missing aggregate");
    const [end] = await tx.query(revisions, project, group.kind, group.id, group.count);
    if (end === undefined || end < group.count) throw new Error("Revision missing");
    group.revision = end - group.count;
  }
  const [head] = await tx.query(advance, project, events.length);
  if (head === undefined || head < events.length) throw new Error("Feed head missing");
  let position = head - events.length;
  for (const event of events) {
    const group = groups.get(key(event));
    if (!group) throw new Error("Missing aggregate");
    await tx.query(
      publish,
      project,
      ++position,
      event.id,
      event.aggregate.kind,
      event.aggregate.id,
      ++group.revision,
      event.type,
      event.schemaId,
      JSON.stringify(event.header),
    );
  }
}

/** Stores facts within a transaction that already runs. */
export async function publishEntries(tx: Tx, project: string, actor: ActorRef, entries: readonly LedgerEntry[]) {
  await assignPositions(tx, project, await appendEntries(tx, project, actor, entries, []));
}

/** Refuses area work after the labels are locked, so a row that the area locks is always locked before them. */
function areaFirst(tx: Tx) {
  let labels = false;
  const mark = <A extends readonly unknown[], R>(call: (...args: A) => R) => {
    return (...args: A) => {
      labels = true;
      return call(...args);
    };
  };
  const area: Tx = {
    query: (statement, ...values) =>
      labels ? Promise.reject(new StorageRefusal("lock_order", "area after labels")) : tx.query(statement, ...values),
  };
  return { area, mark };
}

/** Finish a row already locked by the area once the batch has its final feed positions. */
export type AfterPositions = (finish: (tx: Tx) => Promise<void>) => void;

// Only repository modules bind operations. The package entry exports the resulting functions.
export function recordActivityWith<Area extends object>(
  bind: (tx: Tx, projectId: string, afterPositions: AfterPositions) => Area,
  lockOrder: "any" | "area_first" = "any",
) {
  return async function recordActivity(
    ctx: ProjectContext,
    request: Request,
    write: (ops: Readonly<ReturnType<typeof operations>> & { readonly area: Readonly<Area> }) => Promise<Batch>,
  ): Promise<JsonValue> {
    const { actor, ownerChannel, run } = repository(ctx);
    const { workflowId, effectSeq, operation, input } = request;
    if (
      typeof workflowId !== "string" ||
      !/^[a-zA-Z0-9._:/~-]{1,512}$/.test(workflowId) ||
      !validateId(operation) ||
      !Number.isSafeInteger(effectSeq) ||
      effectSeq < 0
    )
      throw new Error("Invalid activity identity");
    rejectNul(input);
    const hash = digest(input).slice(7);
    const project = ctx.projectId;
    return run(async (tx) => {
      const lookup = async () => (await tx.query(priorActivity, workflowId, effectSeq))[0];
      const prior = await lookup();
      if (prior || !(await tx.query(claimActivity, project, workflowId, effectSeq, operation, hash))[0]) {
        // A concurrent insert waits. READ COMMITTED gives the second lookup a fresh snapshot.
        const stored = prior ?? (await lookup());
        if (!stored) throw new Error("Activity result missing");
        if (stored.operation !== operation || stored.digest !== hash) conflict();
        return stored.result;
      }
      let finish: ((tx: Tx) => Promise<void>) | undefined;
      const afterPositions: AfterPositions = (save) => {
        if (lockOrder === "area_first" || finish) throw new StorageRefusal("lock_order", "late area write");
        finish = save;
      };
      const output = await tx.duringWrite((scoped) => {
        const ops = operations(scoped, project);
        if (lockOrder === "any")
          return write(Object.freeze({ ...ops, area: Object.freeze(bind(scoped, project, afterPositions)) }));
        const order = areaFirst(scoped);
        const area = Object.freeze(bind(order.area, project, afterPositions));
        const labelCursor = order.mark(ops.labelCursor);
        return write(
          Object.freeze({ ...ops, labelCursor, raiseContextLabels: order.mark(ops.raiseContextLabels), area }),
        );
      });
      const batch = structuredClone(output);
      rejectNul(batch);
      if (Object.keys(batch).some((field) => !["result", "entries", "artifacts", "intents", "quotes"].includes(field)))
        throw new Error("Unsupported activity output");
      const result = canonicalJson(batch.result);
      for (const quote of batch.quotes ?? [])
        await appendQuote(tx, checkedQuote(quote, { actor, ownerChannel, projectId: project }), await labelCursor(tx));
      const events = await appendEntries(tx, project, actor, batch.entries ?? [], batch.artifacts ?? []);
      for (const intent of batch.intents ?? []) await enqueueIntent(tx, project, intent);
      const [saved] = await tx.query(
        saveActivity,
        workflowId,
        effectSeq,
        result,
        JSON.stringify(events.map((e) => e.id)),
      );
      if (!saved) throw new Error("Activity result not saved");
      await assignPositions(tx, project, events);
      if (finish) await tx.duringWrite(finish);
      return JSON.parse(result) as JsonValue;
    });
  };
}

export const recordActivity = recordActivityWith(() => ({}));

/** The stored answer of an identical earlier call, or `undefined`. Changes nothing. */
export async function priorAnswer(tx: Tx, { workflowId, effectSeq, operation, input }: Request) {
  const [stored] = await tx.query(priorActivity, workflowId, effectSeq);
  if (stored && (stored.operation !== operation || stored.digest !== digest(input).slice(7))) conflict();
  return stored?.result;
}
