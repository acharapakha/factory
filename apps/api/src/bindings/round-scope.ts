import { link, mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { digest } from "@acharapakha/factory-contracts/digest";
import { isRoundScopeDecision } from "@acharapakha/factory-features/session/api";
import type { WorkSource, WorkSourceIssueRef, WorkSourceResult } from "@acharapakha/factory-ports/work-source";

type ScopeTracker = Pick<WorkSource, "render" | "createComment"> & {
  getIssue(ref: WorkSourceIssueRef): Promise<WorkSourceResult<{ id: string; description: string }>>;
};

const overrideHeading = "# Factory scope override";
const overrideHelp = `To revise this decision, add ${overrideHeading} as a heading at the end of the ticket description and copy the three sections below it with your changes.`;

const retryPublication = () =>
  new Error("Restore tracker access so the factory can retry posting the saved scope decision.");

function missing(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function readDecision(path: string): Promise<string | null | undefined> {
  const record = await readFile(path, "utf8").catch((error: unknown) => {
    if (missing(error)) return null;
    throw error;
  });
  if (record === null) return null;
  try {
    const decision: unknown = JSON.parse(record);
    if (isRoundScopeDecision(decision)) return decision;
  } catch {
    // Older claims could be empty after an interrupted publication.
  }
  return undefined;
}

async function linkOnce(from: string, to: string) {
  await link(from, to).catch((error: unknown) => {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  });
}

/** Install only complete records so a restarted turn can retry with the same text. */
async function claimScope(root: string, path: string, decision: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(root, ".scope-"));
  const file = join(temp, "decision");
  try {
    const record = await open(file, "wx", 0o600);
    try {
      await record.writeFile(JSON.stringify(decision));
      await record.sync();
    } finally {
      await record.close();
    }
    await linkOnce(file, path);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Save a single proposal before publishing it and keep the confirmed record in its original format. */
export async function ticketRoundScope(
  root: string,
  identity: readonly [itemId: string, connectorInstanceId: string, issueId: string],
  proposed: string | undefined,
  clean: (text: string) => Promise<boolean>,
  publisher: () => Promise<ScopeTracker | undefined>,
): Promise<string | null> {
  const [, , issueId] = identity;
  const key = digest(identity).slice(7);
  const markerKey = `round-scope.${key}`;
  const path = join(root, key);
  const pendingPath = join(root, `${key}.pending`);
  const saved = await readDecision(path);
  const pending = saved === null ? await readDecision(pendingPath) : null;
  const newClaim = saved === null && pending === null;
  if (newClaim && (!isRoundScopeDecision(proposed) || !(await clean(proposed)))) return null;

  const tracker = await publisher();
  const render = (decision: string) =>
    tracker?.render(
      { effectClass: "work_source_comment", targetRef: issueId },
      { kind: "comment", issueId, body: `${decision}\n\n${overrideHelp}`, markerKey },
      { untrusted: true, sensitive: false },
    );
  const proposal = newClaim && proposed !== undefined && tracker?.createComment ? render(proposed) : undefined;
  if (newClaim) {
    if (proposed === undefined || !proposal?.ok) return null;
    await claimScope(root, pendingPath, proposed);
  } else {
    const current = await currentScope(tracker, issueId, saved ?? null, clean);
    if (current) return current;
    if (saved === undefined || pending === undefined)
      throw new Error("Recover the missing scope text from the ticket comment or add a Factory scope override.");
  }

  const decision = pending ?? (await readDecision(pendingPath));
  if (!decision || !(await clean(decision))) throw new Error("Check the saved scope decision before publishing it.");
  const rendered = proposal && decision === proposed ? proposal : render(decision);
  if (!rendered?.ok || !tracker?.createComment) throw retryPublication();

  // The tracker looks for the same marker and body before sending a comment.
  const answer = await tracker.createComment({ rendered: rendered.value }).catch(() => {
    throw retryPublication();
  });
  if (!answer.ok || answer.value.issueId !== issueId) throw retryPublication();
  await linkOnce(pendingPath, path);
  return currentScope(tracker, issueId, decision, clean);
}

async function currentScope(
  tracker: ScopeTracker | undefined,
  issueId: string,
  saved: string | null,
  clean: (text: string) => Promise<boolean>,
) {
  const issue = await tracker?.getIssue({ kind: "id", id: issueId });
  if (!issue?.ok || issue.value.id !== issueId)
    throw new Error("Restore access to the tracker to read the current scope decision.");
  const parts = issue.value.description.replaceAll("\r\n", "\n").split(/^# Factory scope override[ \t]*$/m);
  if (parts.length === 1 && saved === null) return null;
  const current = parts.length === 1 ? saved : overrideText(parts[1] ?? "");
  if (parts.length > 2 || !isRoundScopeDecision(current) || !(await clean(current)))
    throw new Error("Check the scope override in the ticket description.");
  return current;
}

function overrideText(text: string): string {
  const trimmed = text.trim();
  const lastLine = trimmed.lastIndexOf("\n") + 1;
  // Linear can escape the trailing marker that it preserves when an editor changes the description.
  const tail = trimmed.slice(lastLine).replaceAll("\\", "");
  const marker = /^(?:<!-- factory:key=[A-Za-z0-9._:-]{1,128} -->|\[factory:key=[A-Za-z0-9._:-]{1,128}\])$/;
  return marker.test(tail) ? trimmed.slice(0, lastLine).trimEnd() : trimmed;
}
