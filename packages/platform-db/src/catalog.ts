import { isDeepStrictEqual } from "node:util";
import type { Client } from "pg";
import { type Steps, services } from "./schema.ts";

const migrator = "factory_migrator";

// Test effective database privileges as well as direct memberships. Even a NOINHERIT
// membership can provide SET ROLE. Services must own nothing anywhere in the cluster.
const floor = `
with roles as (select * from pg_roles where rolname=any($1::text[]))
select session_user=$2 and current_user=$2 and current_database()=$3
  and current_setting('search_path')='pg_catalog,pg_temp' and current_setting('row_security')='on'
  and nullif(current_setting('app.project_id',true),'') is null
  and (select count(*) from roles)=cardinality($1::text[])
  and not exists (select from roles where not rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)
  and not exists (select from pg_auth_members join roles r on r.oid in (member,roleid))
  and not exists (select from pg_db_role_setting s where s.setrole in (select oid from roles)
    or (s.setrole=0 and s.setdatabase=(select oid from pg_database where datname=current_database())))
  and not exists (select from pg_shdepend d join roles r on d.refobjid=r.oid
    where d.deptype='o' and d.refclassid='pg_authid'::regclass and r.rolname<>'factory_migrator')
  and (select datdba='factory_migrator'::regrole from pg_database where datname=current_database())
  and not exists (select from pg_database d cross join lateral aclexplode(d.datacl) x
    where d.datname=current_database() and x.grantee<>d.datdba
    and (x.is_grantable or x.privilege_type<>'CONNECT' or x.grantee not in (select oid from roles)))
  and (select nspowner='factory_migrator'::regrole from pg_namespace where nspname='public')
  and not exists (select from pg_database d cross join (select rolname from roles union all select 'public') r
    where d.datallowconn and (
      has_database_privilege(r.rolname,d.oid,'CONNECT') <> (d.datname=current_database() and r.rolname<>'public')
      or has_database_privilege(r.rolname,d.oid,'CREATE') <> (d.datname=current_database() and r.rolname='factory_migrator')
      or has_database_privilege(r.rolname,d.oid,'TEMPORARY') <> (d.datname=current_database() and r.rolname='factory_migrator')))
  and not exists (select from pg_namespace n cross join (select rolname from roles union all select 'public') r
    where r.rolname<>'factory_migrator' and has_schema_privilege(r.rolname,n.oid,'CREATE'))
  as ok`;

export async function checkRoles(client: Client, user: string, database: string) {
  const result = await client.query(floor, [[migrator, ...services], user, database]);
  if (result.rows.length !== 1 || result.rows[0]?.ok !== true) throw new Error("Role check failed");
}

