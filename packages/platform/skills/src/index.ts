import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type Digest, skillDigest } from "@acharapakha/factory-contracts/digest";

const SHIPPED = new URL("../shipped/", import.meta.url);

/** Expected digests for this build. Update alongside the shipped files. */
export const shippedSkillDigests: ReadonlyMap<string, Digest> = new Map([
  ["least-change", "sha256:b0a0eeda9b0bb75fece9e589f5a328093c674dadf3eedfcbe613f0f502062798"],
  ["tdd", "sha256:83bc4e045789f42dbd6fa8bff94d4ddbc16eaec87186b34949af89728f76be1c"],
]);

interface SkillFile {
  readonly path: string;
  readonly bytes: Buffer;
  readonly executable: boolean;
}

/** The folder of each skill by name. A link counts as a folder unless it leads to a file. */
async function foldersOf(roots: readonly URL[]) {
  const folders = new Map<string, string>();
  for (const root of roots) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const { name } = entry;
      const folder = join(fileURLToPath(root), name);
      // A link that leads nowhere stays in, so that reading it names the skill.
      const target = entry.isSymbolicLink() ? await stat(folder).catch(() => undefined) : entry;
      if (target && !target.isDirectory()) continue;
      if (folders.has(name)) throw new Error(`The skill "${name}" is in two skill folders; rename or remove one.`);
      folders.set(name, folder);
    }
  }
  return folders;
}

/** The same for the user's own root folder, which may be missing. */
function ownFoldersOf(root: URL) {
  return foldersOf([root]).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return new Map<string, string>();
    throw new Error(`The folder of the own skills can't be read (${error.code}).`);
  });
}

/** Reads one skill. An error is one sentence that names the skill and no path. */
async function skillIn(name: string, folder: string) {
  // A folder's name may hold a line break, and the sentence is one line of a log.
  const unusable = (reason: string) => new Error(`The skill ${JSON.stringify(name)} can't be used: ${reason}.`);
  // The names that ComponentRef allows for the family.
  if (!/^[a-z][a-z0-9_.-]{0,127}$/.test(name))
    throw unusable("its name must begin with a small letter and have only small letters, digits, hyphens, dots and _");
  const unreadable = () => {
    throw unusable("it can't be read");
  };
  const base = await realpath(folder).catch(unreadable);
  async function read(place: string, path: string, above: readonly string[]): Promise<SkillFile[]> {
    const real = await realpath(place).catch(unreadable);
    if (real !== base && !real.startsWith(base + sep)) throw unusable("a link in it leads out of its folder");
    const info = await stat(real).catch(unreadable);
    if (info.isFile())
      return [{ path, bytes: await readFile(real).catch(unreadable), executable: (info.mode & 0o100) !== 0 }];
    if (!info.isDirectory()) throw unusable("something in it is neither a file nor a folder");
    if (above.includes(real)) throw unusable("a link in it leads to a folder around it");
    const names = await readdir(real).catch(unreadable);
    const inside = names.map((one) => read(join(real, one), path ? `${path}/${one}` : one, [...above, real]));
    return (await Promise.all(inside)).flat();
  }
  const files = await read(base, "", []);
  if (!files.some(({ path }) => path === "SKILL.md")) throw unusable("it has no SKILL.md");
  return { name, files, digest: skillDigest(files) };
}

/** Every skill in the root folders, one folder each, by default the shipped ones. A name may stand in one root only. */
export async function listSkills(roots: readonly URL[] = [SHIPPED]) {
  return Promise.all([...(await foldersOf(roots))].sort().map(([name, folder]) => skillIn(name, folder)));
}

/**
 * The skills in the user's own root folder, none without it. One that a deny names comes without its files and digest:
 * it isn't read, so it can't stop a run. Any other one that repeats a shipped name is refused.
 */
export async function listOwnSkills(root: URL, denied: (name: string) => boolean) {
  type OwnSkill = { readonly name: string } & Partial<Awaited<ReturnType<typeof skillIn>>>;
  const shipped = await foldersOf([SHIPPED]);
  return Promise.all(
    [...(await ownFoldersOf(root))].sort().map(async ([name, folder]): Promise<OwnSkill> => {
      if (denied(name)) return { name };
      if (shipped.has(name)) throw new Error(`The factory ships a skill "${name}": rename your own one to use it.`);
      return skillIn(name, folder);
    }),
  );
}

/**
 * The files of one skill, only under the digest that the caller pinned. With an own root the shipped name takes
 * precedence. An explicit list of roots still requires unique names across those roots.
 */
export async function readSkill(name: string, digest: string, roots: readonly URL[] | URL = [SHIPPED]) {
  const folder =
    roots instanceof URL
      ? ((await foldersOf([SHIPPED])).get(name) ?? (await ownFoldersOf(roots)).get(name))
      : (await foldersOf(roots)).get(name);
  if (folder) {
    const skill = await skillIn(name, folder);
    if (skill.digest === digest) return skill.files;
  }
  throw new Error(`The skill ${JSON.stringify(name)} with the digest ${digest} is not installed.`);
}
