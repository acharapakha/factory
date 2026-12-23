import { instanceProject } from "../directory.ts";
import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const view = "SELECT project_id, item_id, citation_id, body FROM public.citations";
const append = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 c jsonb := $1;
 a jsonb := c->'actor';
begin
 if c->>'projectId' is distinct from (case when p='${instanceProject}'::uuid then '_instance' else p::text end)
 then raise exception 'invalid citation scope'; end if;
 if c->>'kind'='owner_verbatim' then
   if (a->>'kind'='human' and not a ? 'onBehalfOf' and not a ? 'via'
       and c->>'channel' in ('cli','web','macos','ios','api')) is not true then raise exception 'invalid owner'; end if;
 elsif (c->>'kind'='quoted_third_party' and c->'labels'->>'untrusted'='true') is not true then
   raise exception 'invalid quote';
 end if;
 insert into public.citations
 select p,c->>'citationId',c->>'itemId',c->>'kind',c->>'channel',a,c,'citation',1
 from public.content_nodes n join public.provenance_records r using(project_id,provenance_id)
 where r.record->'producer'=a and n.project_id=p and n.kind='citation' and n.id=c->>'citationId' and n.version=1
   and n.digest=sha256(convert_to(c->>'text','UTF8')) and c->>'textDigest'='sha256:'||encode(n.digest,'hex')
   and n.labels=c->'labels' and n.provenance_id=c->>'provenanceRef'
 on conflict do nothing;
 return exists(select from public.citations where project_id=p and citation_id=c->>'citationId' and body=c);
end;`;
export const citations: Expansion = {
  tables: {
    citations: scoped(
      "human-desk",
      {
        citation_id: id,
        item_id: id,
        kind: id,
        channel: id,
        actor: "jsonb",
        body: "jsonb",
        node_kind: id,
        node_version: "integer",
      },
      ["citation_id"],
      {
        nullable: ["item_id"],
        indexes: [{ columns: key("item_id", "citation_id") }],
        references: { content_nodes: key("node_kind", "citation_id", "node_version") },
        rights: [],
      },
    ),
  },
  sql: [
    `CREATE VIEW public.visible_citations WITH (security_barrier=true) AS ${view}`,
    "GRANT SELECT ON public.visible_citations TO factory_app",
    `CREATE FUNCTION public.append_citation(jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${append}$$`,
    "GRANT EXECUTE ON FUNCTION public.append_citation(jsonb) TO factory_app",
  ],
  facts: [
    ["view", "visible_citations", `${view};`],
    ["grant", "view", "public", "visible_citations", "", "factory_app", "SELECT"],
    ["routine", "public", "append_citation", "jsonb", "boolean", append],
    ["grant", "function", "public", "append_citation", "jsonb", "factory_app", "EXECUTE"],
  ],
};
