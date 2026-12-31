import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const item = key("item_id");

export const takeovers: Expansion = {
  tables: {
    item_takeovers: scoped("platform", { item_id: id, command_key: "uuid", taken_at: "instant" }, ["item_id"], {
      references: { items_projection: item },
      foreignKeys: [{ table: "command_receipts", columns: key("command_key"), target: key("command_key") }],
    }),
  },
};

export const takeoverResolution: Expansion = {
  tables: {
    takeover_resolutions: scoped(
      "platform",
      { item_id: id, resolution: id, command_key: "uuid", resolved_at: "instant" },
      ["item_id"],
      {
        references: { item_takeovers: item },
        foreignKeys: [{ table: "command_receipts", columns: key("command_key"), target: key("command_key") }],
      },
    ),
  },
};

export const items: Expansion = {
  tables: {
    items_projection: scoped(
      "pipeline",
      {
        item_id: id,
        work_type: id,
        status: id,
        depth: "integer",
        cohort: "jsonb",
        manifest_id: id,
        route: "jsonb",
        revision: "bigint",
        fact_ref: id,
        end_reason: id,
        ci_wait_until: "instant",
      },
      ["item_id"],
      { nullable: ["manifest_id", "work_type", "end_reason", "ci_wait_until"] },
      ["status", "work_type", "cohort", "manifest_id", "route", "revision", "fact_ref", "end_reason", "ci_wait_until"],
    ),
    item_links: scoped(
      "pipeline",
      { from_item: id, to_item: id, kind: id, cause: id },
      ["from_item", "to_item", "kind"],
      {
        checks: ["((from_item)::text <> (to_item)::text)"],
        foreignKeys: ["from_item", "to_item"].map((field) => ({
          table: "items_projection",
          columns: key(field),
          target: item,
        })),
      },
    ),
    edge_counter_projection: scoped(
      "pipeline",
      { item_id: id, edge_id: id, taken: "bigint", cap: "bigint", revision: "bigint" },
      ["item_id", "edge_id"],
      { nullable: ["cap"], references: { items_projection: item } },
      ["taken", "cap", "revision"],
    ),
    stage_outputs: scoped(
      "pipeline",
      { item_id: id, traversal_id: id, output_id: id, output_ref: id, head_revision: id },
      ["item_id", "traversal_id", "output_id"],
      { nullable: ["head_revision"], references: { items_projection: item, artifacts: key("output_ref") } },
    ),
  },
};
