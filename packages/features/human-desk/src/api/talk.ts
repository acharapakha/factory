import { type ItemId, validateWriterConversation, type WriterConversation } from "@acharapakha/factory-contracts";
import { type ProjectContext, readConversation } from "@acharapakha/factory-platform-db";

/** Only posted words belong on the wire. An answer cites the choice, never the writer's words as the owner's. */
export async function writerConversation(context: ProjectContext, itemId: ItemId) {
  const thread = await readConversation(context, itemId);
  if (!thread) return undefined;
  let bytes = 0;
  const entries = thread.entries.map((entry): WriterConversation["entries"][number] => {
    const { id, runId, sequence, text } = entry;
    const common = { id, runId, sequence };
    if (entry.kind === "answer")
      return { ...common, variant: entry.kind, askId: entry.askId, optionId: entry.optionId, state: entry.state };
    bytes += Buffer.byteLength(text);
    if (entry.kind === "remark") return { ...common, variant: entry.kind, text, state: entry.state };
    const { options, revision, openedAt, waitUntil, state, answerId } = entry;
    for (const label of options) bytes += Buffer.byteLength(label);
    return {
      ...common,
      variant: entry.kind,
      text,
      options,
      revision,
      openedAt,
      waitUntil,
      state,
      ...(answerId && { answerId }),
    };
  });
  const result = { ...thread, entries };
  return bytes <= 65536 && validateWriterConversation(result) ? result : null;
}
