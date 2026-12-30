import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import type { WorkSource, WorkSourceIssue } from "@acharapakha/factory-ports/work-source";

type Parts = Parameters<NonNullable<HostQuestions["split"]>>[0]["parts"];

/** A write that was sent before the API stopped can still arrive for a while. Until then it is only looked for. */
const ARRIVAL_MS = 5 * 60_000;

/** A runner can ask again while its earlier question is still at work. */
const running = new Map<string, Promise<boolean>>();

export async function publishRoundSplit(
  tracker: Pick<WorkSource, "listWorkflowStates" | "render" | "createIssue" | "probe">,
  root: string,
  itemId: string,
  round: number,
  connectorInstanceId: string,
  parent: Pick<WorkSourceIssue, "identifier" | "teamId" | "projectId">,
  parts: Parts,
): Promise<boolean[]> {
  const { identifier, teamId, projectId } = parent;
  if (!/^[\w-]+$/.test(identifier)) return parts.map(() => false);
  const workspace = /^linear:agent:[\w-]+:([\w-]+)$/.exec(connectorInstanceId)?.[1];
  const parentLink = workspace ? `[${identifier}](https://linear.app/${workspace}/issue/${identifier})` : identifier;
  const roundKey = digest([itemId, round]).slice(7);
  const folderPath = join(root, roundKey);
  await mkdir(folderPath, { recursive: true, mode: 0o700 });
  const planPath = join(folderPath, "plan");
  const plan = digest(parts.map(({ title, text }) => [title, text]));
  try {
    const file = await open(planPath, "wx", 0o600);
    try {
      await file.writeFile(plan);
      await file.sync();
    } finally {
      await file.close();
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    if ((await readFile(planPath, "utf8")) !== plan) return parts.map(() => false);
  }
  const states = await tracker.listWorkflowStates(teamId).catch(() => undefined);
  const stateId = states?.ok ? states.value.find(({ category }) => category === "backlog")?.id : undefined;

  return Promise.all(
    parts.map(({ title, text }, index) => {
      const markerKey = `split.${roundKey}.${index}`;
      const confirmed = join(folderPath, `${index}.confirmed`);
      const sent = join(folderPath, `${index}.sent`);
      async function create() {
        try {
          if (
            await stat(confirmed).then(
              () => true,
              () => false,
            )
          )
            return true;
          if (!stateId) return false;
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
          if (!rendered.ok) return false;

          const sentAt = await stat(sent).then(
            ({ mtimeMs }) => mtimeMs,
            (error: unknown) => {
              if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
              throw error;
            },
          );
          if (sentAt !== undefined && Date.now() - sentAt < ARRIVAL_MS) {
            const found = await tracker.probe?.({ kind: "issue", teamId, markerKey });
            if (!found?.ok || found.value.variant !== "present_matching") return false;
          } else {
            await writeFile(sent, "", { mode: 0o600 });
            // The publisher looks for the marker first, so after an interruption it finds the ticket or creates it.
            const result = await tracker.createIssue({ rendered: rendered.value });
            if (!result.ok) return false;
          }
          await writeFile(confirmed, "", { mode: 0o600 });
          return true;
        } catch {
          return false;
        }
      }
      const run = running.get(confirmed) ?? create().finally(() => running.delete(confirmed));
      running.set(confirmed, run);
      return run;
    }),
  );
}
