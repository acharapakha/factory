import type { Expansion, Table } from "../schema.ts";

const id = "varchar(128)";
const key = (...fields: string[]) => ["project_id", ...fields];
function tenant(columns: Record<string, string>, fields: string[], options: Partial<Table> = {}): Table {
  return { scope: "tenant", columns: { project_id: "uuid", ...columns }, key: key(...fields), ...options };
}
const aggregate = { aggregate_kind: id, aggregate_id: id };
const counters = (field: string, ...keys: string[]) => [
  { feature: "platform", select: key(...keys, field), update: [field] },
];
const nodeKey = key("kind", "id", "version");
const content = { kind: id, id, version: "integer" };
const tables: Record<string, Table> = {
  command_receipts: tenant(
    { principal_scope_id: id, command_id: id, command_key: "uuid", input_digest: "digest", receipt: "jsonb" },
    ["principal_scope_id", "command_id"],
    {
      unique: [{ columns: key("command_key") }],
      rights: [
        { feature: "platform", select: ["principal_scope_id", "command_id", "command_key", "receipt", "input_digest"] },
      ],
    },
  ),
  inbox: tenant({ consumer: id, event_id: id }, ["consumer", "event_id"]),
  outbox: tenant(
    {
      id: "uuid",
      kind: "smallint",
      dedupe_key: id,
      event_id: id,
      topic: id,
      target_ref: id,
      contract: "varchar(256)",
      payload: "jsonb",
      preconditions: "jsonb",
      receipt_key: "uuid",
      state: "smallint",
      created_at: "instant",
      next_try: "instant",
      claim_id: "uuid",
      claim_until: "instant",
      attempt_count: "integer",
      published_at: "instant",
      delivered_at: "instant",
      delivery_outcome: id,
      failure_code: id,
      trace_id: id,
      span_id: id,
    },
    ["id"],
    {
      nullable: [
        "event_id",
        "topic",
        "target_ref",
        "contract",
        "payload",
        "preconditions",
        "receipt_key",
        "claim_id",
        "claim_until",
        "published_at",
        "delivered_at",
        "delivery_outcome",
        "failure_code",
        "trace_id",
        "span_id",
      ],
      unique: [{ columns: key("kind", "target_ref", "topic", "dedupe_key"), nullsNotDistinct: true }],
      indexes: [{ columns: key("next_try", "id"), where: { column: "state", equals: 1 } }],
      foreignKeys: [{ table: "command_receipts", columns: key("receipt_key"), target: key("command_key") }],
      checks: [
        "(((kind = 1) AND (target_ref IS NOT NULL) AND (contract IS NOT NULL) AND (payload IS NOT NULL) AND (topic IS NULL) AND (event_id IS NULL)) OR ((kind = 2) AND (topic IS NOT NULL) AND (event_id IS NOT NULL) AND (target_ref IS NULL) AND (contract IS NULL) AND (payload IS NULL) AND (preconditions IS NULL) AND (receipt_key IS NULL)))",
        "((receipt_key IS NULL) OR (preconditions IS NOT NULL))",
      ],
    },
  ),
  activity_results: tenant(
    {
      workflow_id: "varchar(512)",
      effect_seq: "bigint",
      operation: id,
      input_digest: "digest",
      result: "jsonb",
      entry_ids: "jsonb",
    },
    ["workflow_id", "effect_seq"],
    {
      nullable: ["result", "entry_ids"],
      rights: [
        {
          feature: "platform",
          select: ["workflow_id", "effect_seq", "operation", "input_digest", "result"],
          update: ["result", "entry_ids"],
        },
      ],
    },
  ),
  aggregate_revisions: tenant({ ...aggregate, revision: "bigint" }, Object.keys(aggregate), {
    rights: counters("revision", ...Object.keys(aggregate)),
  }),
  feed_heads: tenant({ position: "bigint" }, [], { rights: counters("position") }),
  label_heads: tenant({ last_id: "bigint" }, []),
  context_label_events: tenant(
    { id: "bigint", ...aggregate, labels: "jsonb", source_ref: id, observed_at: "instant", transaction_id: id },
    ["id"],
    { indexes: [{ columns: key(...Object.keys(aggregate), "id") }, { columns: key("transaction_id") }] },
  ),
  provenance_records: tenant({ provenance_id: id, record: "jsonb" }, ["provenance_id"]),
  content_nodes: tenant(
    {
      ...content,
      digest: "digest",
      labels: "jsonb",
      provenance_id: id,
      label_cursor: "bigint",
      ...aggregate,
      contexts: "jsonb",
    },
    ["kind", "id", "version"],
    {
      references: { provenance_records: key("provenance_id") },
    },
  ),
  entry_inputs: tenant(
    {
      output_kind: id,
      output_id: id,
      output_version: "integer",
      input_kind: id,
      input_id: id,
      input_version: "integer",
      input_labels: "jsonb",
      source_ref: id,
    },
    ["output_kind", "output_id", "output_version", "input_kind", "input_id", "input_version"],
    {
      foreignKeys: ["output", "input"].map((prefix) => ({
        table: "content_nodes",
        columns: key(`${prefix}_kind`, `${prefix}_id`, `${prefix}_version`),
        target: nodeKey,
      })),
      indexes: [{ columns: key("input_kind", "input_id", "input_version") }],
    },
  ),
  artifacts: tenant(
    { ...content, size_bytes: "bigint", media_kind: id, storage_ref: "varchar(512)", retained_until: "instant" },
    ["id"],
    { references: { content_nodes: nodeKey }, nullable: ["retained_until"] },
  ),
  ledger_entries: tenant(
    {
      ...content,
      evidence_id: "uuid",
      entry_kind: id,
      body: "jsonb",
      header: "jsonb",
      observed_at: "instant",
      committed_at: "instant",
    },
    ["id"],
    {
      references: { content_nodes: nodeKey },
      nullable: ["evidence_id"],
      unique: [{ columns: key("evidence_id") }],
    },
  ),
  fact_feed: tenant(
    {
      position: "bigint",
      event_id: id,
      ledger_id: id,
      ...aggregate,
      revision: "bigint",
      event_type: "varchar(160)",
      schema_id: "varchar(256)",
      schema_version: id,
      header: "jsonb",
      committed_at: "instant",
    },
    ["position"],
    {
      references: { ledger_entries: key("ledger_id") },
      unique: [
        { columns: key("event_id") },
        { columns: key("ledger_id") },
        { columns: key("aggregate_kind", "aggregate_id", "revision") },
      ],
      rights: [{ feature: "platform", select: ["position"] }],
    },
  ),
};
for (const name of [
  "command_receipts",
  "inbox",
  "outbox",
  "activity_results",
  "aggregate_revisions",
  "feed_heads",
  "fact_feed",
]) {
  const table = tables[name];
  if (table)
    tables[name] = {
      ...table,
      rights: [
        ...(table.rights ?? []),
        {
          feature: "platform",
          insert: Object.keys(table.columns),
          ...(name === "outbox"
            ? {
                select: Object.keys(table.columns),
                update: [
                  "state",
                  "next_try",
                  "claim_id",
                  "claim_until",
                  "attempt_count",
                  "published_at",
                  "delivered_at",
                  "delivery_outcome",
                  "failure_code",
                ],
              }
            : {}),
        },
      ],
    };
}

