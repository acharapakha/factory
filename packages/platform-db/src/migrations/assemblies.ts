import type { Expansion } from "../schema.ts";
import { attemptFields, execution } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

const lookup = `
 select jsonb_build_object('projectId',bound_project_id,'runId',run_id,'attemptId',attempt_id,
   'generation',generation,'assemblyDigest','sha256:'||encode(assembly_digest,'hex'),
   'expiresAt',to_char(expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 from public.run_tokens
 where token_hash=$1 and revoked_at is null and expires_at>clock_timestamp()
 and (nullif(current_setting('app.project_id',true),'') is null
      or bound_project_id=nullif(current_setting('app.project_id',true),'')::uuid)`;

const bind = `
declare
 p uuid := current_setting('app.project_id')::uuid;
begin
 perform from public.run_fences where project_id=p and run_id=$1 and generation=$2 and attempt_id=$3
   and not terminal and run_state->>'tag' not in ('completed','cancelled','failed','superseded') for update;
 if not found then return 'attempt_superseded'; end if;
 if not exists(select from public.assembly_results where project_id=p and run_id=$1 and generation=$2
     and attempt_id=$3 and assembly_digest=$4) then return 'IDEMPOTENCY_CONFLICT'; end if;
 insert into public.run_tokens
 select $5,p,$1,$2,$3,$4,$6,null::timestamptz where $6>clock_timestamp()
 on conflict do nothing;
 if exists(select from public.run_tokens where token_hash=$5 and bound_project_id=p and run_id=$1
   and generation=$2 and attempt_id=$3 and assembly_digest=$4 and revoked_at is null and expires_at>clock_timestamp())
 then return 'bound'; end if;
 return 'IDEMPOTENCY_CONFLICT';
end;`;

// Invalidate the global routing record in the same statement that changes the scoped fence.
const advance = `
declare
 p uuid := current_setting('app.project_id')::uuid;
 g bigint;
begin
 update public.run_fences set generation=generation+1,attempt_id=$3,prior_attempt_id=coalesce($3,prior_attempt_id),
   reason=$4,terminal=$5 where project_id=p and run_id=$1 and generation=$2 and not terminal
   returning generation into g;
 if found then
   update public.run_tokens set revoked_at=clock_timestamp()
    where bound_project_id=p and run_id=$1 and generation=$2 and revoked_at is null;
 end if;
 return g;
end;`;

// The run's last state and the end of its tokens belong to one transaction.
const endTokens = `
begin
 update public.run_tokens set revoked_at=clock_timestamp()
  where bound_project_id=current_setting('app.project_id')::uuid and run_id=$1 and revoked_at is null;
end;`;

const sql = [
  "CREATE SCHEMA auth",
  "GRANT USAGE ON SCHEMA auth TO factory_app,factory_proxy",
  `CREATE FUNCTION auth.lookup_run_token(bytea) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${lookup}$$`,
  "GRANT EXECUTE ON FUNCTION auth.lookup_run_token(bytea) TO factory_app,factory_proxy",
];
const facts = [
  ["schema", "auth"],
  ["function", "auth", "lookup_run_token", "bytea", "jsonb", lookup],
  ...["factory_app", "factory_proxy"].flatMap((role) => [
    ["grant", "schema", "", "auth", "", role, "USAGE"],
    ["grant", "function", "auth", "lookup_run_token", "bytea", role, "EXECUTE"],
  ]),
];
for (const [name, args, result, body] of [
  ["bind_run_token", "text, bigint, text, bytea, bytea, timestamp with time zone", "text", bind],
  ["end_run_tokens", "text", "void", endTokens],
  ["advance_fence", "text, bigint, text, text, boolean", "bigint", advance],
] as const) {
  sql.push(
    `CREATE FUNCTION public.${name}(${args}) RETURNS ${result} LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    `GRANT EXECUTE ON FUNCTION public.${name}(${args}) TO factory_app`,
  );
  facts.push(
    ["routine", "public", name, args, result, body],
    ["grant", "function", "public", name, args, "factory_app", "EXECUTE"],
  );
}
const launch = "SELECT project_id, session_id, launch_content FROM public.session_assemblies";
const summary = "SELECT project_id, item_id, head_revision, body FROM public.change_summaries";
sql.push(
  `CREATE VIEW public.visible_change_summaries WITH (security_barrier=true) AS ${summary}`,
  "GRANT SELECT ON public.visible_change_summaries TO factory_app",
  `CREATE VIEW public.visible_launch_content WITH (security_barrier=true) AS ${launch}`,
  "GRANT SELECT ON public.visible_launch_content TO factory_app",
);
facts.push(
  ["view", "visible_change_summaries", `${summary};`],
  ["grant", "view", "public", "visible_change_summaries", "", "factory_app", "SELECT"],
  ["view", "visible_launch_content", `${launch};`],
  ["grant", "view", "public", "visible_launch_content", "", "factory_app", "SELECT"],
);

const sessionFields = {
  session_id: id,
  ...attemptFields,
  snapshot_id: id,
  assembly_digest: "digest",
  assembly: "jsonb",
};
export const assemblies: Expansion = {
  tables: {
    session_assemblies: scoped("session", { ...sessionFields, launch_content: "jsonb" }, ["session_id"], {
      // The rules in the launch content are private text. Only the view reads them.
      rights: [
        {
          feature: "session",
          insert: key(...Object.keys(sessionFields), "launch_content"),
          select: key(...Object.keys(sessionFields)),
        },
      ],
      unique: [{ columns: key("session_id", "assembly_digest") }],
      references: { runs: key("run_id") },
      foreignKeys: [
        { table: "attempts", columns: execution, target: execution },
        { table: "settings_snapshots", columns: key("snapshot_id"), target: key("snapshot_id") },
      ],
    }),
    assembly_results: scoped(
      "session",
      { ...attemptFields, session_id: id, assembly_digest: "digest", request: "jsonb", result: "jsonb" },
      Object.keys(attemptFields),
      {
        nullable: ["session_id", "assembly_digest"],
        foreignKeys: [
          { table: "attempts", columns: execution, target: execution },
          {
            table: "session_assemblies",
            columns: key("session_id", "assembly_digest"),
            target: key("session_id", "assembly_digest"),
          },
        ],
      },
    ),
    run_tokens: {
      scope: "global",
      owner: "session",
      columns: {
        token_hash: "digest",
        bound_project_id: "uuid",
        ...attemptFields,
        assembly_digest: "digest",
        expires_at: "instant",
        revoked_at: "instant",
      },
      key: ["token_hash"],
      nullable: ["revoked_at"],
      unique: [{ columns: ["bound_project_id", "run_id", "generation"] }],
      foreignKeys: [
        { table: "attempts", columns: ["bound_project_id", ...Object.keys(attemptFields)], target: execution },
      ],
    },
    transcripts: scoped(
      "session",
      { transcript_id: id, session_id: id, artifact_ref: id, retained_until: "instant", expired_at: "instant" },
      ["transcript_id"],
      {
        nullable: ["expired_at"],
        references: { session_assemblies: key("session_id"), artifacts: key("artifact_ref") },
      },
    ),
    change_summaries: scoped(
      "session",
      { item_id: id, head_revision: id, summary_digest: "digest", body: "jsonb" },
      ["item_id", "head_revision"],
      {
        references: { items_projection: key("item_id") },
        rights: [
          {
            feature: "session",
            insert: ["project_id", "item_id", "head_revision", "summary_digest", "body"],
            select: ["item_id", "head_revision", "summary_digest"],
          },
        ],
      },
    ),
  },
  sql,
  facts,
};
