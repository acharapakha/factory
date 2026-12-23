import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const execution = key("run_id", "generation", "attempt_id");
export const attemptFields = { run_id: id, generation: "bigint", attempt_id: id };
export const turnFields = { assignment_id: id, logical_turn_seq: "bigint" };
export const turnKey = key(...Object.keys(turnFields));

// The first attempt has no item yet. A non-attempt bump keeps the previous ID only for the workflow reply.
export const runs: Expansion = {
  tables: {
    attempts: scoped("session", attemptFields, ["run_id", "generation"], {
      unique: [{ columns: execution }, { columns: key("attempt_id") }],
    }),
    run_fences: scoped(
      "session",
      {
        ...attemptFields,
        prior_attempt_id: id,
        reason: id,
        terminal: "boolean",
        run_state: "jsonb",
        revision: "bigint",
      },
      ["run_id"],
      {
        nullable: ["attempt_id"],
        foreignKeys: [{ table: "attempts", columns: execution, target: execution }],
      },
      ["run_state", "revision"],
    ),
    runs: scoped(
      "session",
      { run_id: id, item_id: id, traversal_id: id, assignment_id: id, provider: id, head_revision: id },
      ["run_id"],
      {
        nullable: ["head_revision"],
        references: { run_fences: key("run_id"), items_projection: key("item_id") },
        unique: [{ columns: key("run_id", "assignment_id") }],
        indexes: [{ columns: key("assignment_id") }],
      },
      ["head_revision"],
    ),
    turns: scoped(
      "session",
      {
        ...turnFields,
        ...attemptFields,
        lineage: "jsonb",
        reserved: "boolean",
        abandon_reason: id,
        checkpoint_id: id,
        command_digest: "digest",
        checkpoint: "jsonb",
        sealed_digest: "digest",
      },
      Object.keys(turnFields),
      {
        nullable: ["abandon_reason", "checkpoint_id", "command_digest", "checkpoint", "sealed_digest"],
        unique: [{ columns: key("checkpoint_id") }],
        indexes: [{ columns: key("assignment_id"), unique: true, where: { column: "reserved", equals: true } }],
        foreignKeys: [
          { table: "attempts", columns: execution, target: execution },
          { table: "runs", columns: key("run_id", "assignment_id"), target: key("run_id", "assignment_id") },
        ],
      },
      [
        "generation",
        "attempt_id",
        "lineage",
        "reserved",
        "abandon_reason",
        "checkpoint_id",
        "command_digest",
        "checkpoint",
        "sealed_digest",
      ],
    ),
    turn_reservations: scoped("session", { request_id: id, ...turnFields, request: "jsonb" }, ["request_id"], {
      references: { turns: turnKey },
    }),
  },
};
