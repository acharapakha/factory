import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const trackerUpdates: Expansion = {
  tables: {
    tracker_updates: scoped(
      "intake",
      {
        item_id: id,
        intake_id: id,
        desired: id,
        expected_state_id: id,
        target_state_id: id,
        state: id,
        reason: id,
        claims: "integer",
        confirmation: "bigint",
      },
      ["item_id", "desired"],
      {
        references: { intakes: key("intake_id") },
        nullable: ["target_state_id", "reason", "confirmation"],
        unique: [{ columns: key("confirmation") }],
        checks: [
          "((desired)::text = ANY (ARRAY['started'::text, 'completed'::text, 'unstarted'::text]))",
          "((state)::text = ANY (ARRAY['pending'::text, 'sending'::text, 'verifying'::text, 'confirmed'::text, 'superseded'::text, 'needs_owner'::text]))",
        ],
      },
      ["state", "expected_state_id", "target_state_id", "reason", "claims", "confirmation"],
    ),
  },
};
