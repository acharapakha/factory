import { grantKind, lifecycle, live, projectKind } from "../directory.ts";
import { declare } from "./declare.ts";

export { declareForLiveProofOnly, isDeclared, isForCallbacks, type Statement, seal } from "./declare.ts";

const writable: readonly unknown[] = [lifecycle.active, lifecycle.suspended];
const authority = (held: string, kind: string, kinds: readonly unknown[]) =>
  declare<[principal: string, project: string], { readonly readOnly: boolean; readonly version: string } | undefined>(
    "private",
    `select p.lifecycle, ${kind} as grant_kind, g.revision
     from public.principals a join ${held}=a.id join public.projects p on p.id=g.target_project_id
     where a.id=decode($1,'hex') and a.state=${live} and g.state=${live} and p.id=$2
       and (p.kind<>${projectKind.instance} or ${kind}=${grantKind.owner}) and ${kind} in (${kinds.join()})
     order by grant_kind limit 1 for share`,
    (row) => {
      const readOnly = row.lifecycle === lifecycle.archived;
      const opens = readOnly || writable.includes(row.lifecycle);
      if (!opens || !kinds.includes(row.grant_kind) || !Number.isSafeInteger(row.revision)) return undefined;
      return { readOnly, version: `${row.grant_kind}:${row.revision}` };
    },
  );
const grants = "public.project_grants g on g.principal_id";

/** Each reads the live authority of a principal on a project and locks it. A row that does not open is undefined. */
export const authorities = Object.freeze({
  binding: authority("public.connector_bindings g on g.connector_instance_id", "0", [0]),
  grant: authority(grants, "g.grant_kind", [grantKind.owner, grantKind.member]),
  operator: authority(grants, "g.grant_kind", [grantKind.operator]),
});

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
