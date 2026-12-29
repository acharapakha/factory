import { describe, expect, it } from "bun:test";
import { migrationPlan } from "../src/migrate.ts";

describe("storage", () => {
  // A dependent table must be able to reference these identities without a cross-project lookup.
  it("citations, items and snapshot policy pairs are referenceable within a project", () => {
    for (const [table, columns] of [
      ["citations", { citation_id: "varchar(128)" }],
      ["items_projection", { item_id: "varchar(128)" }],
      ["policy_revisions", { policy_version: "bigint", policy_hash: "digest" }],
    ] as const) {
      const key = ["project_id", ...Object.keys(columns)];
      expect(() =>
        migrationPlan([
          {
            tables: {
              dependent: {
                scope: "tenant",
                columns: { project_id: "uuid", ...columns },
                key,
                foreignKeys: [{ table, columns: key, target: key }],
              },
            },
          },
        ]),
      ).not.toThrow();
    }
  });
});
