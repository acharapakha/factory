import {
  type ItemState,
  validateId,
  validateItemState,
  validateOperationState,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import type { Client } from "pg";
import { projectKind } from "./directory.ts";
import { verify } from "./runner.ts";
import type { Steps } from "./schema.ts";
import { counter } from "./statements/core.ts";
import { problems } from "./statements/relay.ts";
import { OPEN_WORK } from "./statements/releases.ts";

function id(value: unknown) {
  if (!validateId(value)) throw new Error("Invalid inventory identifier");
  return value;
}

const optionalId = (value: unknown) => (value === null ? null : id(value));

async function project(client: Client, projectId: string) {
  await client.query(`set local app.project_id=${client.escapeLiteral(projectId)}`);
  const scope = await client.query("select current_setting('app.project_id') as id");
  if (scope.rows[0]?.id !== projectId) throw new Error("Project scope unavailable");

  const intakes: { intakeId: string; itemId: string }[] = [];
  const items: { itemId: string; status: ItemState; revision: number }[] = [];
  for (const row of (await client.query(`${OPEN_WORK} order by item_id`)).rows) {
    const itemId = id(row.item_id);
    if (row.intake_id !== null) intakes.push({ intakeId: id(row.intake_id), itemId });
    else {
      if (!validateItemState(row.status)) throw new Error("Invalid item state");
      items.push({ itemId, status: row.status, revision: counter(row.revision) });
    }
  }

  // A run has a fence before it has an assembly linking it to an item.
  const runs = await client.query(`select f.run_id,r.item_id,f.revision,f.run_state->>'tag' as phase
    from public.run_fences f left join public.runs r using(project_id,run_id)
    where coalesce(f.run_state->>'tag','') not in ('completed','failed','superseded','cancelled')
    order by f.run_id`);
  // Include new starts and leased rows. The relay's problem list omits the first minute.
  const deliveries = await client.query(`select id,kind,state,target_ref,contract,failure_code,delivery_outcome
    from public.outbox where state in (1,3) order by id`);
  const turns = await client.query(`select run_id,assignment_id,logical_turn_seq,generation,attempt_id
    from public.turns where reserved order by assignment_id,logical_turn_seq`);
  const approvals = await client.query(`select approval_id,item_id,run_id,state from public.approvals
    where state in ('pending','approved') order by approval_id`);
  // An item can end before a call is settled. A verified step can still carry applied=unknown.
  const effects = await client.query(`select operation_id,proposal->'scope'->>'itemId' as item_id,state
    from public.operations o where state in ('in_progress','needs_owner','compensating')
    or exists(select from public.steps s where s.operation_id=o.operation_id
      and (s.receipt->>'tag' in ('dispatching','observed','uncertain','reconciling','needs_owner')
        or (s.receipt->>'applied'='unknown' and s.receipt->>'tag'<>'verified')))
    or exists(select from public.step_invocations i where i.operation_id=o.operation_id and i.state='reserved')
    order by operation_id`);

  return {
    projectId,
    intakes,
    items,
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
      if (!validateOperationState(r.state)) throw new Error("Invalid operation state");
      return { operationId: id(r.operation_id), itemId: optionalId(r.item_id), state: r.state };
    }),
  };
}

/** A failed scope must never look empty. Keep only whole projects from the same read-only snapshot. */
export async function inventory(steps: Steps, config: Parameters<typeof verify>[1]) {
  const projects: Awaited<ReturnType<typeof project>>[] = [];
  let ids: string[] | undefined;
  const outcome = await verify(steps, config, async (client) => {
    const directory = await client.query("select id from public.projects where kind<>$1 order by id", [
      projectKind.instance,
    ]);
    ids = directory.rows.map((row) => {
      if (!validateProjectId(row.id)) throw new Error("Invalid project");
      return row.id;
    });
    for (const projectId of ids) projects.push(await project(client, projectId));
  });
  if (outcome === "ready") return { state: "complete" as const, projects };
  if (!ids) return outcome;
  return { state: "incomplete" as const, projects, unread: ids.slice(projects.length) };
}
