import { createReadStream } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { decodeInstruction, MAX_INSTRUCTION_BYTES, ROLES, STAGES } from "./store.ts";

export { acceptedOwn, acceptOwn, type ConnectorKind, findOwnConnector } from "./accept.ts";
export { loadOwnConnectors } from "./connectors.ts";
export {
  addOwn,
  type ListedOwn,
  listOwn,
  type OwnCommit,
  type OwnEntry,
  type OwnFile,
  type OwnKind,
  type OwnSnapshot,
  ownSnapshot,
  ownSuggestionFile,
  undoOwn,
  withGit,
} from "./store.ts";

export { findOwnTool, readOwnToolText, runOwnTool } from "./tools.ts";

/**
 * The user's own instructions for a run of this role and stage, from `instructions/` in `root`. Undefined when there are
 * none. A file that is there but can't be used throws, and the message names no folder.
 */
export async function readOwnText(root: string, { roleId, stageId }: { roleId: string; stageId: string }) {
  const names = ["all", ...ROLES.filter((name) => name === roleId), ...STAGES.filter((name) => name === stageId)];
  const texts: string[] = [];
  for (const name of names) {
    // One byte more than allowed shows that a file is too large. The stream closes the file by itself.
    const file = createReadStream(join(root, "instructions", `${name}.md`), { end: MAX_INSTRUCTION_BYTES });
    const bytes = await buffer(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw new Error(`Own instruction "${name}" can't be used: it can't be read.`);
    });
    if (!bytes) continue;
    const text = decodeInstruction(name, bytes);
    if (text) texts.push(text);
  }
  return texts.join("\n\n") || undefined;
}

export { loadOwnWorkTypes } from "./work-types.ts";
