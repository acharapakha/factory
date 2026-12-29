import { createReadStream } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";

const ROLES = ["lead", "validator", "researcher"];
const STAGES = ["implement", "review", "investigate"];
const MAX_BYTES = 64 * 1024;

/**
 * The user's own instructions for a run of this role and stage, from `instructions/` in `root`. Undefined when there are
 * none. A file that is there but can't be used throws, and the message names no folder.
 */
export async function readOwnText(root: string, { roleId, stageId }: { roleId: string; stageId: string }) {
  const names = ["all", ...ROLES.filter((name) => name === roleId), ...STAGES.filter((name) => name === stageId)];
  const texts: string[] = [];
  for (const name of names) {
    const unusable = (reason: string) => new Error(`Own instruction "${name}" can't be used: ${reason}.`);
    // One byte more than allowed shows that a file is too large. The stream closes the file by itself.
    const file = createReadStream(join(root, "instructions", `${name}.md`), { end: MAX_BYTES });
    const bytes = await buffer(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw unusable("it can't be read");
    });
    if (!bytes) continue;
    if (bytes.length > MAX_BYTES) throw unusable("it is larger than 64 KiB");
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    } catch {
      throw unusable("it isn't UTF-8");
    }
    // Other encodings can look like UTF-8 with these, and the database takes none.
    if (text.includes("\0")) throw unusable("it isn't UTF-8 text");
    if (text) texts.push(text);
  }
  return texts.join("\n\n") || undefined;
}
