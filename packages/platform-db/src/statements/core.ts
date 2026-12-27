import { canonicalJson, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { grantKind, lifecycle, live, projectKind } from "../directory.ts";
import { declare } from "./declare.ts";

export { declareForLiveProofOnly, isDeclared, isForCallbacks, type Statement, seal } from "./declare.ts";

const writable: readonly unknown[] = [lifecycle.active, lifecycle.suspended];
const authority = (held: string, kind: string, kinds: readonly unknown[], opening = writable) =>
  declare<
    [principal: string, project: string],
    { readonly readOnly: boolean; readonly version: string; readonly owner: boolean } | undefined
  >(
    "private",
    `select p.lifecycle, ${kind} as grant_kind, g.revision
     from public.principals a join ${held}=a.id join public.projects p on p.id=g.target_project_id
     where a.id=decode($1,'hex') and a.state=${live} and g.state=${live} and p.id=$2
       and (p.kind<>${projectKind.instance} or ${kind}=${grantKind.owner}) and ${kind} in (${kinds.join()})
     order by grant_kind limit 1 for share`,
    (row) => {
      const readOnly = opening === writable && row.lifecycle === lifecycle.archived;
      const opens = readOnly || opening.includes(row.lifecycle);
      if (!opens || !kinds.includes(row.grant_kind) || !Number.isSafeInteger(row.revision)) return undefined;
      return { readOnly, version: `${row.grant_kind}:${row.revision}`, owner: row.grant_kind === grantKind.owner };
    },
  );
const grants = "public.project_grants g on g.principal_id";

/** Each reads the live authority of a principal on a project and locks it. A row that does not open is undefined. */
export const authorities = Object.freeze({
  binding: authority("public.connector_bindings g on g.connector_instance_id", "0", [0]),
  grant: authority(grants, "g.grant_kind", [grantKind.owner, grantKind.member]),
  operator: authority(grants, "g.grant_kind", [grantKind.operator]),
  // The setup command alone asks for this one. No service serves a project before it is active.
  setup: authority(grants, "g.grant_kind", [grantKind.owner], [lifecycle.provisioning, lifecycle.active]),
});

/** The projects that `grant` opens for a principal, or only those it owns, without the reserved one. */
export const openProjects = declare<[principal: string, owned: boolean], string>(
  "private",
  `select distinct p.id from public.principals a join ${grants}=a.id join public.projects p on p.id=g.target_project_id
   where a.id=decode($1,'hex') and a.state=${live} and g.state=${live} and p.kind<>${projectKind.instance}
     and (g.grant_kind=${grantKind.owner} or (g.grant_kind=${grantKind.member} and not $2::boolean))
     and p.lifecycle in (${[...writable, lifecycle.archived].join()}) order by p.id`,
  ({ id }) => {
    if (typeof id !== "string") throw new Error("Invalid project");
    return id;
  },
);

export const recordAudit = declare<
  [correlation: string, principal: string, reason: number, outcome: number, projects: readonly string[]],
  void
>(
  "private",
  `insert into public.admin_audit
     (id,correlation_id,principal_id,action,reason,target_project_id,outcome,observed_at)
   select gen_random_uuid(),$1,decode($2,'hex'),1,$3,target,$4,clock_timestamp()
   from unnest($5::uuid[]) as target`,
  () => {},
);

export function counter(value: unknown) {
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error("Invalid counter");
  return Number(value);
}
export const claimActivity = declare<[string, string, number, string, string], boolean>(
  "callback",
  `insert into public.activity_results(project_id,workflow_id,effect_seq,operation,input_digest) values ($1,$2,$3,$4,decode($5,'hex'))
 on conflict do nothing returning true`,
  () => true,
);
export const priorActivity = declare<[string, number], { operation: string; digest: string; result: JsonValue }>(
  "callback",
  `select operation,encode(input_digest,'hex') as input_digest,result from public.activity_results
 where workflow_id=$1 and effect_seq=$2 and result is not null`,
  (row) => {
    if (typeof row.operation !== "string" || typeof row.input_digest !== "string") throw new Error("Invalid activity");
    return {
      operation: row.operation,
      digest: row.input_digest,
      result: JSON.parse(canonicalJson(row.result as JsonValue)),
    };
  },
);
export const saveActivity = declare<[string, number, string, string], boolean>(
  "callback",
  "update public.activity_results set result=$3,entry_ids=$4 where workflow_id=$1 and effect_seq=$2 and result is null returning true",
  () => true,
);
export const revisions = declare<[string, string, string, number], number>(
  "callback",
  `insert into public.aggregate_revisions(project_id,aggregate_kind,aggregate_id,revision) values ($1,$2,$3,$4)
 on conflict (project_id,aggregate_kind,aggregate_id) do update set revision=aggregate_revisions.revision+excluded.revision returning revision`,
  (row) => counter(row.revision),
);
export const advance = declare<[string, number], number>(
  "callback",
  `insert into public.feed_heads(project_id,position) values ($1,$2)
 on conflict (project_id) do update set position=feed_heads.position+excluded.position returning position`,
  (row) => counter(row.position),
);
/** The position of the project's last fact. */
export const head = declare<[], number>("callback", "select position from public.feed_heads", (row) =>
  counter(row.position),
);
export const publish = declare<[string, number, string, string, string, number, string, string, string], void>(
  "callback",
  `insert into public.fact_feed(project_id,position,event_id,ledger_id,aggregate_kind,aggregate_id,revision,event_type,schema_id,schema_version,header,committed_at)
 values ($1,$2,$3,$3,$4,$5,$6,$7,$8,'1.0.0',$9,clock_timestamp())`,
  () => {},
);
export const positions = declare<[], number>(
  "callback",
  "select position from public.fact_feed order by position",
  (row) => counter(row.position),
);
