import { expect, it } from "bun:test";
import { validateItemId, validateProjectId } from "@acharapakha/factory-contracts";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import { readItem, recordItemTransition } from "../src/index.ts";

type Request = Parameters<typeof recordItemTransition>[1];

// Why: the reason belongs to one standstill. A later pause of the owner must not show it again.
it("keeps the reason of a standstill until the item is resumed", async () => {
  const projectId = "9fc052c5-e856-44c8-956c-934033361f4d";
  const itemId = "refused";
  if (!validateProjectId(projectId) || !validateItemId(itemId)) return expect.unreachable();
  const item = { projectId, itemId, workflowId: `wi/${itemId}` };
  const { context, owner, actor } = await new ItemStartStore(projectId).open({ verifiedOwnerChannel: true });
  const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
  const causation = { variant: "root", correlationId: "start" } as const;
  let revision = 0;
  let fromState: Request["fromState"] = "received";
  async function move(toState: Request["toState"], reasonRef?: string) {
    // Only a command of the owner can resume.
    const source = fromState === "paused" ? { commandKey: "00000000-0000-4000-8000-000000000001" } : { causation };
    const eventId = `event-${revision + 1}`;
    await recordItemTransition(
      context,
      {
        ...item,
        effectSeq: revision + 1,
        fromState,
        toState,
        ...source,
        ...(reasonRef && { reasonRef }),
      },
      { expectedRevision: revision, workType: "reviewed" },
      {
        eventId,
        contexts: [{ kind: "item", id: itemId }],
        labels,
        provenance: {
          provenanceId: eventId,
          sourceKind: "factory_control",
          producer: actor,
          parentRefs: [],
          observedAt: "2026-12-30T08:00:00.000Z",
          labels,
        },
        servingBuild: "test",
        causation,
      },
    );
    revision += 1;
    fromState = toState;
    return (await readItem(owner, itemId))?.endReason ?? null;
  }
  await move("running");
  expect(await move("paused", "task_text_unsafe")).toBe("task_text_unsafe");
  expect(await move("running")).toBeNull();
  expect(await move("paused")).toBeNull();
});
