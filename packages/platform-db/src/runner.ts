/// <reference path="./pg.d.ts" />
import { isDeepStrictEqual } from "node:util";
import { Client, Pool } from "pg";
import { checkCatalog, checkRoles } from "./catalog.ts";
import { setupLock } from "./directory.ts";
import { type Service, type Steps, services } from "./schema.ts";
import { needsBuild } from "./statements/releases.ts";

interface Connection {
  readonly host: string;
  readonly port: number;
  readonly database: string;
}
interface Secret {
  revealText(): string;
}
export type Login = Connection & { readonly password: Secret };
type Role = Service | "factory_migrator";
type Credentials = Connection & { password(role: Role): Secret | Promise<Secret> };

function settings({ host, port, database }: Connection, user: Role, secret: Secret) {
  const password = secret.revealText();
  if (
    typeof host !== "string" ||
    !host ||
    /[\s\0]/.test(host) ||
    typeof database !== "string" ||
    !database ||
    database.includes("\0") ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof password !== "string" ||
    !password ||
    password.includes("\0")
  ) {
    throw new Error("Invalid connection");
  }
  return {
    host,
    port,
    database,
    user,
    password,
    connectionTimeoutMillis: 5000,
    options: "-csearch_path=pg_catalog,pg_temp -crow_security=on -cstatement_timeout=30000 -clock_timeout=10000",
  };
}

const createClient = (...login: Parameters<typeof settings>) => new Client(settings(...login));

export function createPool(login: Login & { readonly max: number }, role: Role) {
  return new Pool({ ...settings(login, role, login.password), max: login.max });
}

/** One setup at a time. The lock ends with its connection, so a crashed setup never leaves it behind. */
export async function claimSetup(login: Login) {
  const client = createClient(login, "factory_migrator", login.password);
  client.on("error", () => {});
  try {
    await client.connect();
    const { rows } = await client.query(`select pg_try_advisory_lock(${setupLock}) as held`);
    if (rows[0]?.held === true)
      return {
        /** Rejects when the connection is gone, because the lock went with it. */
        check: async () => void (await client.query("select 1")),
        release: () => client.end(),
      };
  } catch {
    await client.end().catch(() => {});
    throw new Error("Setup lock unavailable");
  }
  await client.end();
  return undefined;
}

const history =
  "select sequence, encode(checksum,'hex') as checksum, phase, reader_min, reader_max, status from public.schema_migrations order by sequence";
type Row = Record<string, unknown>;

// Only a recorded copy on the last applied step may resume. An unknown phase or
// quarantined record must never look like an unapplied expansion.
export function inspect(steps: Steps, rows: readonly Row[]) {
  for (const [index, row] of rows.entries()) {
    const step = steps[index];
    // All steps of this version are there as it knows them, and a newer one has added more.
    if (!step) return "RECOVERY_PLAN_REQUIRED";
    const copying = row.phase === 0 && step.batches.length > 0 && index === rows.length - 1;
    if (
      !isDeepStrictEqual(row, {
        sequence: index + 1,
        checksum: step.checksum,
        phase: copying ? 0 : 1,
        reader_min: 1,
        reader_max: 1,
        status: 1,
      })
    )
      return "stopped";
    if (copying) return "copy";
  }
  return rows.length === steps.length ? "ready" : "expand";
}

type Inspection = "candidate" | ((client: Client) => Promise<void>);

async function checkInstalled(client: Client, steps: Steps, role: Role, database: string, read?: Inspection) {
  // Take the lock before the transaction so the snapshot includes any migration we waited for.
  await client.query("select pg_advisory_lock_shared(761478833)");
  await client.query("begin isolation level repeatable read read only");
  await checkRoles(client, role, database);
  // Services and exact verification require the whole catalog before reading history.
  if (!read) await checkCatalog(client, steps);
  const { rows } = await client.query(history);
  const action = inspect(steps, rows);
  if (read && action === "RECOVERY_PLAN_REQUIRED") return action;
  if (action === "expand" && typeof read === "function") return action;
  if (action !== "ready" && !(read === "candidate" && action === "expand")) throw new Error("Incompatible history");
  // A candidate can have steps that the installed build has never run.
  if (read) await checkCatalog(client, steps.slice(0, rows.length));
  if (typeof read === "function") await read(client);
  await client.query("commit");
  await client.query("select pg_advisory_unlock_shared(761478833)");
  return action;
}

export function gate(steps: Steps, role: Service) {
  let generation = 0;
  let active: Client | undefined;
  let open = false;
  async function close() {
    generation++;
    open = false;
    const previous = active;
    active = undefined;
    await previous?.end();
  }
  return {
    get open() {
      return open;
    },
    close,
    async selfCheck(login: Login) {
      const previous = close();
      const attempt = generation;
      let client: Client | undefined;
      try {
        await previous;
        if (generation !== attempt || !services.includes(role)) return false;
        client = createClient(login, role, login.password);
        active = client;
        const lost = () => {
          if (active === client) {
            open = false;
            active = undefined;
          }
        };
        client.on("error", lost).on("end", lost);
        await client.connect();
        await checkInstalled(client, steps, role, login.database);
        if (active !== client) return false;
        open = true;
        return true;
      } catch {
        if (client && active === client) await close().catch(() => {});
        return false;
      }
    },
  };
}

