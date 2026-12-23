import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const desk = "human-desk";
// Take the key, value and time from the verified subject. No service inserts a grant directly.
const grant = `
declare
 p uuid := current_setting('app.project_id')::uuid;
begin
 insert into public.privileged_grants
 select p,$1,c.citation_id,h.subject->>'keyId',h.subject->>'valueDigest',h.challenge_id,h.verified_at
 from public.step_up_challenges h join public.visible_citations c
   on c.project_id=h.project_id and c.citation_id=h.subject->>'citationRef'
 where h.project_id=p and h.challenge_id=$2 and h.subject->>'variant'='privileged_grant'
   and h.command_id=h.subject->>'targetCommandId' and h.proof is not null
   and c.body->>'kind'='owner_verbatim' and c.body=$3;
 return found;
end;`;
const args = "text, text, jsonb";
export const approvals: Expansion = {
  tables: {
    approvals: scoped(
      desk,
      {
        approval_id: id,
        item_id: id,
        run_id: id,
        assignment_id: id,
        previous_approval_id: id,
        scope: "jsonb",
        binding_digest: id,
        state: id,
        void_cause: id,
        approver: "jsonb",
        decision: "jsonb",
        challenge_id: id,
        bundle: "jsonb",
        opened_at: "bigint",
        changed_at: "bigint",
      },
      ["approval_id"],
      {
        nullable: [
          "run_id",
          "assignment_id",
          "previous_approval_id",
          "void_cause",
          "approver",
          "decision",
          "challenge_id",
          "bundle",
        ],
        unique: [{ columns: key("previous_approval_id") }, { columns: key("challenge_id") }],
        indexes: [{ columns: key("item_id", "approval_id") }],
      },
      ["state", "void_cause", "approver", "decision", "challenge_id", "changed_at"],
    ),
    step_up_challenges: scoped(
      desk,
      {
        challenge_id: id,
        approval_id: id,
        owner_id: "digest",
        principal_scope: id,
        session_id: id,
        subject: "jsonb",
        subject_digest: id,
        issued_at: "bigint",
        expires_at: "bigint",
        command_id: id,
        proof: "jsonb",
        verified_at: "bigint",
      },
      ["challenge_id"],
      {
        nullable: ["approval_id", "command_id", "proof", "verified_at"],
        references: { approvals: key("approval_id") },
        unique: [{ columns: key("principal_scope", "command_id") }],
      },
      ["command_id", "proof", "verified_at"],
    ),
    release_receipts: scoped(desk, { receipt_id: id, body: "jsonb" }, ["receipt_id"]),
    privileged_grants: scoped(
      desk,
      {
        grant_id: id,
        citation_ref: id,
        key_id: "varchar(256)",
        value_digest: id,
        challenge_id: id,
        granted_at: "bigint",
      },
      ["grant_id"],
      {
        rights: [],
        unique: [{ columns: key("challenge_id") }],
        references: { citations: key("citation_ref"), step_up_challenges: key("challenge_id") },
      },
    ),
  },
  sql: [
    `CREATE FUNCTION public.issue_privilege(${args}) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${grant}$$`,
    `GRANT EXECUTE ON FUNCTION public.issue_privilege(${args}) TO factory_app`,
  ],
  facts: [
    ["routine", "public", "issue_privilege", args, "boolean", grant],
    ["grant", "function", "public", "issue_privilege", args, "factory_app", "EXECUTE"],
  ],
};
