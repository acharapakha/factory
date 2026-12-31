/// <reference path="./pg.d.ts" />
// Internal: a callback runs only statements declared in statements/. No package entry hands out a transaction.
import { AsyncLocalStorage } from "node:async_hooks";
import { type ActorRef, validateActorRef } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { DatabaseError, type PoolClient } from "pg";
import { TransactionError } from "./errors.ts";
import {
  TRANSACTION_INITIAL,
  type TransactionEventType,
  type TransactionTag,
  transactionStep,
} from "./machines/transaction.generated.ts";
import { createPool, type Login } from "./runner.ts";
import { authorities, isDeclared, isForCallbacks, type Statement, seal } from "./statements.ts";

export { TransactionError } from "./errors.ts";

export interface Tx {
  query<P extends readonly unknown[], R>(statement: Statement<P, R>, ...values: P): Promise<readonly R[]>;
}

export interface ProjectTx extends Tx {
  duringWrite<T>(write: (tx: Tx) => Promise<T>): Promise<T>;
}

/** A short code of capitals and digits can't hold a stored value. */
function driverCode(error: unknown) {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? code : undefined;
}

// Driver messages can quote row values, so only the class of failure and its code leave this module.
function classify(error: unknown, otherwise: "unavailable" | "rejected") {
  if (error instanceof TransactionError) return error;
  const retry = error instanceof DatabaseError && ["40001", "40P01", "55P03"].includes(error.code ?? "");
  return new TransactionError(retry ? "conflict" : otherwise, driverCode(error));
}

// Connection loss, exhausted resources, a timeout, an operator's stop and a system error say nothing about the statement.
function outage(error: unknown) {
  const lost = !(error instanceof DatabaseError) || /^(08|53|57|58)/.test(error.code ?? "");
  return lost ? new TransactionError("unavailable", driverCode(error)) : error;
}

export interface Authority {
  readonly principal: string;
  readonly source: keyof typeof authorities;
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

/** Reads the live authority and holds it, so revocation and archive wait for this transaction. */
export async function authorize(run: Tx["query"], { source, principal, project }: Authority) {
  const [held] = await run(authorities[source], principal, project);
  if (!held) throw new TransactionError("not_found");
  return held;
}

export type Options = Login & {
  /** Connections in the pool. */
  readonly max: number;
  /** The admission gate of this service. A closed gate opens no transaction. */
  readonly ready: { readonly open: boolean };
};

/** `repeatable read` gives every statement of the transaction one snapshot. */
type Isolation = "read committed" | "repeatable read";

/** Whether the role could switch the project of its transaction. Readiness checks this only once. */
const canSwitchProject = "has_function_privilege('pg_catalog.set_config(text,text,boolean)','execute')";

/** Set inside a callback. Calling it fails the transaction that callback belongs to. */
const nested = new AsyncLocalStorage<() => TransactionError>();

export function connect(options: Options, role: "factory_app" | "factory_migrator" = "factory_app") {
  seal();
  const pool = createPool(options, role);
  // A dropped connection fails its own statement. Without a listener it would end the process.
  pool.on("error", () => {}).on("connect", (client) => client.on("error", () => {}));

  const admit = () => {
    if (options.ready.open !== true) throw new TransactionError("unavailable");
  };

  // DISCARD ALL drops locks, settings and everything else a session keeps. PostgreSQL refuses it inside a
  // transaction, so a client that is still in one is closed. It also drops prepared statements: use none by name.
  const giveBack = (client: PoolClient) =>
    client.query("discard all").then(
      () => client.release(false),
      () => client.release(true),
    );

  async function borrow(scope: string, isolation: Isolation) {
    const client = await pool.connect();
    try {
      admit();
      // Privileges can change after readiness passed. With set_config a statement could switch the project.
      const [, , check] = await client.query(
        `begin isolation level ${isolation}; set local lock_timeout='5s';
         select ${canSwitchProject}
           or coalesce(current_setting('app.project_id',true),'')<>'' as unsafe;
         set local app.project_id=${client.escapeLiteral(scope)}`,
      );
      if (check?.rows[0]?.unsafe !== false) throw new TransactionError("unavailable");
      return client;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  async function rollback(client: PoolClient) {
    await client.query("rollback").catch(() => {});
    await giveBack(client);
  }

  /**
   * Runs `bind`, then `fn`, in one transaction bound to `scope`: a project, or empty for machine work.
   * `bind` belongs to this package and may run private statements. `fn` may not.
   */
  async function transact<H extends { readonly readOnly: boolean }, T>(
    scope: string,
    bind: (run: Tx["query"]) => Promise<H>,
    fn: (tx: ProjectTx, held: H) => Promise<T>,
    isolation: Isolation = "read committed",
  ): Promise<T> {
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
    const client = await borrow(scope, isolation).catch((error: unknown) => {
      move("error");
      throw classify(error, "unavailable");
    });
    const run: Tx["query"] = async (statement, ...values) => {
      if (!isDeclared(statement)) throw new TransactionError("rejected");
      const { rows } = await client
        .query({ text: statement.text, queryMode: "extended" }, values)
        .catch((error: unknown) => {
          throw outage(error);
        });
      return rows.map(statement.decode);
    };
    let held: H;
    try {
      held = await bind(run);
      if (held.readOnly) await client.query("set transaction read only");
      // `bind` may have waited for a lock while the role gained the right. A session learns of that only when it
      // opens a relation, so this reads one, in a statement of its own.
      const { rows } = await client.query(`select ${canSwitchProject} as unsafe from pg_catalog.pg_proc limit 1`);
      if (rows[0]?.unsafe !== false) throw new TransactionError("unavailable");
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
    const query: Tx["query"] = (statement, ...values) => {
      unfinished++;
      const result = last
        .then(() => {
          move("query");
          if (!isForCallbacks(statement)) throw new TransactionError("rejected");
          return run(statement, ...values);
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

    // Repository bookkeeping continues on the outer handle after the business write ends.
    async function duringWrite<Value>(write: (tx: Tx) => Promise<Value>) {
      let open = true;
      const scoped: Tx = {
        query: (statement, ...values) => (open ? query(statement, ...values) : Promise.reject(poison())),
      };
      try {
        const value = await write(Object.freeze(scoped));
        if (unfinished > 0) throw poison();
        return value;
      } finally {
        open = false;
      }
    }

    const outcome = await nested.run(poison, async () => fn({ query, duringWrite }, held)).then(ok, err<unknown>);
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
      if (error instanceof DatabaseError && error.severity === "ERROR") refusal = outage(error);
    }
    move(refusal ? "rollback" : "ack_lost");
    client.release(true);
    throw refusal ? classify(refusal, "rejected") : new TransactionError("uncertain");
  }

  return { close: () => pool.end(), transact };
}
