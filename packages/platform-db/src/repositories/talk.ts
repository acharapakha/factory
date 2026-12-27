import type { ItemId } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { sequence } from "../statements/channel.ts";
import { item } from "../statements/items.ts";
import { remarks, writer } from "../statements/remarks.ts";
import { questions } from "../statements/talk.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

/** Read on one snapshot or under the publication lock. Other channel traffic also advances the sequence. */
export async function thread(tx: Tx, itemId: string, actorId: string) {
  const [reviewedThrough] = await tx.query(sequence, itemId);
  if (reviewedThrough === undefined) throw new Error("Missing message sequence");
  const owner = await tx.query(remarks, itemId);
  const posted = await tx.query(questions, itemId);
  for (const question of posted) {
    if (question.respondentId !== actorId) invalid("Wrong respondent");
    if (question.answerId !== null && !owner.some((r) => r.id === question.answerId && r.sequence > question.sequence))
      throw new Error("Missing answer");
  }
  const entries = [...owner, ...posted].sort((a, b) => a.sequence - b.sequence);
  let previous = 0;
  for (const entry of entries) {
    if (entry.sequence <= previous || entry.sequence > reviewedThrough)
      throw new Error("Invalid conversation sequence");
    previous = entry.sequence;
  }
  return { entries, reviewedThrough, revision: String(reviewedThrough) };
}

export function readConversation(ctx: ProjectContext, itemId: ItemId) {
  const { actor, owner, ownerChannel, chatOf, snapshot } = repository(ctx);
  const reader = owner && ownerChannel ? actor : chatOf;
  if (!reader) invalid("Owner login required");
  return snapshot(async (tx) => {
    if (!(await tx.query(item, itemId))[0]) return undefined;
    const writers = await tx.query(writer, itemId);
    return {
      itemId,
      pipelineId: itemId,
      ...(writers.length === 1 && writers[0] && { runId: writers[0].runId }),
      ...(await thread(tx, itemId, reader.actorId)),
    };
  });
}

// Keep one place and enough bytes for the longest choice while the owner is deciding.
export function fitsRemark({ entries }: Awaited<ReturnType<typeof thread>>, text: string) {
  let count = entries.length + 1;
  let bytes = Buffer.byteLength(text);
  for (const entry of entries) {
    bytes += Buffer.byteLength(entry.text);
    if (entry.kind !== "question") continue;
    const sizes = entry.options.map((label) => Buffer.byteLength(label));
    for (const size of sizes) bytes += size;
    if (entry.state === "open") {
      count++;
      bytes += Math.max(0, ...sizes);
    }
  }
  return count <= 32 && bytes <= 65536;
}