async function copy(client: Client, sequence: number, step: Steps[number]) {
  for (const [index, batch] of step.batches.entries()) {
    await client.query("begin");
    await client.query(`set local app.project_id=${client.escapeLiteral(batch.project)}`);
    const key = [batch.project, sequence, index];
    const { rows } = await client.query(
      "select revision,expected,copied,mismatches from public.migration_progress where project_id=$1 and sequence=$2 and batch_id=$3",
      key,
    );
    const result = rows.length ? rows : (await client.query({ text: batch.sql, queryMode: "extended" })).rows;
    const row = result[0];
    if (
      result.length !== 1 ||
      !row ||
      row.revision !== batch.revision ||
      row.mismatches !== 0 ||
      typeof row.expected !== "number" ||
      !Number.isSafeInteger(row.expected) ||
      row.expected < 0 ||
      row.copied !== row.expected
    )
      throw new Error("Copy check failed");
    if (!rows.length)
      await client.query(
        "insert into public.migration_progress(project_id,sequence,batch_id,revision,copied,expected,mismatches) values($1,$2,$3,$4,$5,$5,0)",
        [...key, row.revision, row.copied],
      );
    await client.query("commit");
  }
  await client.query("begin");
  const result = await client.query("update public.schema_migrations set phase=1 where sequence=$1 and phase=0", [
    sequence,
  ]);
  if (result.rowCount !== 1) throw new Error("Copy checkpoint missing");
  await client.query("commit");
}

/**
 * The build that open tickets need, or undefined. It is asked before the schema changes: that build refuses a newer
 * schema, so its tickets could never end.
 */
async function neededBuild(client: Client): Promise<string | undefined> {
  const known = await client.query(
    `select to_regclass('public.stage_turns') is not null as turns, to_regclass('public.human_steps') is not null as humans
     from pg_class where oid=to_regclass('public.project_setups')`,
  );
  if (!known.rows.length) return undefined;
  const { rows } = await client.query("select id::text from public.projects order by id");
  for (const { id } of rows) {
    await client.query(`set local app.project_id=${client.escapeLiteral(String(id))}`);
    const needed = await client.query(
      `select c->>'version' as build from public.active_release a
        join public.runtime_releases r on r.release_id=a.release_id, jsonb_array_elements(r.manifest->'components') c
        where c->>'kind'='workflow_build' and (${needsBuild(known.rows[0]?.turns === true, known.rows[0]?.humans === true)})`,
    );
    if (needed.rows[0]) return String(needed.rows[0].build);
  }
  return undefined;
}

/** Why the first connection failed. Only the code is read: the driver's message can quote a login. */
function notConnected(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN") return "unreachable";
  if (code === "28P01" || code === "28000") return "refused login";
  return "stopped";
}

export async function verify(steps: Steps, config: Credentials, read?: Inspection) {
  const role = "factory_migrator";
  try {
    const client = createClient(config, role, await config.password(role));
    client.on("error", () => {});
    try {
      try {
        await client.connect();
      } catch (error) {
        return notConnected(error);
      }
      return await checkInstalled(client, steps, role, config.database, read);
    } finally {
      await client.end();
    }
  } catch {
    return "stopped";
  }
}

async function apply(client: Client, database: string, steps: Steps) {
  try {
    await client.connect();
  } catch (error) {
    return notConnected(error);
  }
  // A session lock spans committed checkpoints. Disconnect rolls back an unfinished
  // transaction and releases the lock, including on an error path.
  await client.query("select pg_advisory_lock(761478833)");
  for (;;) {
    await client.query("begin");
    await checkRoles(client, "factory_migrator", database);
    const state = await client.query("select relkind from pg_class where oid=to_regclass('public.schema_migrations')");
    if (state.rows.length && state.rows[0]?.relkind !== "r") return "stopped";
    const rows = state.rows.length ? (await client.query(history)).rows : [];
    const action = inspect(steps, rows);
    if (action === "RECOVERY_PLAN_REQUIRED" || action === "stopped") return action;
    await checkCatalog(client, steps.slice(0, rows.length));
    if (action === "ready") {
      await client.query("commit");
      return action;
    }
    const index = action === "copy" ? rows.length - 1 : rows.length;
    const step = steps[index];
    if (!step) return "stopped";
    if (action === "expand") {
      const openTicketsNeed = await neededBuild(client);
      if (openTicketsNeed !== undefined) return { openTicketsNeed };
      for (const sql of step.sql) await client.query({ text: sql, queryMode: "extended" });
      await client.query(
        "insert into public.schema_migrations(sequence,checksum,phase,reader_min,reader_max,status) values($1,decode($2,'hex'),$3,1,1,1)",
        [index + 1, step.checksum, step.batches.length ? 0 : 1],
      );
      await checkCatalog(client, steps.slice(0, index + 1));
    }
    await client.query("commit");
    if (step.batches.length) await copy(client, index + 1, step);
  }
}

export async function run(steps: Steps, config: Credentials) {
  try {
    const client = createClient(config, "factory_migrator", await config.password("factory_migrator"));
    client.on("error", () => {});
    try {
      const outcome = await apply(client, config.database, steps);
      if (outcome !== "ready") return outcome;
    } finally {
      await client.end();
    }
    for (const role of services) {
      const check = gate(steps, role);
      try {
        if (!(await check.selfCheck({ ...config, password: await config.password(role) }))) return "stopped";
      } finally {
        await check.close();
      }
    }
    return "ready";
  } catch {
    return "stopped";
  }
}
