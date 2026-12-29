import { expect } from "bun:test";
import { validateTransitionRecordRequest } from "@acharapakha/factory-contracts";
import {
  type ProjectContext,
  type readItem,
  readLedger,
  type readStageOutputs,
  type recordItemTransition,
} from "../src/index.ts";

// Rebuild using the same paged reader available to a service. Never consult a projection during replay.
export async function rebuildFromLedger(ctx: ProjectContext) {
  type Item = NonNullable<Awaited<ReturnType<typeof readItem>>>;
  type Output = Awaited<ReturnType<typeof readStageOutputs>>[number];
  const items = new Map<string, Item>();
  const stages = new Map<string, Output[]>();
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  let after = 0;
  for (;;) {
    const rows = await readLedger(ctx, after, 2);
    if (!rows.length) break;
    for (const { body, eventId, position } of rows) {
      after = position;
      if (body.variant !== "fact" || body.factType !== "item.transition") continue;
      const request = body.data?.value;
      if (!validateTransitionRecordRequest(request)) expect.unreachable();
      const delta = JSON.parse(body.statement) as Parameters<typeof recordItemTransition>[2];
      const previous = items.get(request.itemId);
      const links = [...(previous?.links ?? []), ...(delta.links ?? [])];
      const parent = links.find((l) => l.kind === "spawned");
      const depth = parent ? Number(items.get(parent.sourceItemId)?.depth) + 1 : 0;
      const revision = (previous?.revision ?? 0) + 1;
      if (request.stageEvidence) {
        const { traversalId, outputs } = request.stageEvidence;
        const recorded = stages.get(request.itemId) ?? [];
        for (const output of outputs)
          recorded.push({ ...output, traversalId, headRevision: delta.headRevision ?? null });
        stages.set(request.itemId, recorded);
      }
      const route = previous?.route ?? [];
      const enter = delta.enter ?? request.enteredStage;
      if (enter) {
        const traversalSeq = (route.at(-1)?.traversalSeq ?? 0) + 1;
        const cut = route.findIndex((r) => r.stageId === enter.stageId);
        if (cut !== -1) route.length = cut;
        route.push({ ...enter, traversalSeq });
      }
      const edges = previous?.edges ?? [];
      if (delta.edge) {
        const edge = edges.find((e) => e.edgeId === delta.edge?.edgeId);
        if (edge) {
          edge.count++;
          edge.revision = revision;
          edge.cap = delta.edge.cap ?? null;
        } else edges.push({ edgeId: delta.edge.edgeId, cap: delta.edge.cap ?? null, count: 1, revision });
      }
      items.set(request.itemId, {
        status: request.toState,
        workType: delta.workType ?? previous?.workType ?? null,
        cohort: delta.cohort ?? previous?.cohort ?? { variant: "stable" },
        manifestId: delta.manifestId ?? previous?.manifestId ?? null,
        route,
        depth,
        revision,
        factRef: eventId,
        edges,
        links,
        endReason: request.reasonRef ?? previous?.endReason ?? null,
        ciWaitUntil: request.ciWaitUntil ?? null,
      });
    }
  }
  const rebuilt = new Map<string, { item: Item; outputs: Output[] }>();
  for (const [id, item] of items) {
    item.links.sort((a, b) => compare(a.sourceItemId, b.sourceItemId) || compare(a.kind, b.kind));
    item.edges.sort((a, b) => compare(a.edgeId, b.edgeId));
    const latest = new Map<string, Output>();
    for (const step of item.route)
      for (const output of stages.get(id) ?? [])
        if (output.traversalId === step.traversalId) latest.set(output.outputId, output);
    rebuilt.set(id, { item, outputs: [...latest.values()].sort((a, b) => compare(a.outputId, b.outputId)) });
  }
  return rebuilt;
}
