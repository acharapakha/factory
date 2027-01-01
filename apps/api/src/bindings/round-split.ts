import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { digest } from "@acharapakha/factory-contracts/digest";
import { areSplitParts, type HostQuestions } from "@acharapakha/factory-features/session/api";
import type { WorkSource, WorkSourceIssue, WorkSourceProbeQuery } from "@acharapakha/factory-ports/work-source";

type Parts = Parameters<NonNullable<HostQuestions["split"]>>[0]["parts"];
type Plan = { round: number; parts: Parts; confirmed?: true };
type Tracker = Pick<
  WorkSource,
  "listWorkflowStates" | "render" | "createIssue" | "probe" | "createBlockingRelation" | "createComment"
>;

/** An uncertain write can still arrive. During this interval only read the tracker. */
const ARRIVAL_MS = 5 * 60_000;
const running = new Map<string, Promise<unknown>>();

function absent(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function read(path: string) {
  return readFile(path, "utf8").catch((error: unknown) => {
    if (!absent(error)) throw error;
    return undefined;
  });
}

async function save(path: string, value: string) {
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  await writeFile(temp, value, { mode: 0o600, flush: true });
  await rename(temp, path);
}

function isPlan(value: unknown): value is Plan {
  return (
    typeof value === "object" &&
    value !== null &&
    "round" in value &&
    typeof value.round === "number" &&
    Number.isSafeInteger(value.round) &&
    value.round > 0 &&
    value.round % 3 === 0 &&
    "parts" in value &&
    areSplitParts(value.parts) &&
    (!("confirmed" in value) || value.confirmed === true)
  );
}

/** Keep an unfinished split attached to the item even when a new writer or round replaces the first one. */
export async function settleRoundSplit<T>(
  root: string,
  itemId: string,
  work: (pending: Plan | undefined, keep: (plan: Plan) => Promise<void>) => Promise<T>,
): Promise<T> {
  const path = join(root, digest(itemId).slice(7));
  const result = Promise.resolve(running.get(path))
    .catch(() => undefined)
    .then(async () => {
      const stored = await read(path);
      const pending: unknown = stored === undefined ? undefined : JSON.parse(stored);
      if (pending !== undefined && !isPlan(pending)) throw new Error("invalid saved round split");
      return work(pending, async (plan) => {
        await mkdir(root, { recursive: true, mode: 0o700 });
        await save(path, JSON.stringify(plan));
      });
    });
  running.set(path, result);
  try {
    return await result;
  } finally {
    if (running.get(path) === result) running.delete(path);
  }
}

export async function publishRoundSplit(
  tracker: Tracker,
  root: string,
  itemId: string,
  round: number,
  connectorInstanceId: string,
  parent: Pick<WorkSourceIssue, "id" | "identifier" | "teamId" | "projectId">,
  parts: Parts,
): Promise<boolean[]> {
  const { identifier, teamId, projectId } = parent;
  if (!/^[\w-]+$/.test(identifier)) return parts.map(() => false);
  const workspace = /^linear:agent:[\w-]+:([\w-]+)$/.exec(connectorInstanceId)?.[1];
  const parentLink = workspace ? `[${identifier}](https://linear.app/${workspace}/issue/${identifier})` : identifier;
  const roundKey = digest([itemId, round]).slice(7);
  const folder = join(root, roundKey);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const planPath = join(folder, "plan");
  const plan = digest(parts.map(({ title, text }) => [title, text]));
  const saved = await read(planPath);
  if (saved !== undefined && saved !== plan) return parts.map(() => false);
  if (saved === undefined) await save(planPath, plan);

  const states = await tracker.listWorkflowStates(teamId).catch(() => undefined);
  const stateId = states?.ok ? states.value.find(({ category }) => category === "backlog")?.id : undefined;

  async function reconcile(
    name: string,
    query: WorkSourceProbeQuery,
    dispatch: () => Promise<{ id: string } | { notSent?: true | undefined }>,
  ) {
    try {
      const confirmed = join(folder, `${name}.confirmed`);
      const receipt = await read(confirmed);
      if (receipt) return receipt;
      const sent = join(folder, `${name}.sent`);
      const before = await tracker.probe?.(query);
      if (!before?.ok) return undefined;
      let id: string | undefined;
      if (before.value.variant === "present_matching") {
        id = before.value.targetId;
      } else if (before.value.variant === "absent" && receipt === undefined) {
        const sentAt = await stat(sent).then(
          ({ mtimeMs }) => mtimeMs,
          (error: unknown) => {
            if (!absent(error)) throw error;
            return undefined;
          },
        );
        if (sentAt !== undefined && Date.now() - sentAt < ARRIVAL_MS) return undefined;
        await save(sent, "");
        const result = await dispatch().catch(() => ({}));
        if ("id" in result) {
          id = result.id;
        } else {
          if ("notSent" in result && result.notSent) await rm(sent, { force: true });
          const after = await tracker.probe?.(query);
          if (after?.ok && after.value.variant === "present_matching") id = after.value.targetId;
        }
      }
      if (id) await save(confirmed, id);
      return id;
    } catch {
      return undefined;
    }
  }

  const ids = await Promise.all(
    parts.map(({ title, text }, index) => {
      const markerKey = `split.${roundKey}.${index}`;
      return reconcile(String(index), { kind: "issue", teamId, markerKey }, async () => {
        if (!stateId) return { notSent: true };
        const rendered = tracker.render(
          { effectClass: "work_source_create_issue", targetRef: teamId },
          {
            kind: "create_issue",
            teamId,
            title,
            description: `Follow-up to ${parentLink}.\n\n${text}`,
            markerKey,
            stateId,
            ...(projectId !== undefined && { projectId }),
          },
          { untrusted: true, sensitive: false },
        );
        if (!rendered.ok) return { notSent: true };
        const result = await tracker.createIssue({ rendered: rendered.value });
        return result.ok ? { id: result.value.issueId } : { notSent: result.error.notSent };
      });
    }),
  );
  const confirmed = await Promise.all(
    ids.map(async (relatedIssueId, index) => {
      const issueId = index === 0 ? parent.id : ids[index - 1];
      if (!relatedIssueId || !issueId) return false;
      return Boolean(
        await reconcile(`edge-${index}`, { kind: "blocking_relation", issueId, relatedIssueId }, async () => {
          const result = await tracker.createBlockingRelation({ issueId, relatedIssueId });
          return result.ok ? { id: result.value.relationId } : { notSent: result.error.notSent };
        }),
      );
    }),
  );
  const missing = parts.filter((_, index) => !confirmed[index]).map(({ title }) => title);
  const notice = join(folder, "reported-missing");
  if (tracker.createComment && (missing.length || (await read(notice)) !== undefined)) {
    const markerKey = `split.${roundKey}.notice.${digest(missing).slice(7, 23)}`;
    const body = missing.length
      ? [
          "The factory could not confirm these follow-ups or their dependencies. Resume this ticket to check again.",
          ...missing.map((title) => `- ${title.replace(/[\\`*_{}[\]()<>#!|~@]/g, "\\$&")}`),
        ].join("\n")
      : "The factory confirmed all follow-up tickets and their dependencies.";
    const rendered = tracker.render(
      { effectClass: "work_source_comment", targetRef: parent.id },
      { kind: "comment", issueId: parent.id, markerKey, body },
      { untrusted: true, sensitive: false },
    );
    if (rendered.ok) {
      if (missing.length) await save(notice, "");
      await reconcile(markerKey, { kind: "comment", issueId: parent.id, markerKey }, async () => {
        const result = await tracker.createComment?.({ rendered: rendered.value });
        return result?.ok ? { id: result.value.commentId } : { notSent: result?.error.notSent };
      });
    }
  }
  return confirmed;
}