// Read pg_catalog directly, including objects hidden from information_schema by grants.
// An unexpected shape contributes a null fact and cannot match the reviewed manifest.
const catalog = `
with namespaces as (
  select * from pg_namespace where nspname not in ('information_schema','pg_catalog','pg_toast')
  and nspname !~ '^pg_(toast_)?temp_[0-9]+$'
), relations as (
  select c.*, n.nspname from pg_class c join namespaces n on n.oid=c.relnamespace
), routines as (
  select p.*, n.nspname from pg_proc p join namespaces n on n.oid=p.pronamespace
), privileges as (
  select relname::text as object, relacl as acl from relations
  union all select c.relname||'.'||a.attname,a.attacl from relations c join pg_attribute a on c.oid=a.attrelid
  union all select proname,coalesce(proacl,acldefault('f',proowner)) from routines
  union all select nspname,nspacl from namespaces
)
select case when nspowner='factory_migrator'::regrole then array['schema',nspname::text] end as fact from namespaces
union all
select case when relowner='factory_migrator'::regrole and nspname='public' and relpersistence='p'
  and not relispartition and not relhassubclass then
  case when relkind='r' and relrowsecurity=relforcerowsecurity and reloptions is null
    then array['table',relname::text,case when relrowsecurity then 'tenant' else 'global' end]
  when relkind='v' and reloptions=array['security_barrier=true']
    then array['view',relname::text,regexp_replace(trim(pg_get_viewdef(oid)), '[[:space:]]+', ' ', 'g')]
  end end from relations where relkind<>'i'
union all
select case when a.attnotnull and not a.atthasdef and a.attidentity='' and a.attgenerated=''
  then array['column',c.relname::text,a.attname::text,format_type(a.atttypid,a.atttypmod)] end
  from relations c join pg_attribute a on c.oid=a.attrelid
  where c.relkind='r' and a.attnum>0 and not a.attisdropped
union all
select case when k.convalidated and k.conenforced and not k.condeferrable and not k.condeferred then
  case when k.contype='p' then array['primary',c.relname::text,cols.names]
  when k.contype='f' and k.confupdtype='a' and k.confdeltype='a' and k.confmatchtype='s' and parent.nspname='public'
    then array['foreign',c.relname::text,cols.names,parent.relname::text,refs.names]
  when k.contype='c' then array['check',c.relname::text,pg_get_expr(k.conbin,k.conrelid)]
  end end
  from pg_constraint k join relations c on c.oid=k.conrelid left join relations parent on parent.oid=k.confrelid
  cross join lateral (select string_agg(a.attname, ', ' order by i) names from unnest(k.conkey) with ordinality u(num,i)
    join pg_attribute a on a.attrelid=k.conrelid and a.attnum=num) cols
  cross join lateral (select string_agg(a.attname, ', ' order by i) names from unnest(k.confkey) with ordinality u(num,i)
    join pg_attribute a on a.attrelid=k.confrelid and a.attnum=num) refs
  where k.contype<>'n'
union all
select case when i.indisvalid and i.indisready and i.indislive and i.indisprimary
  then array['index',c.relname::text,pg_get_indexdef(i.indexrelid)] end
  from pg_index i join relations c on c.oid=i.indrelid
union all
select case when p.polname='project_scope' and p.polcmd='*' and p.polpermissive and p.polroles=array[0::oid]
  and pg_get_expr(p.polqual,c.oid)=$1 and pg_get_expr(p.polwithcheck,c.oid)=$1
  then array['policy',c.relname::text] end from pg_policy p join relations c on c.oid=p.polrelid
union all
select case when p.proowner='factory_migrator'::regrole and p.prosecdef and p.prokind='f'
  and p.proconfig=array['search_path=pg_catalog, pg_temp'] and p.prolang=(select oid from pg_language where lanname='sql')
  and not p.proretset and p.prosqlbody is null and not p.proleakproof and p.provolatile='v' and not p.proisstrict and p.pronargdefaults=0
  then array['function',p.nspname::text,p.proname::text,oidvectortypes(p.proargtypes),pg_get_function_result(p.oid),p.prosrc] end from routines p
union all
select case when not x.is_grantable and x.grantor='factory_migrator'::regrole
  then array['grant',object,case when x.grantee=0 then 'public' else pg_get_userbyid(x.grantee)::text end,x.privilege_type] end
  from privileges cross join lateral aclexplode(acl) x where x.grantee<>'factory_migrator'::regrole
union all
select null from pg_trigger t join relations c on t.tgrelid=c.oid where not t.tgisinternal or t.tgenabled<>'O'
union all
select null from pg_rewrite w join relations c on w.ev_class=c.oid where c.relkind<>'v' or w.rulename<>'_RETURN'
union all
select case when defaclrole='factory_migrator'::regrole and defaclnamespace=0 and defaclobjtype='f'
  and defaclacl=array['factory_migrator=X/factory_migrator'::aclitem] then array['private functions'] end from pg_default_acl`;

const expression = "(project_id = (NULLIF(current_setting('app.project_id'::text, true), ''::text))::uuid)";

export async function checkCatalog(client: Client, steps: Steps) {
  const expected = [["schema", "public"], ["grant", "public", "public", "USAGE"], ...steps.flatMap((s) => s.facts)];
  if (steps.length) expected.push(["private functions"]);
  const actual = (await client.query(catalog, [expression])).rows.map((r) => r.fact);
  const sorted = (facts: readonly unknown[]) => facts.map((f) => JSON.stringify(f)).sort();
  if (!isDeepStrictEqual(sorted(actual), sorted(expected))) throw new Error("Catalog check failed");
}
