import type { ChangeSummary } from "@acharapakha/factory-contracts";
import type { JoinRecord } from "./join.ts";

export const MAX_CONFLICT_FINDING_BYTES = 16_384;

/**
 * The finding for the writer, or null when the join wasn't refused for a clash with known files. `headRevision` is the
 * commit of the change and `baseRevision` the new one of the target branch. It is JSON text, because the file names
 * come from outside: they stay quoted values. A long list keeps the first files that fit.
 */
export function conflictFinding(
  { result, files }: Pick<JoinRecord, "result" | "files">,
  { headRevision, baseRevision }: Pick<ChangeSummary, "headRevision" | "baseRevision">,
): string | null {
  // `clashReason` puts nothing or a colon after the code.
  if (result.variant !== "refused" || result.reason.split(":", 1)[0] !== "base_clash" || !files?.length) return null;
  const names = [...new Set(files)].sort();
  const text = (kept: number, omittedFiles = names.length - kept) =>
    JSON.stringify({ headRevision, baseRevision, files: names.slice(0, kept), omittedFiles });
  let kept = 0;
  let listBytes = 0;
  for (const [index, name] of names.entries()) {
    listBytes += Buffer.byteLength(JSON.stringify(name)) + (index ? 1 : 0);
    if (listBytes > MAX_CONFLICT_FINDING_BYTES) break;
    // The text without the names, with the count that goes with a list of this length.
    const restBytes = Buffer.byteLength(text(0, names.length - index - 1));
    if (restBytes + listBytes <= MAX_CONFLICT_FINDING_BYTES) kept = index + 1;
  }
  return text(kept);
}
