import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DamagedPacks, loadPacks } from "@acharapakha/factory-platform/packs";

describe("packs", () => {
  const makeFixture = () => realpathSync(mkdtempSync(join(tmpdir(), "packs-")));
  let root: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    root = makeFixture();
    closeFixture = () => rmSync(root, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Why: a release names the packs by these digests, so any change to a pack must show, and only in that pack.
  it("a pack's digest follows its files, and a damaged file stops the load", async () => {
    for (const folder of ["packs", "contracts/documents"])
      cpSync(new URL(`../../../${folder}`, import.meta.url), join(root, "packages", folder), {
        recursive: true,
        filter: (path) => !path.includes("node_modules"),
      });
    const copy = pathToFileURL(`${root}/`);
    const { shippedPacks } = await loadPacks();
    expect(shippedPacks.map(({ packId }) => packId)).toStrictEqual(["core", "ticket"]);
    expect((await loadPacks(copy)).shippedPacks).toStrictEqual(shippedPacks);

    const file = join(root, "packages/packs/pack-core/roles/lead.yaml");
    appendFileSync(file, "# changed\n");
    const [core, ticket] = (await loadPacks(copy)).shippedPacks;
    expect(core?.digest).not.toBe(shippedPacks[0]?.digest);
    expect(ticket).toStrictEqual(shippedPacks[1]);

    const header = join(root, "packages/packs/pack-core/pack.yaml");
    const manifest = readFileSync(header, "utf8");
    writeFileSync(header, manifest.replace("packId: core", "packId: ticket"));
    await expect(loadPacks(copy)).rejects.toThrow(DamagedPacks);
    writeFileSync(header, manifest);

    for (const damaged of ["roleId: lead\n", "a: [", undefined]) {
      if (damaged === undefined) rmSync(file);
      else writeFileSync(file, damaged);
      await expect(loadPacks(copy)).rejects.toThrow(DamagedPacks);
    }
  });
});
