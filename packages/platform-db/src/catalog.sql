with namespaces as (
  select * from pg_namespace where nspname not in ('information_schema','pg_catalog','pg_toast')
  and nspname !~ '^pg_(toast_)?temp_[0-9]+$'
), relations as (
  select c.*, n.nspname from pg_class c join namespaces n on n.oid=c.relnamespace
), routines as (
  select p.*, n.nspname from pg_proc p join namespaces n on n.oid=p.pronamespace
), privileges(kind, namespace, object, detail, acl) as (
  select case relkind when 'r' then 'table' when 'v' then 'view' end, nspname::text, relname::text, ''::text, relacl
    from relations
  union all select 'column',c.nspname,c.relname,a.attname::text,a.attacl
    from relations c join pg_attribute a on c.oid=a.attrelid
  union all select 'function',nspname,proname,pg_get_function_identity_arguments(oid),coalesce(proacl,acldefault('f',proowner))
    from routines
  union all select 'schema','',nspname,'',nspacl from namespaces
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
select case when not a.atthasdef
  and (a.attcollation=0 or (a.atttypid='varchar'::regtype and a.attcollation='pg_catalog."C"'::regcollation)) and a.attidentity='' and a.attgenerated=''
  then array['column',c.relname::text,a.attname::text,format_type(a.atttypid,a.atttypmod)
    || case when a.attcollation=0 then '' else ' COLLATE "C"' end
    || case when a.attnotnull then '' else ' NULL' end] end
  from relations c join pg_attribute a on c.oid=a.attrelid
  where c.relkind='r' and a.attnum>0 and not a.attisdropped
union all
select case when k.convalidated and k.conenforced and not k.condeferrable and not k.condeferred then
  case when k.contype='p' then array['primary',c.relname::text,cols.names]
  when k.contype='u' then array['unique',c.relname::text,cols.names]
  when k.contype='f' and k.confupdtype='a' and k.confdeltype='a' and k.confmatchtype='s' and parent.nspname='public'
    then array['foreign',c.relname::text,cols.names,parent.relname::text,refs.names]
  when k.contype='c' then array['check',c.relname::text,replace(pg_get_expr(k.conbin,k.conrelid), '"position"', 'position')]
  end end
  from pg_constraint k join relations c on c.oid=k.conrelid left join relations parent on parent.oid=k.confrelid
  cross join lateral (select string_agg(a.attname, ', ' order by i) names from unnest(k.conkey) with ordinality u(num,i)
    join pg_attribute a on a.attrelid=k.conrelid and a.attnum=num) cols
  cross join lateral (select string_agg(a.attname, ', ' order by i) names from unnest(k.confkey) with ordinality u(num,i)
    join pg_attribute a on a.attrelid=k.confrelid and a.attnum=num) refs
  where (k.contype<>'n' or not k.convalidated or not k.conenforced)
    and not (k.contype='t' and exists (select from pg_trigger t where t.tgconstraint=k.oid and not t.tgisinternal))
union all
select case when i.indisvalid and i.indisready and i.indislive and i.indexprs is null and not i.indisexclusion
  then array['index',c.relname::text,replace(pg_get_indexdef(i.indexrelid), '"position"', 'position')] end
  from pg_index i join relations c on c.oid=i.indrelid
union all
select case when p.polname='project_scope' and p.polcmd='*' and p.polpermissive and p.polroles=array[0::oid]
  and pg_get_expr(p.polqual,c.oid)=$1 and pg_get_expr(p.polwithcheck,c.oid)=$1
  then array['policy',c.relname::text] end from pg_policy p join relations c on c.oid=p.polrelid
union all
select case when p.proowner='factory_migrator'::regrole and p.prosecdef and p.prokind='f'
  and p.proconfig=array['search_path=pg_catalog, pg_temp'] and l.lanname in ('sql','plpgsql')
  and not p.proretset and p.prosqlbody is null and not p.proleakproof and p.provolatile='v' and not p.proisstrict and p.pronargdefaults=0
  then array[case when l.lanname='sql' then 'function' else 'routine' end,p.nspname::text,p.proname::text,pg_get_function_arguments(p.oid),pg_get_function_result(p.oid),p.prosrc] end from routines p join pg_language l on l.oid=p.prolang
union all
select case when not x.is_grantable and x.grantor='factory_migrator'::regrole
  then array['grant',kind,namespace,object,detail,
    case when x.grantee=0 then 'public' else pg_get_userbyid(x.grantee)::text end,x.privilege_type] end
  from privileges cross join lateral aclexplode(acl) x where x.grantee<>'factory_migrator'::regrole
union all
select null from pg_event_trigger
union all
select null from pg_largeobject_metadata
union all
select case when not t.tgisinternal and t.tgenabled='O' and t.tgdeferrable and t.tginitdeferred
  and t.tgtype=5 and t.tgnargs=0 and t.tgqual is null and t.tgconstraint<>0
  and f.nspname='public'
  then array['trigger',c.relname::text,t.tgname::text,f.proname::text] end
  from pg_trigger t join relations c on t.tgrelid=c.oid left join routines f on f.oid=t.tgfoid where not t.tgisinternal or t.tgenabled<>'O'
union all
select null from pg_rewrite w join relations c on w.ev_class=c.oid where c.relkind<>'v' or w.rulename<>'_RETURN'
union all
select case when defaclrole='factory_migrator'::regrole and defaclnamespace=0 and defaclobjtype='f'
  and defaclacl=array['factory_migrator=X/factory_migrator'::aclitem] then array['private functions'] end from pg_default_acl
