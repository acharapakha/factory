/// <reference path="./pg.d.ts" />
// Internal: `Tx.query` accepts SQL as text, so no package entry may hand it out. Its statements can still
// use every right of factory_app, including those on the directory and the audit. A closed query set has to
// replace the text, and refuse those tables, before a feature gets a transaction.
import { AsyncLocalStorage } from "node:async_hooks";
import { type ActorRef, validateActorRef } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-kernel";
import { DatabaseError, type PoolClient } from "pg";
import { grantKind, lifecycle, live, projectKind } from "./directory.ts";
import {
  TRANSACTION_INITIAL,
  type TransactionEventType,
  type TransactionTag,
  transactionStep,
} from "./machines/transaction.generated.ts";
import { createPool, type Login } from "./runner.ts";

export interface Tx {
  query(text: string, values?: readonly unknown[]): Promise<readonly Record<string, unknown>[]>;
}

/**
 * - `not_found`: the target is missing or the caller may not open it.
 * - `unavailable`: no verified connection. Nothing ran.
 * - `conflict`: a lock timeout, deadlock or serialization failure. Retry the whole call.
 * - `rejected`: a statement or a transaction rule failed. Everything rolled back.
 * - `uncertain`: the reply to COMMIT was lost. Retry with the same identity.
 */
export class TransactionError extends Error {
  readonly code: "not_found" | "unavailable" | "conflict" | "rejected" | "uncertain";
  constructor(code: TransactionError["code"]) {
    super(`Transaction ${code}`);
    this.name = "TransactionError";
    this.code = code;
  }
}

// Driver messages can quote row values, so only the class of failure leaves this module.
function classify(error: unknown, otherwise: "unavailable" | "rejected") {
  if (error instanceof TransactionError) return error;
  const retry = error instanceof DatabaseError && ["40001", "40P01", "55P03"].includes(error.code ?? "");
  return new TransactionError(retry ? "conflict" : otherwise);
}

export interface Authority {
  readonly principal: string;
  readonly source: "binding" | "grant" | "operator";
  readonly project: string;
}

/** Whether a reference is a project ID exactly as the database prints it. Nothing is converted. */
export const isProject = (ref: unknown): ref is string =>
  typeof ref === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(ref);

/** The directory key of a caller acting for itself. A delegated chain cannot be checked here, so it has none. */
export function principalKey(actor: ActorRef) {
  if (!validateActorRef(actor) || actor.onBehalfOf !== undefined || actor.via !== undefined) return undefined;
  const { instanceId, kind, actorId } = actor;
  return digest({ instanceId, kind, actorId }).slice("sha256:".length);
}

const writable: readonly unknown[] = [lifecycle.active, lifecycle.suspended];
const authority = (held: string, kind: string, extra = "") => `
  select p.lifecycle, ${kind} as grant_kind, g.revision
  from public.principals a join ${held}=a.id join public.projects p on p.id=g.target_project_id
  where a.id=decode($1,'hex') and a.state=${live} and g.state=${live} and p.id=$2
    and (p.kind<>${projectKind.instance} or ${kind}=${grantKind.owner}) ${extra}
  order by grant_kind limit 1 for share`;
const grants = "public.project_grants g on g.principal_id";
const authorities = {
  binding: authority("public.connector_bindings g on g.connector_instance_id", "0"),
  grant: authority(grants, "g.grant_kind", `and g.grant_kind in (${grantKind.owner},${grantKind.member})`),
  operator: authority(grants, "g.grant_kind", `and g.grant_kind=${grantKind.operator}`),
};

/** Reads the live authority and holds it, so revocation and archive wait for this transaction. */
export async function authorize(query: Tx["query"], { source, principal, project }: Authority) {
  const [row] = await query(authorities[source], [principal, project]);
  const readOnly = row?.lifecycle === lifecycle.archived;
  if (!row || !(readOnly || writable.includes(row.lifecycle)) || !Number.isSafeInteger(row.revision))
    throw new TransactionError("not_found");
  return { readOnly, version: `${row.grant_kind}:${row.revision}` };
}

export type Options = Login & {
  /** Connections in the pool. */
  readonly max: number;
  /** The admission gate of this service. A closed gate opens no transaction. */
  readonly ready: { readonly open: boolean };
};

type Bind = (query: Tx["query"]) => Promise<{ readonly readOnly: boolean }>;

// One plain data statement. Transaction control, settings, locks, COPY and code blocks never leave this module.
// WITH can also lead to MERGE, which is refused with them.
const dataStatement = /^\s*(?:(?:select|insert|update|delete)\b|with\b(?![\s\S]*\bmerge\b))/i;

/** Set inside a callback. Calling it fails the transaction that callback belongs to. */
const nested = new AsyncLocalStorage<() => TransactionError>();

