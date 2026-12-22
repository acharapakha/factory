import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const releaseState = { live: 1, revoked: 2 } as const;

export const releases: Expansion = {
  tables: {
    runtime_releases: scoped(
      "platform",
      {
        release_id: id,
        manifest_id: id,
        digest: "digest",
        manifest: "jsonb",
        compatibility_evidence_ref: id,
        state: "smallint",
        revocation_reason: id,
        created_at: "instant",
        revoked_at: "instant",
      },
      ["release_id"],
      {
        nullable: ["revocation_reason", "revoked_at"],
        unique: [{ columns: key("manifest_id") }],
        checks: [
          "((state >= 1) AND (state <= 2))",
          "(((state = 1) AND (revoked_at IS NULL) AND (revocation_reason IS NULL)) OR ((state = 2) AND (revoked_at IS NOT NULL) AND (revocation_reason IS NOT NULL)))",
        ],
      },
      ["state", "revocation_reason", "revoked_at"],
    ),
    active_release: scoped(
      "platform",
      {
        release_id: id,
        revision: "bigint",
        updated_at: "instant",
      },
      [],
      {
        foreignKeys: [{ table: "runtime_releases", columns: key("release_id"), target: key("release_id") }],
      },
      ["release_id", "revision", "updated_at"],
    ),
    item_manifests: scoped(
      "platform",
      {
        item_id: id,
        manifest_id: id,
        admission_id: id,
        request_digest: "digest",
        release_id: id,
        manifest: "jsonb",
        admitted_at: "instant",
      },
      ["item_id"],
      {
        unique: [{ columns: key("manifest_id") }],
        foreignKeys: [{ table: "runtime_releases", columns: key("release_id"), target: key("release_id") }],
      },
    ),
    stage_runtime_pins: scoped(
      "platform",
      {
        item_id: id,
        traversal_id: id,
        stage_runtime_ref: id,
        item_manifest_ref: id,
        runtime_manifest_ref: id,
        release_id: id,
        selection_revision: "bigint",
        settings_snapshot_ref: id,
        compatibility_evidence_ref: id,
        pinned_at: "instant",
      },
      ["item_id", "traversal_id"],
      {
        unique: [{ columns: key("stage_runtime_ref") }],
        foreignKeys: [
          { table: "item_manifests", columns: key("item_manifest_ref"), target: key("manifest_id") },
          { table: "runtime_releases", columns: key("release_id"), target: key("release_id") },
        ],
      },
    ),
  },
};
