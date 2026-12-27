import { type ItemState, validateId, validateItemState, validateOperationState } from "@acharapakha/factory-contracts";
import type { Client } from "pg";
import { verify } from "./runner.ts";
import type { Steps } from "./schema.ts";
import { counter } from "./statements/core.ts";
import * as sql from "./statements/projects.ts";
import { problems } from "./statements/relay.ts";
import { OPEN_WORK } from "./statements/releases.ts";

function id(value: unknown) {
  if (!validateId(value)) throw new Error("Invalid inventory identifier");
  return value;
}

const optionalId = (value: unknown) => (value === null ? null : id(value));

async function readProject(client: Client, projectId: string) {
  await client.query(`set local app.project_id=${client.escapeLiteral(projectId)}`);
  const scope = await client.query("select current_setting('app.project_id') as id");
  if (scope.rows[0]?.id !== projectId) throw new Error("Project scope unavailable");

  const work = await client.query(`${OPEN_WORK} order by item_id`);
  // Temporal can still be finishing a workflow after its last database write.
  const finalPhases = "('completed','failed','superseded','cancelled')";
  const ended = await client.query(`select item_id as id, true as item from public.items_projection
    where status in ('failed','closed','cancelled')
    union all select run_id, false from public.run_fences where run_state->>'tag' in ${finalPhases}
    order by id`);
  // A run has a fence before it has an assembly linking it to an item.
  // Temporal can still be finishing a workflow after its last database write.
  const ended = await client.query(`select item_id as id, true as item from public.items_projection
    where status in ('failed','closed','cancelled')
    union all select run_id, false from public.run_fences where run_state->>'tag' in ${sql.endedPhases}
    order by id`);
  const runs = await client.query(`select f.run_id,r.item_id,f.revision,f.run_state->>'tag' as phase
    from public.run_fences f left join public.runs r using(project_id,run_id)
    where coalesce(f.run_state->>'tag','') not in ${finalPhases}
    order by f.run_id`);
  // Include new starts and leased rows. The relay's problem list omits the first minute.
  const deliveries = await client.query(`select id,kind,state,target_ref,contract,failure_code,delivery_outcome
    from public.outbox where state<>2 order by id`);
  const turns = await client.query(`select run_id,assignment_id,logical_turn_seq,t.generation,t.attempt_id,
    f.run_state->>'tag' as phase
    from public.turns t join public.run_fences f using(project_id,run_id)
    where reserved order by assignment_id,logical_turn_seq`);
  const approvals = await client.query(`select approval_id,item_id,run_id,state from public.approvals
    where state not in ('denied','expired','voided','consumed') order by approval_id`);
  // An item can end before a call is settled. A verified step can still carry applied=unknown.
  const effects = await client.query(`select operation_id,proposal->'scope'->>'itemId' as item_id,state,
    coalesce(tags,'{}') as tags from public.operations o
    left join (
      select operation_id,array_agg(receipt->>'tag' order by ordinal) as tags from public.steps s
      where coalesce(receipt->>'tag','') not in ('proposed','authorized','denied','verified','abandoned')
        or (receipt->>'applied'='unknown' and receipt->>'tag'<>'verified')
        or exists(select from public.step_invocations i where i.operation_id=s.operation_id
          and i.step_id=s.step_id and i.state not in ('released','consumed'))
      group by operation_id
    ) pending using(operation_id)
    where state not in ('complete','refused','compensated','superseded_by_route','abandoned') or tags is not null
    order by operation_id`);
  return { work, ended, runs, deliveries, turns, approvals, effects };
}

function project(projectId: string, entry: Record<string, unknown>, data: Awaited<ReturnType<typeof readProject>>) {
  const { work, ended, runs, deliveries, turns, approvals, effects } = data;
  const intakes: { intakeId: string; itemId: string }[] = [];
  const items: { itemId: string; status: ItemState; revision: number }[] = [];
  for (const row of work.rows) {
    const itemId = id(row.item_id);
    if (row.intake_id !== null) intakes.push({ intakeId: id(row.intake_id), itemId });
    else {
      if (!validateItemState(row.status)) throw new Error("Invalid item state");
      items.push({ itemId, status: row.status, revision: counter(row.revision) });
    }
  }

  return {
    projectId,
    lifecycle: sql.projectRow.decode(entry).tag,
    intakes,
    items,
    endedItemIds: ended.rows.filter((r) => r.item).map((r) => id(r.id)),
    endedRunIds: ended.rows.filter((r) => !r.item).map((r) => id(r.id)),
    runs: runs.rows.map((r) => ({
      runId: id(r.run_id),
      itemId: optionalId(r.item_id),
      phase: id(r.phase),
      revision: counter(r.revision),
    })),
    deliveries: deliveries.rows.map((r) => {
      const { id, kind, state, code, outcome } = problems.decode(r);
      return { id, kind, state, code, outcome, target: optionalId(r.target_ref), contract: optionalId(r.contract) };
    }),
    turns: turns.rows.map((r) => ({
      runId: id(r.run_id),
      phase: id(r.phase),
      assignmentId: id(r.assignment_id),
      logicalTurnSeq: counter(r.logical_turn_seq),
      generation: counter(r.generation),
      attemptId: id(r.attempt_id),
    })),
    approvals: approvals.rows.map((r) => ({
      approvalId: id(r.approval_id),
      itemId: id(r.item_id),
      runId: optionalId(r.run_id),
      state: id(r.state),
    })),
    effects: effects.rows.map((r) => {
      if (!validateOperationState(r.state) || !Array.isArray(r.tags)) throw new Error("Invalid operation");
      return {
        operationId: id(r.operation_id),
        itemId: optionalId(r.item_id),
        state: r.state,
        stepTags: r.tags.map(optionalId),
      };
    }),
  };
}

/** A failed scope must never look empty. Keep only whole projects from the same read-only snapshot. */
export async function inventory(steps: Steps, config: Parameters<typeof verify>[1]) {
  const projects: ReturnType<typeof project>[] = [];
  const unread: { projectId: string; reason: "read_failed" | "invalid_row" }[] = [];
  let entries: { projectId: string; row: Record<string, unknown> }[] | undefined;
  const outcome = await verify(steps, config, async (client) => {
    const directory = await client.query(sql.projectEntries.text);
    entries = directory.rows.map((row) => ({ projectId: sql.projectEntries.decode(row), row }));
    for (const { projectId, row } of entries) {
      await client.query("savepoint project");
      let reason: "read_failed" | "invalid_row" = "read_failed";
      try {
        const data = await readProject(client, projectId);
        reason = "invalid_row";
        projects.push(project(projectId, row, data));
      } catch {
        unread.push({ projectId, reason });
        await client.query("rollback to savepoint project");
      }
      await client.query("release savepoint project");
    }
  });
  if (outcome === "ready" && !unread.length) return { state: "complete" as const, projects };
  if (!entries) return outcome;
  // A lost connection can prevent even the rollback to the project's savepoint.
  for (const { projectId } of entries.slice(projects.length + unread.length))
    unread.push({ projectId, reason: "read_failed" });
  return { state: "incomplete" as const, projects, unread };
}