const project = "current_setting('app.project_id')::uuid";
const lockLabels = `
declare cursor_id bigint;
begin
 insert into public.label_heads values (${project},0)
 on conflict (project_id) do update set last_id=label_heads.last_id returning last_id into cursor_id;
 return cursor_id;
end;`;
const raiseLabels = `
declare cursor_id bigint;
begin
 perform public.lock_labels();
 update public.label_heads set last_id=last_id+1 where project_id=${project} returning last_id into cursor_id;
 insert into public.context_label_events values (${project},cursor_id,$1->>'kind',$1->>'id',$1->'labels',$1->>'source',clock_timestamp(),pg_current_xact_id()::text);
 return cursor_id;
end;`;

// One immutable content version. Resolve inputs from stored nodes, never from caller-supplied labels.
const appendContent = `
declare
 p uuid := ${project};
 doc jsonb := $1;
 k text := doc->>'kind';
 local_id text := doc->>'id';
 prov jsonb := doc->'provenance';
 hash bytea := decode(doc->>'digest','hex');
 prior public.content_nodes%rowtype;
 item jsonb;
begin
 if (doc->>'labelCursor')::bigint is distinct from public.lock_labels() then return 'stale'; end if;
 if jsonb_typeof(doc->'contexts') is distinct from 'array' or jsonb_array_length(doc->'contexts')=0
   or exists (select from jsonb_array_elements(doc->'contexts') c
     where jsonb_typeof(c->'kind') is distinct from 'string' or jsonb_typeof(c->'id') is distinct from 'string'
       or c->>'kind'='' or c->>'id'='')
 then raise exception 'invalid contexts'; end if;
 if exists (select from public.context_label_events e where project_id=p and transaction_id=pg_current_xact_id()::text
   and not (doc->'contexts' @> jsonb_build_array(jsonb_build_object('kind',e.aggregate_kind,'id',e.aggregate_id))))
 then raise exception 'missing raised context'; end if;
 select * into prior from public.content_nodes where project_id=p and kind=k and id=local_id and version=1;
 if found then
   if prior.digest is distinct from hash then return 'conflict'; end if;
   if k in ('artifact','citation') and (
     (prior.labels->'uSources' @> (doc->'labels'->'uSources') and prior.labels->'sSources' @> (doc->'labels'->'sSources')) is not true
     or prior.contexts is distinct from doc->'contexts'
     or (select count(*) from public.entry_inputs where project_id=p and output_kind=k and output_id=local_id)
        is distinct from jsonb_array_length(doc->'inputs')
     or exists (select from public.entry_inputs e where e.project_id=p and e.output_kind=k and e.output_id=local_id
       and not (doc->'inputs' @> jsonb_build_array(jsonb_build_object('kind',e.input_kind,'id',e.input_id))))
     or prior.aggregate_kind is distinct from doc->'aggregate'->>'kind'
     or prior.aggregate_id is distinct from doc->'aggregate'->>'id'
     or not exists (select from public.provenance_records where project_id=p and provenance_id=prior.provenance_id and record=prov)
   ) then return 'conflict'; end if;
   if k='artifact' and not exists (
     select from public.artifacts where project_id=p and id=local_id and size_bytes=(doc->>'size')::bigint
       and media_kind=doc->>'mediaKind' and storage_ref=doc->>'storageRef'
       and retained_until is not distinct from (doc->>'retainedUntil')::timestamptz
   ) then return 'conflict'; end if;
   return 'replay';
 end if;
 insert into public.provenance_records values(p,prov->>'provenanceId',prov) on conflict do nothing;
 if not exists (select from public.provenance_records where project_id=p and provenance_id=prov->>'provenanceId' and record=prov)
 then return 'conflict'; end if;
 insert into public.content_nodes values(p,k,local_id,1,hash,doc->'labels',prov->>'provenanceId',
   (doc->>'labelCursor')::bigint,doc->'aggregate'->>'kind',doc->'aggregate'->>'id',doc->'contexts');
 for item in select value from jsonb_array_elements(doc->'inputs') loop
   insert into public.entry_inputs
    select p,k,local_id,1,kind,id,version,labels,provenance_id from public.content_nodes
    where project_id=p and kind=item->>'kind' and id=item->>'id' and version=1
     and (kind,id)<>(k,local_id)
     and (not (item ? 'digest') or item->>'digest'='sha256:'||encode(digest,'hex'));
   if not found then raise exception 'missing input'; end if;
 end loop;
 if k='artifact' then
   insert into public.artifacts values(p,k,local_id,1,(doc->>'size')::bigint,doc->>'mediaKind',doc->>'storageRef',(doc->>'retainedUntil')::timestamptz);
 elsif k='ledger' then
   insert into public.ledger_entries values(p,k,local_id,1,(doc->>'evidenceId')::uuid,doc->'body'->>'variant',
     doc->'body',doc->'header',(prov->>'observedAt')::timestamptz,clock_timestamp());
 -- The citation repository owns the verbatim record. Its content node participates in the same graph.
 elsif k<>'citation' then raise exception 'unsupported content'; end if;
 return 'inserted';
end;`;

