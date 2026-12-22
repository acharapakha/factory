/// <reference path="./pg.d.ts" />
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
export const isProject = (ref: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(ref);

/** The directory key of a caller acting for itself. A delegated chain cannot be checked here, so it has none. */
export function principalKey(actor: ActorRef) {
  if (!validateActorRef(actor) || actor.onBehalfOf !== undefined || actor.via !== undefined) return undefined;
  const { instanceId, kind, actorId } = actor;
  return digest({ instanceId, kind, actorId }).slice("sha256:".length);
}

const readable = [lifecycle.active, lifecycle.suspended, lifecycle.archived];
const authority = (held: string, kind: string, extra = "") => `
  select p.lifecycle, ${kind} as grant_kind, g.revision
  from public.principals a join ${held}=a.id join public.projects p on p.id=g.target_project_id
  where a.id=decode($1,'hex') and a.state=${live} and g.state=${live} and p.id=$2
    and p.lifecycle in (${readable.join(",")})
    and (p.kind<>${projectKind.instance} or ${kind}=${grantKind.owner}) ${extra}
  order by grant_kind limit 1 for share`;
const grants = "public.project_grants g on g.principal_id";
const authorities = {
  binding: authority("public.connector_bindings g on g.connector_instance_id", "0"),
  grant: authority(grants, "g.grant_kind", `and g.grant_kind<>${grantKind.operator}`),
  operator: authority(grants, "g.grant_kind", `and g.grant_kind=${grantKind.operator}`),
};

/** Reads the live authority and holds it, so revocation and archive wait for this transaction. */
export async function authorize(query: Tx["query"], { source, principal, project }: Authority) {
  const [row] = await query(authorities[source], [principal, project]);
  if (!row) throw new TransactionError("not_found");
  return { readOnly: row.lifecycle === lifecycle.archived, version: `${row.grant_kind}:${row.revision}` };
}

export type Options = Login & {
  /** Connections in the pool. */
  readonly max: number;
  /** The admission gate of this service. A closed gate opens no transaction. */
  readonly ready: { readonly open: boolean };
};

type Bind = (query: Tx["query"]) => Promise<{ readonly readOnly: boolean }>;

const nested = new AsyncLocalStorage<true>();

export function connect(options: Options) {
  const pool = createPool(options, "factory_app");
  // A dropped connection fails its own statement. Without a listener it would end the process.
  pool.on("error", () => {}).on("connect", (client) => client.on("error", () => {}));

  // A setting made for a whole session outlives COMMIT. Such a connection is closed, never cleaned.
  async function borrow(scope: string) {
    if (!options.ready.open) throw new TransactionError("unavailable");
    for (;;) {
      const client = await pool.connect();
      try {
        await client.query("begin isolation level read committed; set local lock_timeout='5s'");
        const { rows } = await client.query(
          `with prior as materialized (select coalesce(current_setting('app.project_id',true),'') as scope)
           select scope, set_config('app.project_id',$1,true) from prior`,
          [scope],
        );
        if (rows[0]?.scope === "") return client;
      } catch (error) {
        client.release(true);
        throw error;
      }
      client.release(true);
    }
  }

  async function rollback(client: PoolClient) {
    const done = await client.query("rollback").then(
      () => client.getTransactionStatus() === "I",
      () => false,
    );
    client.release(!done);
  }

  /** Runs `fn` in one transaction bound to `scope`, a project or empty for machine work. */
  async function transact<T>(scope: string, bind: Bind, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (nested.getStore()) throw new TransactionError("rejected");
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
    const run: Tx["query"] = async (text, values = []) => {
      const { rows } = await client.query({ text, queryMode: "extended" }, values);
      if (client.getTransactionStatus() !== "T") throw new TransactionError("rejected");
      return rows;
    };
    try {
      if ((await bind(run)).readOnly) await run("set transaction read only");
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

    const outcome = await nested.run(true, async () => fn({ query })).then(ok, err<unknown>);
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
    try {
      const [row] = await run("select current_setting('app.project_id',true) as scope");
      if (row?.scope !== scope) throw new TransactionError("rejected");
    } catch (error) {
      move("rollback");
      await rollback(client);
      throw classify(error, "rejected");
    }
    try {
      await client.query("commit");
    } catch (error) {
      // An error reply means PostgreSQL rolled back. Anything else leaves the outcome unknown.
      const refused = error instanceof DatabaseError && error.severity === "ERROR";
      move(refused ? "rollback" : "ack_lost");
      client.release(true);
      throw refused ? classify(error, "rejected") : new TransactionError("uncertain");
    }
    move("acknowledged");
    client.release(false);
    return outcome.value;
  }

  return {
    close: () => pool.end(),
    machine: <T>(fn: (tx: Tx) => Promise<T>) => transact("", async () => ({ readOnly: false }), fn),
    project: <T>(project: string, bind: Bind, fn: (tx: Tx) => Promise<T>) => transact(project, bind, fn),
  };
}
