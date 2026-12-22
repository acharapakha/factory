import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SkillMount } from "@acharapakha/factory-ports/container-runtime";
import { violation } from "./ownership.ts";
import { type Outcome, ok } from "./transport.ts";

/** Where every sandbox finds its skills, whichever CLI reads them. */
export const skillsTarget = "/etc/factory/skills";

/** The digest the port describes, or nothing if a file is writable or not a regular file. */
async function skillDigest(root: string): Promise<string | undefined> {
  const files: { readonly path: string; readonly line: string }[] = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    const { mode } = await lstat(file);
    if (!entry.isFile() || (mode & 0o222) !== 0) return undefined;
    const path = file.slice(root.length + 1);
    // Such a name could pass for another file's line.
    if (path.includes("\n")) return undefined;
    const content = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    files.push({ path, line: `${content} ${mode & 0o100 ? "x" : "-"} ${path}\n` });
  }
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  return `sha256:${createHash("sha256")
    .update(files.map(({ line }) => line).join(""))
    .digest("hex")}`;
}

/** The staged folder must hold exactly the requested skills, unchanged and read-only. */
export async function verifySkills(
  mounts: readonly { readonly Source: string; readonly Target: string }[],
  skills: readonly SkillMount[] | undefined,
): Promise<Outcome<void>> {
  if (!skills) return ok(undefined);
  const refused = violation("skills", "the staged skills differ from the requested ones or can be written");
  const root = mounts.find((mount) => mount.Target === skillsTarget)?.Source;
  if (!root) return refused;
  try {
    const staged = (await readdir(root)).sort();
    if (
      staged.join("/") !==
      skills
        .map(({ skillId }) => skillId)
        .sort()
        .join("/")
    )
      return refused;
    for (const { skillId, digest } of skills)
      if (!(await lstat(join(root, skillId))).isDirectory() || (await skillDigest(join(root, skillId))) !== digest)
        return refused;
    return ok(undefined);
  } catch {
    return refused;
  }
}