// The graph is complete only at commit. A failed check also rolls back the projection and both counters.
const monotonic = `
declare
 prov jsonb;
 required jsonb;
begin
 select record into strict prov from public.provenance_records where project_id=new.project_id and provenance_id=new.provenance_id;
 if jsonb_typeof(new.labels->'uSources') is distinct from 'array'
   or jsonb_typeof(new.labels->'sSources') is distinct from 'array'
   or (new.labels->>'untrusted')::boolean is distinct from (jsonb_array_length(new.labels->'uSources')>0)
   or (new.labels->>'sensitive')::boolean is distinct from (jsonb_array_length(new.labels->'sSources')>0)
   or new.label_cursor is distinct from (select last_id from public.label_heads where project_id=new.project_id)
   or (prov->>'sourceKind'='unknown' and not (new.labels->>'untrusted')::boolean)

 then raise exception 'invalid label snapshot'; end if;
 if exists (
   select from jsonb_array_elements_text(prov->'parentRefs') parent(id)
   where not exists (select from public.entry_inputs e where e.project_id=new.project_id and e.output_kind=new.kind
     and e.output_id=new.id and e.output_version=new.version and e.source_ref=parent.id)
 ) then raise exception 'missing parent'; end if;
 if new.kind='ledger' and exists (
   select from public.ledger_entries l
   cross join lateral (
     select ref from jsonb_array_elements(l.body->'evidence') item
     cross join lateral (values(item->'ref'),(item->'report'),(item->'output'),
       (case when item->>'variant'='citation' then jsonb_build_object('kind','citation','id',item->>'citationId') end)) refs(ref)
     union all select jsonb_build_object('kind','citation','id',l.body->>'citationId') where l.body->>'variant'='interpretation'
     union all select jsonb_build_object('kind','ledger','id',l.body->'follows'->>'entryId') where l.body ? 'follows'
   ) inputs
   where l.project_id=new.project_id and l.id=new.id and ref is not null
     and not exists (select from public.entry_inputs e where e.project_id=new.project_id and e.output_kind=new.kind
       and e.output_id=new.id and e.output_version=new.version and e.input_id=ref->>'id' and e.input_kind=ref->>'kind')
 ) then raise exception 'missing evidence input'; end if;
 for required in
   select prov->'labels'
   union all select labels from public.context_label_events e
    join jsonb_array_elements(new.contexts || jsonb_build_object('kind',new.aggregate_kind,'id',new.aggregate_id)) c
      on e.aggregate_kind=c->>'kind' and e.aggregate_id=c->>'id'
    where project_id=new.project_id and id<=new.label_cursor
   union all select input_labels from public.entry_inputs where project_id=new.project_id and output_kind=new.kind
    and output_id=new.id and output_version=new.version
 loop
   if ((new.labels->'uSources') @> (required->'uSources') and (new.labels->'sSources') @> (required->'sSources')) is not true
   then raise exception 'label regression'; end if;
 end loop;
 return null;
end;`;

