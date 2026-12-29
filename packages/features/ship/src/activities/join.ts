import {
  type BaseJoin,
  type BaseJoinRequest,
  type ChangeSummary,
  type Digest,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import type { Reads } from "@acharapakha/factory-platform-db";
import { GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { recordId } from "./identity.ts";
import { PLAN_KINDS, shipKey } from "./plan.ts";

export interface JoinProof {
  readonly approved: string;
  readonly target: string;
  readonly joined: string;
}

/** What the join made. `reason` and `files` say why there is none. */
export type JoinOutcome =
  | {
      readonly variant: "joined";
      /** The commit of the finished change and what it began with. */
      readonly from: string;
      readonly previousBase: string;
      /** The name of the checked copy that holds the joined commit. */
      readonly mirror: string;
      readonly summary: ChangeSummary;
      readonly proof?: JoinProof;
      /** Removes the copy when another attempt's join was stored instead. */
      discard(): Promise<void>;
    }
  | { readonly variant: "unmoved" }
  | { readonly variant: "refused"; readonly reason: string; readonly files?: readonly string[] };

export interface PushedChange {
  readonly headRevision: string;
  readonly prNumber: number;
  readonly representationDigest: Digest;
  readonly baseSha: string;
}

/** The change that ships instead of the finished one. */
export interface JoinedChange {
  readonly number: number;
  readonly proof?: JoinProof;
  readonly pushed?: PushedChange;
  readonly from: string;
  readonly previousBase: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  readonly mirror: string;
}

export interface JoinRecord {
  readonly request: BaseJoinRequest;
  readonly result: BaseJoin;
  readonly joined?: Omit<JoinedChange, "number">;
  /** Every file that both sides changed. The reason has room for a few only. */
  readonly files?: readonly string[];
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
/** One record for each number, so the storage itself refuses a second join with it. */
export const joinId = ({ itemId, number }: Pick<BaseJoinRequest, "itemId" | "number">) =>
  recordId([itemId, "join", number]);

/** Only this feature writes these, so a body that differs is damaged. */
function joinedIn(body: unknown): JoinedChange | null {
  if (!record(body) || !record(body.result) || !record(body.request)) throw new Error("Invalid join");
  if (body.result.variant !== "joined") return null;
  const { joined, request } = body;
  const { number } = request;
  if (typeof number !== "number" || !record(joined)) throw new Error("Invalid join");
  const { from, previousBase, baseRevision, headRevision, mirror } = joined;
  if (
    !validateId(from) ||
    !validateId(previousBase) ||
    !validateId(baseRevision) ||
    !validateId(headRevision) ||
    !validateId(mirror)
  )
    throw new Error("Invalid join");
  const { proof } = joined;
  const clean =
    record(proof) &&
    validateId(proof.approved) &&
    proof.target === baseRevision &&
    proof.joined === headRevision &&
    body.result.headRevision === headRevision &&
    body.result.baseRevision === baseRevision
      ? { approved: proof.approved, target: baseRevision, joined: headRevision }
      : null;
  const change = { number, from, previousBase, baseRevision, headRevision, mirror, ...(clean && { proof: clean }) };
  const { pushed } = joined;
  if (!request.pushed && pushed === undefined) return change;
  if (!record(pushed)) throw new Error("Invalid pushed change");
  const { headRevision: head, prNumber, representationDigest, baseSha } = pushed;
  if (
    typeof head !== "string" ||
    !GIT_OBJECT_ID.test(head) ||
    typeof baseSha !== "string" ||
    !GIT_OBJECT_ID.test(baseSha) ||
    typeof prNumber !== "number" ||
    !Number.isSafeInteger(prNumber) ||
    prNumber < 1 ||
    !validateDigest(representationDigest)
  )
    throw new Error("Invalid pushed change");
  return { ...change, pushed: { headRevision: head, prNumber, representationDigest, baseSha } };
}

type Item = NonNullable<Awaited<ReturnType<Reads["item"]>>>;

/** A return trims the route up to the stage it repeats. Only a new writer replaces this visit. */
export function writerOf(item: Pick<Item, "route"> | null | undefined) {
  return item?.route.findLast(({ stageId }) => stageId !== "review" && stageId !== "ship")?.traversalId;
}

/**
 * The last join of this change, also when the joined commit was reviewed since. An earlier pass of the writer shipped
 * another change of the item. Its joins count only for the number, which goes on over the whole item.
 */
async function passJoins(
  read: Pick<Reads, "shipRecords"> & { item(itemId: string): Promise<Pick<Item, "route"> | null | undefined> },
  { itemId, traversalId }: { readonly itemId: string; readonly traversalId: string },
) {
  const writer = writerOf(await read.item(itemId));
  return (await read.shipRecords("joined", itemId)).flatMap((body) => {
    const joined = joinedIn(body);
    if (!joined || !record(body) || !record(body.request)) return [];
    // A join from before the writer was stored counts for its own pass.
    const own = body.request.traversalId === traversalId || (writer && body.writerTraversalId === writer);
    return own ? [joined] : [];
  });
}

export async function lastJoin(...args: Parameters<typeof passJoins>): Promise<JoinedChange | null> {
  const joins = await passJoins(...args);
  return joins.reduce<JoinedChange | null>((last, next) => (last && last.number > next.number ? last : next), null);
}

/** Each link starts at the head proved by the preceding join on this pass. */
export async function cleanJoins(read: Reads, itemId: string, traversalId: string, head: string, base: string) {
  const joins = (await passJoins(read, { itemId, traversalId })).sort((a, b) => b.number - a.number);
  const path: JoinProof[] = [];
  if (joins[0]?.headRevision !== head || joins[0].baseRevision !== base) return path;
  for (const join of joins) {
    if (join.headRevision !== head || !join.proof) break;
    path.push(join.proof);
    head = join.proof.approved;
  }
  return path;
}

export function proofFrom(path: readonly JoinProof[], head: string) {
  const at = path.findIndex((proof) => proof.approved === head);
  return at < 0 ? undefined : path.slice(0, at + 1);
}

/** Every commit that a join of the item made, over all its passes. */
export async function joinsOf(read: Pick<Reads, "shipRecords">, itemId: string): Promise<JoinedChange[]> {
  return (await read.shipRecords("joined", itemId)).flatMap((body) => joinedIn(body) ?? []);
}

/**
 * A move before the next push keeps the last proof. Only a planned operation has never started a dispatch.
 * A move at merge needs the broker to close this head's own operation and prove its push anew.
 */
export async function beforeJoin(
  read: Parameters<typeof lastJoin>[0] & {
    changeSummary(
      item: string,
      head: string,
    ): Promise<Pick<ChangeSummary, "repository" | "headRevision" | "baseRevision"> | null | undefined>;
    effect(key: { operationKey: string }): Promise<{ operationId: string; state: string } | null | undefined>;
  },
  input: BaseJoinRequest,
): Promise<{ number: number; carried?: PushedChange } | null> {
  const last = await lastJoin(read, input);
  const number = last?.number ?? 0;
  if (number >= input.number) return null;
  if (!last?.pushed) return { number };
  const summary = await read.changeSummary(input.itemId, last.headRevision);
  if (!summary || summary.baseRevision !== last.baseRevision) return null;
  // A publication and a merge alone are operations of their own on the same head.
  const operations = [];
  for (const kind of PLAN_KINDS) {
    const operation = await read.effect({ operationKey: shipKey(input, summary, kind) });
    if (operation) operations.push(operation);
  }
  const { pushed } = input;
  if (pushed) return operations.some(({ operationId }) => operationId === pushed.operationId) ? { number } : null;
  return operations.length > 0 && operations.every(({ state }) => state === "planned" || state === "refused")
    ? { number, carried: last.pushed }
    : null;
}

/** The copies that a stored join of the item names. Every other one was left by an attempt that didn't get that far. */
export async function joinedMirrors(read: Pick<Reads, "shipRecords">, itemId: string): Promise<ReadonlySet<unknown>> {
  const bodies = await read.shipRecords("joined", itemId);
  return new Set(bodies.map((body) => record(body) && record(body.joined) && body.joined.mirror));
}

/** The record of what `outcome` says. A joined commit's summary is stored beside it. */
export function joinRecord(request: BaseJoinRequest, outcome: JoinOutcome, pushed?: PushedChange): JoinRecord {
  if (outcome.variant === "unmoved") return { request, result: { variant: "unmoved" } };
  if (outcome.variant === "refused") {
    const { reason, files } = outcome;
    return { request, result: { variant: "refused", reason }, ...(files && { files }) };
  }
  const { from, previousBase, mirror, summary } = outcome;
  const { baseRevision, headRevision } = summary;
  return {
    request,
    result: { variant: "joined", headRevision, baseRevision },
    joined: {
      from,
      previousBase,
      baseRevision,
      headRevision,
      mirror,
      ...(outcome.proof && { proof: outcome.proof }),
      ...(pushed && { pushed }),
    },
  };
}

/** Names the files as far as they fit. A reason has to be a plain identifier, and the names come from the change. */
export function clashReason(files: readonly string[]): string {
  const names = [...new Set(files.map((file) => file.replace(/[^A-Za-z0-9._~-]+/g, "_").replace(/^_+|_+$/g, "")))];
  const more = (count: number) => (count > 0 ? `:and_${count}_more` : "");
  let shown = names.length;
  const code = () =>
    `base_clash${names
      .slice(0, shown)
      .map((name) => `:${name}`)
      .join("")}${more(files.length - shown)}`;
  while (shown > 0 && code().length > 128) shown -= 1;
  return code();
}