export function connect(options: Options) {
  const pool = createPool(options, "factory_app");
  // A dropped connection fails its own statement. Without a listener it would end the process.
  pool.on("error", () => {}).on("connect", (client) => client.on("error", () => {}));

  const admit = () => {
    if (options.ready.open !== true) throw new TransactionError("unavailable");
  };

  /** Whether a client is outside any transaction and carries no project. */
  async function isClean(client: PoolClient) {
    if (client.getTransactionStatus() !== "I") return false;
    const { rows } = await client.query("select coalesce(current_setting('app.project_id',true),'')='' as clean");
    return rows[0]?.clean === true;
  }

  const giveBack = async (client: PoolClient) => client.release(!(await isClean(client).catch(() => false)));

  async function borrow(scope: string) {
    // Every client in the pool may be dirty. One more attempt opens a new connection.
    for (let left = options.max; left >= 0; left--) {
      const client = await pool.connect();
      try {
        admit();
        if (await isClean(client)) {
          await client.query(
            `begin isolation level read committed; set local lock_timeout='5s';
             set local app.project_id=${client.escapeLiteral(scope)}`,
          );
          return client;
        }
      } catch (error) {
        client.release(true);
        throw error;
      }
      client.release(true);
    }
    throw new TransactionError("unavailable");
  }

  async function rollback(client: PoolClient) {
    await client.query("rollback").catch(() => {});
    await giveBack(client);
  }

  /** Runs `fn` in one transaction bound to `scope`, a project or empty for machine work. */
  async function transact<T>(scope: string, bind: Bind, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const outer = nested.getStore();
    if (outer) throw outer();
    let state: TransactionTag = TRANSACTION_INITIAL;
    const is = (expected: TransactionTag) => state === expected;
    const move = (event: TransactionEventType) => {
      const step = transactionStep(state, event, () => true);
      if (!step) throw new Error(`Transaction ${state} refuses ${event}`);
      state = step.to;
    };

    move("begin");
    const client = await borrow(scope).catch((error: unknown) => {
      move("error");
      throw classify(error, "unavailable");
    });
    const run: Tx["query"] = async (text, values = []) =>
      (await client.query({ text, queryMode: "extended" }, values)).rows;
    try {
      if ((await bind(run)).readOnly) await run("set transaction read only");
      admit();
    } catch (error) {
      const refusal = classify(error, "unavailable");
      move(refusal.code === "not_found" ? "denied" : "error");
      await rollback(client);
      throw refusal;
    }
    move("validated");

    let failure = new TransactionError("rejected");
    const poison = (error?: unknown) => {
      if (is("scoped")) {
        failure = classify(error, "rejected");
        move("poison");
      }
      return failure;
    };
    // Statements run one after another. One that follows a failure or outlives the callback has no
    // transition from the current state, so it is refused before it is sent.
    let unfinished = 0;
    let last: Promise<unknown> = Promise.resolve();
    const query: Tx["query"] = (text, values) => {
      unfinished++;
      const result = last
        .then(() => {
          move("query");
          if (!dataStatement.test(text)) throw new TransactionError("rejected");
          return run(text, values);
        })
        .catch((error: unknown) => {
          throw poison(error);
        })
        .finally(() => {
          unfinished--;
        });
      last = result.catch(() => {});
      return result;
    };

    const outcome = await nested.run(poison, async () => fn({ query })).then(ok, err<unknown>);
    if (unfinished > 0) poison();
    await last;
    if (is("poisoned")) {
      move(outcome.ok ? "finish" : "abort");
      await rollback(client);
      throw failure;
    }
    if (!outcome.ok) {
      move("abort");
      await rollback(client);
      throw outcome.error;
    }
    move("finish");
    let refusal: unknown;
    try {
      const { command } = await client.query("commit");
      if (command === "COMMIT" && client.getTransactionStatus() === "I") {
        move("acknowledged");
        await giveBack(client);
        return outcome.value;
      }
      if (command === "ROLLBACK") refusal = new TransactionError("rejected");
    } catch (error) {
      // An error reply means PostgreSQL rolled back. Anything else leaves the outcome unknown.
      if (error instanceof DatabaseError && error.severity === "ERROR") refusal = error;
    }
    move(refusal ? "rollback" : "ack_lost");
    client.release(true);
    throw refusal ? classify(refusal, "rejected") : new TransactionError("uncertain");
  }

  return {
    close: () => pool.end(),
    machine: <T>(fn: (tx: Tx) => Promise<T>) => transact("", async () => ({ readOnly: false }), fn),
    project: <T>(project: string, bind: Bind, fn: (tx: Tx) => Promise<T>) => transact(project, bind, fn),
  };
}
