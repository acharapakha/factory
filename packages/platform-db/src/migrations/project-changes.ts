import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

// Revisions count project layers for settings and project versions for archive.
const history = {
  command_key: "uuid",
  actor_id: id,
  changed_at: "instant",
  operation: id,
  old_revision: "bigint",
  new_revision: "bigint",
  old_snapshot_id: id,
  new_snapshot_id: id,
};
const command = key("command_key");
const snapshot = key("snapshot_id");

export const projectChanges: Expansion = {
  tables: {
    project_changes: scoped("projects", { ...history, challenge_id: id, subject_digest: "digest" }, ["command_key"], {
      nullable: ["old_snapshot_id", "new_snapshot_id"],
      unique: [{ columns: key("challenge_id") }],
      foreignKeys: [
        { table: "command_receipts", columns: command, target: command },
        { table: "settings_snapshots", columns: key("old_snapshot_id"), target: snapshot },
        { table: "settings_snapshots", columns: key("new_snapshot_id"), target: snapshot },
      ],
      checks: [
        "((old_revision >= 0) AND (new_revision = (old_revision + 1)))",
        "((((operation)::text = 'add_protected_path'::text) AND (old_snapshot_id IS NOT NULL) AND (new_snapshot_id IS NOT NULL) AND ((old_snapshot_id)::text <> (new_snapshot_id)::text)) OR (((operation)::text = 'archive'::text) AND (old_snapshot_id IS NULL) AND (new_snapshot_id IS NULL)))",
      ],
      rights: [{ feature: "projects", select: key(...Object.keys(history)) }],
    }),
  },
};
