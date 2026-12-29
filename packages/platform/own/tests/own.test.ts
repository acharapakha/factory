import { expect, onTestFinished, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOwnText } from "@acharapakha/factory-platform/own";

// Why: a run must get exactly the user's texts that are meant for it, and never run without one that was meant for it.
test("own instructions reach their role and stage, and an unusable file is named", async () => {
  const root = mkdtempSync(join(tmpdir(), "own-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const lead = { roleId: "lead", stageId: "implement" };
  expect(await readOwnText(root, lead)).toBe(undefined);

  const folder = join(root, "instructions");
  mkdirSync(folder);
  for (const name of ["all", "lead", "validator", "review", "triage", "notes"])
    writeFileSync(join(folder, `${name}.md`), `for ${name}\n`);
  expect(await readOwnText(root, lead)).toBe("for all\n\nfor lead");
  expect(await readOwnText(root, { roleId: "validator", stageId: "review" })).toBe(
    "for all\n\nfor validator\n\nfor review",
  );
  expect(await readOwnText(root, { roleId: "researcher", stageId: "triage" })).toBe("for all");

  const refused = async (content: string | Uint8Array, reason: string) => {
    writeFileSync(join(folder, "implement.md"), content);
    await expect(readOwnText(root, lead)).rejects.toMatchObject({
      message: `Own instruction "implement" can't be used: ${reason}.`,
    });
  };
  await refused("a".repeat(64 * 1024 + 1), "it is larger than 64 KiB");
  await refused(new Uint8Array([0xff]), "it isn't UTF-8");
  await refused("a\0", "it isn't UTF-8 text");
  rmSync(join(folder, "implement.md"));
  mkdirSync(join(folder, "implement.md"));
  await expect(readOwnText(root, lead)).rejects.toMatchObject({
    message: `Own instruction "implement" can't be used: it can't be read.`,
  });
});
