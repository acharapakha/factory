#!/bin/sh
# Proves the least-privilege setup from outside the server: catalog facts, then real logins
# over the network with each role's own password. check.sh runs this in a one-off
# postgres-bootstrap container, which has the same settings. Prints the first violation and exits 1.
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

# Runs a query as the superuser on database $1; it must return no rows (each row is a violation).
none() {
  rows="$(psql -X -v ON_ERROR_STOP=1 -d "$1" -tAc "$3" 2>&1)" || fail "$2: query failed: $rows"
  [ -z "$rows" ] || fail "$2: $(echo "$rows" | tr '\n' ' ')"
}

# as <role> <password> <database> <sql>
as() { PGPASSWORD="$2" psql -X -U "$1" -d "$3" -tAc "$4" 2>&1; }

# The attempt must fail, and for the expected reason: denied <reason> <as arguments>.
denied() {
  want="$1"
  shift
  if out="$(as "$@")"; then fail "$1 was allowed on $3: $4"; fi
  case "$out" in
  *"$want"*) ;;
  *) fail "$1 on $3 failed for the wrong reason: $out" ;;
  esac
}

db="$PGDATABASE"
services="'factory_app', 'factory_remediation_svc', 'factory_ingress', 'factory_supervisor', 'factory_proxy'"
roles="'temporal', 'factory_migrator', $services"

none "$db" "missing or over-privileged role" "
  select r from unnest(array[$roles]) r left join pg_roles on rolname = r
  where rolname is null or not rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolreplication
     or rolcreatedb <> (r = 'temporal')"
none "$db" "role membership" "
  select member::regrole || ' in ' || roleid::regrole from pg_auth_members
  where member::regrole::text in ($roles) or roleid::regrole::text in ($roles)"
# pg_shdepend records the owner of every object in every database of the cluster.
none "$db" "service role owns an object" "
  select distinct refobjid::regrole from pg_shdepend
  where deptype = 'o' and refclassid = 'pg_authid'::regclass and refobjid::regrole::text in ($services)"
none "$db" "wrong database owner" "
  select d from (values (current_database(), 'factory_migrator'), ('temporal', 'temporal'), ('temporal_visibility', 'temporal')) e(d, o)
  left join pg_database on datname = d where datname is null or datdba::regrole::text <> o"
# Only the owner may create temporary tables; PUBLIC may do nothing. Temporal's schema tool
# also connects to the postgres database.
none "$db" "wrong CONNECT or TEMPORARY privilege" "
  select r || ' on ' || d from unnest(array['public', $roles]) r,
    (values (current_database(), 'factory_migrator'), ('temporal', 'temporal'), ('temporal_visibility', 'temporal'),
      ('postgres', null), ('template1', null)) e(d, o)
  where has_database_privilege(r, d, 'TEMPORARY') <> (r = coalesce(o, ''))
     or has_database_privilege(r, d, 'CONNECT') <>
        case when d = current_database() then r like 'factory\_%' else r = 'temporal' and d <> 'template1' end"
none "$db" "schema public of the factory database: wrong owner, or PUBLIC can create" "
  select nspowner::regrole from pg_namespace where nspname = 'public'
  and (nspowner::regrole::text <> 'factory_migrator' or has_schema_privilege('public', oid, 'CREATE'))"
# Extension members stay with the superuser: Postgres itself assigns them there. Schema
# public belongs to pg_database_owner, which is whoever owns the database.
for tdb in temporal temporal_visibility; do
  none "$tdb" "object in $tdb not owned by temporal" "
    select o.name from (
      select 'pg_class'::regclass c, oid, relnamespace n, relowner w, relname name from pg_class
      union all select 'pg_proc'::regclass, oid, pronamespace, proowner, proname from pg_proc
      union all select 'pg_type'::regclass, oid, typnamespace, typowner, typname from pg_type
      union all select 'pg_namespace'::regclass, oid, oid, nspowner, nspname from pg_namespace
    ) o join pg_namespace s on s.oid = o.n
    where s.nspname not like 'pg\_%' and s.nspname <> 'information_schema'
      and o.w::regrole::text not in ('temporal', 'pg_database_owner')
      and not exists (select from pg_depend d where d.classid = o.c and d.objid = o.oid and d.deptype = 'e')"
done

# Each role logs in with its password where it should...
login() { out="$(as "$1" "$2" "$3" 'select 1')" || fail "$1 cannot connect to $3: $out"; }
login temporal "$TEMPORAL_DB_PASSWORD" temporal
login temporal "$TEMPORAL_DB_PASSWORD" temporal_visibility
login factory_migrator "$FACTORY_MIGRATOR_PASSWORD" "$db"
login factory_app "$FACTORY_APP_PASSWORD" "$db"
login factory_remediation_svc "$FACTORY_REMEDIATION_SVC_PASSWORD" "$db"
login factory_ingress "$FACTORY_INGRESS_PASSWORD" "$db"
login factory_supervisor "$FACTORY_SUPERVISOR_PASSWORD" "$db"
login factory_proxy "$FACTORY_PROXY_PASSWORD" "$db"

# ...and is refused where it should not.
denied "password authentication failed" factory_app wrong "$db" 'select 1'
denied "permission denied for database" temporal "$TEMPORAL_DB_PASSWORD" "$db" 'select 1'
denied "permission denied for database" factory_app "$FACTORY_APP_PASSWORD" temporal 'select 1'
denied "permission denied for database" factory_app "$FACTORY_APP_PASSWORD" temporal_visibility 'select 1'
denied "permission denied for database" factory_app "$FACTORY_APP_PASSWORD" postgres 'select 1'
denied "permission denied for database" factory_app "$FACTORY_APP_PASSWORD" template1 'select 1'
denied "permission denied to create temporary tables" factory_app "$FACTORY_APP_PASSWORD" "$db" 'create temp table denied (id int)'
denied "permission denied for schema public" factory_app "$FACTORY_APP_PASSWORD" "$db" 'create table public.denied (id int)'
denied "permission denied for function set_config" factory_app "$FACTORY_APP_PASSWORD" "$db" "select set_config('app.project_id', '', true)"
denied "permission denied to set role" factory_app "$FACTORY_APP_PASSWORD" "$db" 'set role factory_remediation_svc'
