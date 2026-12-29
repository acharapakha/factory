import { type SettingsSnapshot, validateActorRef, validateSettingsSnapshot } from "@acharapakha/factory-contracts";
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
export const projectRevision = declare<[string, number], StoredLayer>(
  "callback",
  `select revision,layer_values,encode(layer_hash,'hex') as hash from public.settings_layers
   where layer='project' and subject_id=$1 and revision=$2`,
  layer,
);
export const machineRevision = declare<[string, number], StoredLayer>(
  "callback",
  `select revision,layer_values,encode(layer_hash,'hex') as hash from public.machine_layers
   where machine_id=$1 and revision=$2`,
  layer,
);

interface HistoryRow {
  revision: number;
  writer: string;
  time: string;
  value: unknown;
  reason?: "owner_allowed_questions";
  snapshots?: { before: string; after: string };
}
export const projectHistory = declare<[string, string], HistoryRow>(
  "callback",
  `select l.revision,l.writer,l.effective_from,l.layer_values -> $2::text as value,
          c.operation,c.old_snapshot_id,c.new_snapshot_id
   from public.settings_layers l left join public.project_changes c
     on c.project_id=l.project_id and c.operation in ('add_protected_path','allow_questions') and c.new_revision=l.revision
   where l.layer='project' and l.subject_id=$1 order by l.revision desc`,
  ({ operation, revision, writer, effective_from: time, value, old_snapshot_id: before, new_snapshot_id: after }) => {
    if (!validateActorRef(writer) || !(time instanceof Date)) throw new Error("Invalid settings history");
    return {
      revision: counter(revision),
      writer: writer.actorId,
      time: time.toISOString(),
      value,
      ...(operation === "allow_questions" && { reason: "owner_allowed_questions" as const }),
      ...(typeof before === "string" && typeof after === "string" && { snapshots: { before, after } }),
    };
  },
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
export const lastPolicy = declare<[], { version: number; hash: string; rules: unknown }>(
  "callback",
  "select policy_version,rules,encode(policy_hash,'hex') as hash from public.policy_revisions order by policy_version desc limit 1",
  (row) => ({ rules: row.rules, version: counter(row.policy_version), hash: `sha256:${row.hash}` }),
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

/** Every skill denial that a setup added and that no project file ever named. */
export const setupDenials = declare<[], string>(
  "callback",
  `select distinct added.entry
   from public.project_deny_sources, jsonb_array_elements_text(added_entries) as added(entry)
   where added.entry like 'skill:%'
     and not exists (select from public.project_deny_sources where file_entries @> to_jsonb(added.entry))
   order by added.entry`,
  ({ entry }) => {
    if (typeof entry !== "string") throw new Error("Invalid denial");
    return entry;
  },
);

// The settings lock serializes the append, including a file edit with no layer change.
export const recordDenySource = declare<[string, number, string, string, boolean], void>(
  "callback",
  `with prior as (select sequence,file_entries from public.project_deny_sources order by sequence desc limit 1)
   insert into public.project_deny_sources
   select $1,coalesce((select sequence from prior),0)+1,$2,$3::jsonb,$4::jsonb
   where $5 or (select file_entries from prior) is distinct from $3::jsonb`,
  () => {},
);
