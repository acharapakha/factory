import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const stageTurns: Expansion = {
  tables: {
    stage_turns: scoped(
      "pipeline",
      {
        item_id: id,
        traversal_id: id,
        kind: id,
        sequence: "bigint",
        returned: "boolean",
        active: "boolean",
        queued_at: "instant",
        claim_id: id,
        claimed_at: "instant",
        released_at: "instant",
      },
      ["item_id", "traversal_id"],
      {
        references: { items_projection: key("item_id") },
        nullable: ["claim_id", "claimed_at", "released_at"],
        unique: [{ columns: key("sequence") }],
        indexes: [{ columns: key("item_id"), unique: true, where: { column: "active", equals: true } }],
        checks: [
          "((kind)::text = ANY (ARRAY['agent'::text, 'delivery'::text]))",
          "(active = (released_at IS NULL))",
          "((claim_id IS NULL) = (claimed_at IS NULL))",
        ],
      },
      ["claim_id", "claimed_at", "active", "released_at"],
    ),
  },
};
