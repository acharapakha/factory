import type { Expansion } from "../schema.ts";

// Bodies stay private to the base tables. One call returns one item's evidence in the session's project.
const read = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 instant constant text := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
begin
 if $2 is null or $2 not between 1 and 5000 then raise exception 'invalid evidence limit'; end if;
 if (select count(*) from public.content_nodes where project_id=p and aggregate_kind='item' and aggregate_id=$1)>$2
 then return null; end if;
 return jsonb_build_object(
  'entries',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'position',f.position,'schema',f.schema_id,
     'body',l.body,'producer',r.record->'producer','provenanceRef',n.provenance_id,'labels',n.labels,
     'digest','sha256:'||encode(n.digest,'hex'),
     'observedAt',to_char(l.observed_at at time zone 'UTC',instant),
     'committedAt',to_char(l.committed_at at time zone 'UTC',instant)) order by f.position),'[]'::jsonb)
   from public.content_nodes n
   join public.ledger_entries l on (l.project_id,l.id)=(n.project_id,n.id)
   join public.fact_feed f on (f.project_id,f.ledger_id)=(n.project_id,n.id)
   join public.provenance_records r on (r.project_id,r.provenance_id)=(n.project_id,n.provenance_id)
   where n.project_id=p and n.kind='ledger' and n.aggregate_kind='item' and n.aggregate_id=$1),
  'artifacts',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'mediaKind',a.media_kind,'size',a.size_bytes,
     'provenanceRef',n.provenance_id,'labels',n.labels,'digest','sha256:'||encode(n.digest,'hex'),
     'sourceObjectId',r.record->>'sourceObjectId','observedAt',r.record->>'observedAt') order by r.record->>'observedAt',a.id),'[]'::jsonb)
   from public.content_nodes n
   join public.artifacts a on (a.project_id,a.id)=(n.project_id,n.id)
   join public.provenance_records r on (r.project_id,r.provenance_id)=(n.project_id,n.provenance_id)
   where n.project_id=p and n.kind='artifact' and n.aggregate_kind='item' and n.aggregate_id=$1));
end;`;

export const runEvidence: Expansion = {
  tables: {},
  sql: [
    `CREATE FUNCTION public.item_evidence(text, integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${read}$$`,
    "GRANT EXECUTE ON FUNCTION public.item_evidence(text, integer) TO factory_app",
  ],
  facts: [
    ["routine", "public", "item_evidence", "text, integer", "jsonb", read],
    ["grant", "function", "public", "item_evidence", "text, integer", "factory_app", "EXECUTE"],
  ],
};