// Keep the base tables private and bound the page even for a direct service call.
const readLedger = `
begin
 if $1 is null or $1<0 or $2 is null or $2 not between 1 and 100 then raise exception 'invalid ledger page'; end if;
 return (select coalesce(jsonb_agg(row_to_json(page) order by page.position),'[]'::jsonb) from (
   select f.position, f.event_id as "eventId", jsonb_build_object('kind',f.aggregate_kind,'id',f.aggregate_id,'revision',f.revision) as aggregate,
     f.schema_id as schema, l.body
   from public.fact_feed f join public.ledger_entries l on (l.project_id,l.id)=(f.project_id,f.ledger_id)
   where f.project_id=${project} and f.position>$1 order by f.position limit $2
 ) page);
end;`;

const sql: string[] = [];
const facts: string[][] = [];
for (const [name, args, result, body] of [
  ["read_ledger", "bigint, integer", "jsonb", readLedger],
  ["lock_labels", "", "bigint", lockLabels],
  ["raise_labels", "jsonb", "bigint", raiseLabels],
  ["append_content", "jsonb", "text", appendContent],
  ["labels_monotonic", "", "trigger", monotonic],
] as const) {
  sql.push(
    `CREATE FUNCTION public.${name}(${args}) RETURNS ${result} LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
  );
  facts.push(["routine", "public", name, args, result, body]);
  if (result !== "trigger") {
    sql.push(`GRANT EXECUTE ON FUNCTION public.${name}(${args}) TO factory_app`);
    facts.push(["grant", "function", "public", name, args, "factory_app", "EXECUTE"]);
  }
}
sql.push(
  "CREATE CONSTRAINT TRIGGER labels_monotonic AFTER INSERT ON public.content_nodes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.labels_monotonic()",
);
facts.push(["trigger", "content_nodes", "labels_monotonic", "labels_monotonic"]);
// Only identities and kinds are visible. Bodies and storage locations stay private.
for (const [view, table, columns] of [
  ["visible_ledger", "ledger_entries", "project_id, id, entry_kind"],
  ["visible_artifacts", "artifacts", "project_id, id, media_kind"],
  ["visible_provenance", "provenance_records", "project_id, provenance_id"],
] as const) {
  const select = `SELECT ${columns} FROM public.${table}`;
  sql.push(
    `CREATE VIEW public.${view} WITH (security_barrier=true) AS ${select}`,
    `GRANT SELECT ON public.${view} TO factory_app`,
  );
  facts.push(["view", view, `${select};`], ["grant", "view", "public", view, "", "factory_app", "SELECT"]);
}
export const platform: Expansion = { tables, sql, facts };
