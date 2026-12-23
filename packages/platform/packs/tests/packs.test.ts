import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { DamagedPacks, loadPacks } from "@acharapakha/factory-platform/packs";

// Why: a release names the packs by these digests, so any change to a pack must show, and only in that pack.
test("a pack's digest follows its files, and a damaged file stops the load", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "packs-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of ["packs", "contracts/documents"])
    cpSync(new URL(`../../../${folder}`, import.meta.url), join(root, "packages", folder), {
      recursive: true,
      filter: (path) => !path.includes("node_modules"),
    });
  const copy = pathToFileURL(`${root}/`);
  const { shippedPacks } = await loadPacks();
  assert.deepEqual(
    shippedPacks.map(({ packId }) => packId),
    ["core", "ticket"],
  );
  assert.deepEqual((await loadPacks(copy)).shippedPacks, shippedPacks);

  const file = join(root, "packages/packs/pack-core/roles/lead.yaml");
  appendFileSync(file, "# changed\n");
  const [core, ticket] = (await loadPacks(copy)).shippedPacks;
  assert.notEqual(core?.digest, shippedPacks[0]?.digest);
  assert.deepEqual(ticket, shippedPacks[1]);

  for (const damaged of ["roleId: lead\n", "a: [", undefined]) {
    if (damaged === undefined) rmSync(file);
    else writeFileSync(file, damaged);
    await assert.rejects(loadPacks(copy), DamagedPacks);
  }
});
