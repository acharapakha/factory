import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const desk = "human-desk";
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
        voided_at: "bigint",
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
          "voided_at",
          "approver",
          "decision",
          "challenge_id",
          "bundle",
        ],
        unique: [{ columns: key("previous_approval_id") }, { columns: key("challenge_id") }],
        indexes: [{ columns: key("item_id", "approval_id") }],
      },
      ["state", "void_cause", "voided_at", "approver", "decision", "challenge_id", "changed_at"],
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
        nullable: ["command_id", "proof", "verified_at"],
        references: { approvals: key("approval_id") },
        unique: [{ columns: key("principal_scope", "command_id") }],
      },
      ["command_id", "proof", "verified_at"],
    ),
    release_receipts: scoped(desk, { receipt_id: id, body: "jsonb" }, ["receipt_id"]),
  },
};
