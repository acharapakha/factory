import { type SettingsSnapshot, validateSettingsSnapshot } from "@acharapakha/factory-contracts";
import { lookupToken, type RunToken } from "./assemblies.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export interface StoredLayer {
  revision: number;
  values: unknown;
  hash: string;
}
function layer(row: Readonly<Record<string, unknown>>): StoredLayer {
  if (typeof row.hash !== "string") throw new Error("Invalid settings hash");
  return { revision: counter(row.revision), values: row.layer_values, hash: `sha256:${row.hash}` };
}
export const latestLayer = declare<[string, string], StoredLayer>(
  "callback",
  "select revision,layer_values,encode(layer_hash,'hex') as hash from public.settings_layers where layer=$1 and subject_id=$2 order by revision desc limit 1",
  layer,
);
export const tokenAndPolicy = declare<
  [Buffer, string],
  { token: RunToken | undefined; policy: StoredLayer | undefined }
>(
  "callback",
  `select result,revision,layer_values,encode(layer_hash,'hex') as hash
 from (select auth.lookup_run_token($1) as result) token
 left join public.settings_layers on layer='project' and subject_id=$2
 order by revision desc limit 1`,
  (row) => ({ token: lookupToken.decode(row), policy: row.revision === null ? undefined : layer(row) }),
);
export const latestMachine = declare<[string], StoredLayer>(
  "callback",
  "select revision,layer_values,encode(layer_hash,'hex') as hash from public.machine_layers where machine_id=$1 order by revision desc limit 1",
  layer,
);
export const insertLayer = declare<[string, string, string, number, Buffer, string, string, string], void>(
  "callback",
  "insert into public.settings_layers values ($1,$2,$3,$4,$5,$6,$7,$8)",
  () => {},
);
export const insertMachine = declare<[string, string, Buffer, number, Buffer, string, string, string], void>(
  "callback",
  "insert into public.machine_layers values ($1,$2,$3,$4,$5,$6,$7,$8)",
  () => {},
);

// Take the lock in its own command so the following read sees the last commit.
export const lockSettings = declare<[string], void>(
  "callback",
  "select pg_advisory_xact_lock(hashtextextended($1, 1))",
  () => {},
);
export const machinePointer = declare<[Buffer], { revision: number; hash: string }>(
  "callback",
  "select layer_revision,encode(layer_hash,'hex') as hash from public.machines where machine_key=$1",
  (row) => ({ revision: counter(row.layer_revision), hash: `sha256:${row.hash}` }),
);
export const lastPolicy = declare<[], { version: number; hash: string }>(
  "callback",
  "select policy_version,encode(policy_hash,'hex') as hash from public.policy_revisions order by policy_version desc limit 1",
  (row) => ({ version: counter(row.policy_version), hash: `sha256:${row.hash}` }),
);
export const insertPolicy = declare<[string, number, Buffer, string, string], void>(
  "callback",
  "insert into public.policy_revisions values ($1,$2,$3,$4,$5)",
  () => {},
);
function decodeSnapshot({ snapshot }: Readonly<Record<string, unknown>>): SettingsSnapshot {
  if (!validateSettingsSnapshot(snapshot)) throw new Error("Invalid settings snapshot");
  return snapshot;
}
export const lastSnapshot = declare<[string], SettingsSnapshot>(
  "callback",
  "select snapshot from public.settings_snapshots where machine_id=$1 order by revision desc limit 1",
  decodeSnapshot,
);
export const snapshotByRef = declare<[string], SettingsSnapshot>(
  "callback",
  "select snapshot from public.settings_snapshots where snapshot_id=$1",
  decodeSnapshot,
);
export const runSnapshot = declare<[string], SettingsSnapshot>(
  "callback",
  `select s.snapshot from public.session_assemblies a join public.settings_snapshots s using(project_id,snapshot_id)
 where a.session_id=$1`,
  decodeSnapshot,
);
export const insertSnapshot = declare<[string, string, number, string, number, Buffer, Buffer, string, string], void>(
  "callback",
  "insert into public.settings_snapshots values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
  () => {},
);
