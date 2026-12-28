import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Client } from "pg";
import { type Steps, services } from "./schema.ts";

const migrator = "factory_migrator";

// Test effective database privileges as well as direct memberships. Even a NOINHERIT
// membership can provide SET ROLE. Services must own nothing anywhere in the cluster.
// Without set_config, also behind an update of pg_settings, no SELECT can move to another project.
const floor = `
with roles as (select * from pg_roles where rolname=any($1::text[]))
select session_user=$2 and current_user=$2 and current_database()=$3
  and current_setting('search_path')='pg_catalog,pg_temp' and current_setting('row_security')='on'
  and nullif(current_setting('app.project_id',true),'') is null
  and (select count(*) from roles)=cardinality($1::text[])
  and not exists (select from roles where not rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)
  and not exists (select from roles where has_function_privilege(rolname,'pg_catalog.set_config(text,text,boolean)','EXECUTE'))
  and not exists (select from pg_auth_members join roles r on r.oid in (member,roleid))
  and not exists (select from pg_parameter_acl p cross join lateral aclexplode(p.paracl) x
    where x.grantee=0 or x.grantee in (select oid from roles))
  and not exists (select from pg_db_role_setting s where s.setrole in (select oid from roles)
    or (s.setrole=0 and s.setdatabase in (0,(select oid from pg_database where datname=current_database()))))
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
const catalog = readFileSync(new URL("./catalog.sql", import.meta.url), "utf8");

const expression = "(project_id = (NULLIF(current_setting('app.project_id'::text, true), ''::text))::uuid)";

export async function checkCatalog(client: Client, steps: Steps) {
  const expected: (readonly string[])[] = [
    ["schema", "public"],
    ["grant", "schema", "", "public", "", "public", "USAGE"],
  ];
  // Fold only the installed prefix. CREATE OR REPLACE keeps the routine identity and its grants.
  const routines = new Map<string, readonly string[]>();
  for (const { facts } of steps) {
    for (const fact of facts) {
      if (fact[0] === "routine") routines.set(JSON.stringify(fact.slice(1, 4)), fact);
      else if (fact[0] === "replace_check") {
        const [, table, old, next] = fact;
        const index = expected.findIndex((row) => isDeepStrictEqual(row, ["check", table, old]));
        if (index < 0 || !table || !next) throw new Error("Unknown check constraint");
        expected[index] = ["check", table, next];
      } else expected.push(fact);
    }
  }
  expected.push(...routines.values());
  if (steps.length) expected.push(["private functions"]);
  const actual = (await client.query(catalog, [expression])).rows.map((r) => r.fact);
  const sorted = (facts: readonly unknown[]) => facts.map((f) => JSON.stringify(f)).sort();
  if (!isDeepStrictEqual(sorted(actual), sorted(expected))) throw new Error("Catalog check failed");
}
