// The only statements a transaction can send. A repository adds its own here with `declare("callback", …)`, as a
// top-level constant, so this file is the whole list to review. A statement holds one command and never controls the
// transaction. One that writes the directory, a grant or the audit is declared private.
import { grantKind, lifecycle, live, projectKind } from "./directory.ts";

type Row = Readonly<Record<string, unknown>>;

/** A statement is recognised by identity. A copy of one, or an object with other text, does not run. */
export interface Statement<P extends readonly unknown[], R> {
  readonly text: string;
  readonly decode: (row: Row) => R;
  /** Never set. It carries the parameter types. */
  readonly parameters?: P;
}

const declared = new WeakMap<object, "callback" | "private">();
let sealed = false;

function declare<P extends readonly unknown[], R>(
  use: "callback" | "private",
  text: string,
  decode: (row: Row) => R,
): Statement<P, R> {
  if (sealed) throw new Error("A statement is declared when its module loads");
  const statement = Object.freeze({ text, decode });
  declared.set(statement, use);
  return statement;
}

/** For the live proof only: declares a statement of its own that callbacks may run. */
export const declareForLiveProofOnly = <P extends readonly unknown[], R>(text: string, decode: (row: Row) => R) =>
  declare<P, R>("callback", text, decode);

/** Ends declaration. The first pool calls it, so text built while serving can never become a statement. */
export const seal = () => {
  sealed = true;
};

export const isDeclared = (candidate: object) => declared.has(candidate);
export const isForCallbacks = (candidate: object) => declared.get(candidate) === "callback";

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
