#!/bin/sh
# Converges Postgres to least privilege: one login role per service, each database owned by
# the role that migrates it, and no access for PUBLIC. Every step is safe to repeat, so this
# runs on every bring-up, on a new volume or on one where Temporal ran as the superuser.
# Connects as the superuser through the PG* variables; never traces, so no password is printed.
set +x
set -eu

# These names are taken by the roles and databases made below.
case "$PGUSER" in
temporal | factory_migrator | factory_app | factory_remediation_svc | factory_ingress | factory_supervisor | factory_proxy)
  echo "POSTGRES_USER must not be '$PGUSER': that is a service role." >&2
  exit 1
  ;;
esac
case "$PGDATABASE" in
temporal | temporal_visibility)
  echo "POSTGRES_DB must not be '$PGDATABASE': that is Temporal's database." >&2
  exit 1
  ;;
esac

# Statements stay at the top level (\gexec runs each generated row): CREATE DATABASE cannot
# run inside a transaction, and psql does not expand variables inside a DO block.
psql -X -q -v ON_ERROR_STOP=1 \
  -v temporal_pw="$TEMPORAL_DB_PASSWORD" \
  -v factory_migrator_pw="$FACTORY_MIGRATOR_PASSWORD" \
  -v factory_app_pw="$FACTORY_APP_PASSWORD" \
  -v factory_remediation_svc_pw="$FACTORY_REMEDIATION_SVC_PASSWORD" \
  -v factory_ingress_pw="$FACTORY_INGRESS_PASSWORD" \
  -v factory_supervisor_pw="$FACTORY_SUPERVISOR_PASSWORD" \
  -v factory_proxy_pw="$FACTORY_PROXY_PASSWORD" <<'SQL'
\set roles '{temporal,factory_migrator,factory_app,factory_remediation_svc,factory_ingress,factory_supervisor,factory_proxy}'

SELECT format('CREATE ROLE %I', r) FROM unnest(:'roles'::text[]) r
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r)\gexec

ALTER ROLE temporal WITH LOGIN NOSUPERUSER CREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'temporal_pw';
ALTER ROLE factory_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_migrator_pw';
ALTER ROLE factory_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_app_pw';
ALTER ROLE factory_remediation_svc WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_remediation_svc_pw';
ALTER ROLE factory_ingress WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_ingress_pw';
ALTER ROLE factory_supervisor WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_supervisor_pw';
ALTER ROLE factory_proxy WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'factory_proxy_pw';

-- No service role is a member of another role, or has members.
SELECT format('REVOKE %s FROM %s GRANTED BY %s CASCADE', roleid::regrole, member::regrole, grantor::regrole)
FROM pg_auth_members
WHERE roleid::regrole::text = ANY (:'roles'::text[]) OR member::regrole::text = ANY (:'roles'::text[])\gexec

SELECT format('CREATE DATABASE %I OWNER temporal', d) FROM unnest('{temporal,temporal_visibility}'::text[]) d
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = d)\gexec

ALTER DATABASE temporal OWNER TO temporal;
ALTER DATABASE temporal_visibility OWNER TO temporal;
ALTER DATABASE :"DBNAME" OWNER TO factory_migrator;
REVOKE CONNECT ON DATABASE temporal, temporal_visibility, :"DBNAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME"
  TO factory_migrator, factory_app, factory_remediation_svc, factory_ingress, factory_supervisor, factory_proxy;

ALTER SCHEMA public OWNER TO factory_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL

# On an older volume the superuser owns Temporal's objects: hand them to `temporal`, object by
# object (REASSIGN OWNED would also move the factory database). Each statement commits on its
# own, so a Temporal server still running on the volume is never blocked on many tables at once.
# Left out, because Postgres moves or manages them itself: indexes, sequences owned by a
# column, row, array and multirange types, and members of an extension.
for db in temporal temporal_visibility; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$db" <<'SQL'
SET search_path = '';
WITH mine AS (
  SELECT 'pg_namespace'::regclass AS class, oid, 1 AS step, format('SCHEMA %I', nspname) AS object, oid AS ns
  FROM pg_namespace WHERE nspowner = current_user::regrole
  UNION ALL
  SELECT 'pg_class'::regclass, oid, 2,
    CASE relkind WHEN 'S' THEN 'SEQUENCE ' WHEN 'v' THEN 'VIEW ' WHEN 'm' THEN 'MATERIALIZED VIEW ' ELSE 'TABLE ' END
      || oid::regclass, relnamespace
  FROM pg_class c WHERE relowner = current_user::regrole AND relkind IN ('r', 'p', 'S', 'v', 'm')
    AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
      AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i') AND c.relkind = 'S')
  UNION ALL
  SELECT 'pg_proc'::regclass, oid, 3, 'ROUTINE ' || oid::regprocedure, pronamespace
  FROM pg_proc WHERE proowner = current_user::regrole
  UNION ALL
  SELECT 'pg_type'::regclass, oid, 4, 'TYPE ' || oid::regtype, typnamespace
  FROM pg_type t WHERE typowner = current_user::regrole AND typtype <> 'm'
    AND (typrelid = 0 OR EXISTS (SELECT FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c'))
    AND NOT EXISTS (SELECT FROM pg_type e WHERE e.typarray = t.oid)
)
SELECT format('ALTER %s OWNER TO temporal', object)
FROM mine JOIN pg_namespace n ON n.oid = mine.ns
WHERE n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'
  AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = mine.class AND d.objid = mine.oid AND d.deptype = 'e')
ORDER BY step\gexec
SQL
done
echo "Postgres roles and ownership are up to date."
