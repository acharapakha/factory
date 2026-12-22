import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const release = { runtime_releases: key("release_id") };

export const releases: Expansion = {
  tables: {
    runtime_releases: scoped(
      "platform",
      { release_id: id, manifest_id: id, manifest: "jsonb", compatibility_evidence_ref: id, created_at: "instant" },
      ["release_id"],
      { unique: [{ columns: key("manifest_id") }] },
    ),
    runtime_revocations: scoped("platform", { release_id: id, reason: id, revoked_at: "instant" }, ["release_id"], {
      references: release,
    }),
    active_release: scoped(
      "platform",
      { release_id: id, revision: "bigint", updated_at: "instant" },
      [],
      { references: release },
      ["release_id", "revision", "updated_at"],
    ),
    item_manifests: scoped(
      "platform",
      { item_id: id, manifest_id: id, admission_id: id, request_digest: "digest", release_id: id, manifest: "jsonb" },
      ["item_id"],
      {
        unique: [{ columns: key("manifest_id") }, { columns: key("admission_id") }],
        references: release,
      },
    ),
    stage_runtime_pins: scoped(
      "platform",
      { item_id: id, traversal_id: id, stage_runtime_ref: id, runtime: "jsonb", pinned_at: "instant" },
      ["item_id", "traversal_id"],
      {
        unique: [{ columns: key("stage_runtime_ref") }],
        references: { item_manifests: key("item_id") },
      },
    ),
  },
};
