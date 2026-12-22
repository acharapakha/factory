declare
 p uuid := current_setting('app.project_id')::uuid;
 doc jsonb := $1;
 k text := doc->>'kind';
 local_id text := doc->>'id';
 prov jsonb := doc->'provenance';
 hash bytea := decode(doc->>'digest','hex');
 prior public.content_nodes%rowtype;
 required jsonb;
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
   if prior.contexts is distinct from doc->'contexts'
     or prior.aggregate_kind is distinct from doc->'aggregate'->>'kind'
     or prior.aggregate_id is distinct from doc->'aggregate'->>'id'
     or (select count(*) from public.entry_inputs where project_id=p and output_kind=k and output_id=local_id)
        is distinct from jsonb_array_length(doc->'inputs')
     or exists (select from public.entry_inputs e where e.project_id=p and e.output_kind=k and e.output_id=local_id
       and not exists (select from jsonb_array_elements(doc->'inputs') ref
         join public.content_nodes n on n.project_id=p and n.kind=e.input_kind and n.id=e.input_id and n.version=e.input_version
         where ref->>'kind'=e.input_kind and ref->>'id'=e.input_id
           and (not (ref ? 'digest') or ref->>'digest'='sha256:'||encode(n.digest,'hex'))))
   then return 'conflict'; end if;
   -- The insert trigger already checked the immutable inputs and the original context snapshot.
   for required in
     select doc->'labels'
     union all select prov->'labels'
     union all select e.labels from public.context_label_events e
       join jsonb_array_elements(prior.contexts || (doc->'aggregate')) c
         on e.aggregate_kind=c->>'kind' and e.aggregate_id=c->>'id'
       where e.project_id=p and e.id>prior.label_cursor
   loop
     if (prior.labels->'uSources' @> (required->'uSources') and prior.labels->'sSources' @> (required->'sSources')) is not true
     then return 'conflict'; end if;
   end loop;
   -- A ledger retry keeps the original observation time and producer.
   if k in ('artifact','citation') and not exists (
     select from public.provenance_records where project_id=p and provenance_id=prior.provenance_id and record=prov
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
end;
