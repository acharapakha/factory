import type { Expansion } from "../schema.ts";
import { turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

// The staged request owns the input digest and abandonment. Only promotion links a visible message.
// The answer uses the same citation and turn binding as a direct remark.
const promotion = { message_id: id, respondent_id: id, revision: id, opened_at: "instant", wait_until: "instant" };
const resolution = { answer_id: id, option_id: id, cancel_reason: id, proof_ref: id };
const nullable = [...Object.keys(promotion), ...Object.keys(resolution)];
const update = [...nullable, "open"];
const select = key("ask_id", "run_id", ...Object.keys(turnFields), "publication_slot", ...update);

export const talk: Expansion = {
  tables: {
    asks: scoped(
      "messaging",
      {
        ask_id: id,
        run_id: id,
        ...turnFields,
        publication_slot: "bigint",
        proposal: "jsonb",
        ...promotion,
        open: "boolean",
        ...resolution,
      },
      ["ask_id"],
      {
        nullable,
        rights: [{ feature: "messaging", select, insert: [...select, "proposal"], update }],
        unique: [{ columns: turnKey }, { columns: key("answer_id") }],
        indexes: [{ columns: key("run_id"), unique: true, where: { column: "open", equals: true } }],
        references: {
          staged_messages: [...turnKey, "publication_slot"],
          messages: key("message_id"),
          owner_remarks: key("answer_id"),
        },
        foreignKeys: [
          { table: "runs", columns: key("run_id", "assignment_id"), target: key("run_id", "assignment_id") },
        ],
        checks: [
          "((message_id)::text = (ask_id)::text)",
          "(wait_until >= opened_at)",
          "((message_id IS NULL) = (respondent_id IS NULL))",
          "((message_id IS NULL) = (revision IS NULL))",
          "((message_id IS NULL) = (opened_at IS NULL))",
          "((message_id IS NULL) = (wait_until IS NULL))",
          "((answer_id IS NULL) = (option_id IS NULL))",
          "((cancel_reason IS NULL) = (proof_ref IS NULL))",
          "((answer_id IS NULL) OR (proof_ref IS NULL))",
          "((message_id IS NOT NULL) OR ((answer_id IS NULL) AND (proof_ref IS NULL)))",
          "(open = ((message_id IS NOT NULL) AND (answer_id IS NULL) AND (proof_ref IS NULL)))",
        ],
      },
    ),
  },
};
