import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { skillDigest } from "@acharapakha/factory-contracts/digest";

const SHIPPED = new URL("../shipped/", import.meta.url);

async function filesOf(folder: string) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => !entry.isDirectory())
      .map(async (entry) => {
        const file = join(entry.parentPath, entry.name);
        return {
          path: relative(folder, file).split(sep).join("/"),
          bytes: await readFile(file),
          executable: ((await stat(file)).mode & 0o100) !== 0,
        };
      }),
  );
}

/** Every skill in the root folders, one folder each, by default the shipped ones. A name may stand in one root only. */
export async function listSkills(roots: readonly URL[] = [SHIPPED]) {
  const folders = new Map<string, string>();
  for (const root of roots)
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const { name } = entry;
      if (folders.has(name)) throw new Error(`The skill "${name}" is in two skill folders; rename or remove one.`);
      folders.set(name, join(fileURLToPath(root), name));
    }
  return Promise.all(
    [...folders].sort().map(async ([name, folder]) => {
      const files = await filesOf(folder);
      return { name, files, digest: skillDigest(files) };
    }),
  );
}

/** The files of one skill, only under the digest that the caller pinned. */
export async function readSkill(name: string, digest: string, roots?: readonly URL[]) {
  const skill = (await listSkills(roots)).find((s) => s.name === name && s.digest === digest);
  if (!skill) throw new Error(`The skill "${name}" with the digest ${digest} is not installed.`);
  return skill.files;
}
