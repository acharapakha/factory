// Admission through the package entry: a record and the manifest selected for it either make one
// admitted item or are refused with a typed reason. Shape only; the full admission rules come later.

import { describe, expect, it } from "bun:test";
import { admit, type IntakeRecord, type ItemManifestRef } from "../src/index.ts";
import { itemId, projectId } from "./ids.ts";

const record: IntakeRecord = {
  ref: { projectId: projectId("p-1"), sourceConnectorId: "github-1", sourceObjectId: "issue-7" },
};
const manifest: ItemManifestRef = {
  manifestId: "manifest-1",
  projectId: projectId("p-1"),
  itemId: itemId("item-1"),
  pinnedRuntimeRef: "runtime-1",
};

describe("admit", () => {
  // Why: the main path; the admitted item carries exactly what the intake machine's admission_selected
  // event needs, so the workflow passes it on without rebuilding it.
  it("a fresh record with a manifest of its own project is admitted", () => {
    expect(admit(record, manifest)).toStrictEqual({
      ok: true,
      value: {
        record: record.ref,
        itemId: manifest.itemId,
        itemManifestRef: "manifest-1",
        pinnedRuntimeRef: "runtime-1",
      },
    });
  });

  // Why: a repeated source event must never admit a second item.
  it("a record that already admitted an item is refused with that item", () => {
    const admitted: IntakeRecord = { ...record, admittedItemId: itemId("item-0") };
    expect(admit(admitted, manifest)).toStrictEqual({
      ok: false,
      error: { rejected: "already_admitted", itemId: itemId("item-0") },
    });
  });

  // Why: a manifest selected in another project would admit the item across a project boundary.
  it("a manifest of another project is refused", () => {
    const other: ItemManifestRef = { ...manifest, projectId: projectId("p-2") };
    expect(admit(record, other)).toStrictEqual({
      ok: false,
      error: { rejected: "project_mismatch", recordProjectId: projectId("p-1"), manifestProjectId: projectId("p-2") },
    });
  });
});
