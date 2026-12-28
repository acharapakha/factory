import { type ItemState, validateId, validateItemState, validateOperationState } from "@acharapakha/factory-contracts";
import type { Client } from "pg";
import { lifecycle } from "./directory.ts";
import { verify } from "./runner.ts";
import type { Steps } from "./schema.ts";
import { installedPool } from "./statements/capacity.ts";
import { counter } from "./statements/core.ts";
import * as sql from "./statements/projects.ts";
import { problems } from "./statements/relay.ts";

function id(value: unknown) {
  if (!validateId(value)) throw new Error("Invalid inventory identifier");
  return value;
}

const optionalId = (value: unknown) => (value === null ? null : id(value));

async function scopeProject(client: Client, projectId: string) {
  await client.query(`set local app.project_id=${client.escapeLiteral(projectId)}`);
  const scope = await client.query("select current_setting('app.project_id') as id");
  if (scope.rows[0]?.id !== projectId) throw new Error("Project scope unavailable");
}

async function readProject(client: Client, projectId: string, archived: boolean) {
  // Permanent history needs no relay or workflow inspection, even on a later build with different decoders.
  if (archived) {
    const empty = { rows: [] };
    return {
      work: empty,
      ended: empty,
      steps: empty,
      runs: empty,
      deliveries: empty,
      turns: empty,
      approvals: empty,
      effects: empty,
    };
  }
  await scopeProject(client, projectId);

  const work = await client.query(`${sql.OPEN_WORK} order by item_id`);
  // Temporal can still be finishing a workflow after its last database write.
  const ended = await client.query(`select item_id as id, true as item from public.items_projection
    where status in ('failed','closed','cancelled')
    union all select run_id, false from public.run_fences where run_state->>'tag' in ${sql.endedPhases}
    order by id`);
  const steps = await client.query(`${sql.humanSteps} order by step_id`);
  const runs = await client.query(`${sql.runs} order by f.run_id`);
  const deliveries = await client.query(`${sql.deliveries} order by id`);
  const turns = await client.query(`${sql.turns} order by assignment_id,logical_turn_seq`);
  const approvals = await client.query(`${sql.approvals} order by approval_id`);
  const effects = await client.query(`${sql.effects} order by operation_id`);
  return { work, ended, steps, runs, deliveries, turns, approvals, effects };
}

function project(projectId: string, entry: Record<string, unknown>, data: Awaited<ReturnType<typeof readProject>>) {
  const { work, ended, steps, runs, deliveries, turns, approvals, effects } = data;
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
    stepIds: steps.rows.filter((r) => !r.ended).map((r) => id(r.step_id)),
    endedStepIds: steps.rows.filter((r) => r.ended).map((r) => id(r.step_id)),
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

/** Project identities are in the original directory, even before a candidate build expands the schema. */
export async function directory(steps: Steps, config: Parameters<typeof verify>[1]) {
  const projects: { projectId: string; lifecycle: string; places?: number }[] = [];
  const outcome = await verify(steps, config, {
    candidate: true,
    async inspect(client) {
      const pools = (await client.query("select to_regclass('public.capacity_pools') as pools")).rows[0]?.pools;
      for (const row of (await client.query(sql.projectEntries.text)).rows) {
        const { standard, tag } = sql.projectRow.decode(row);
        if (!standard) continue;
        const projectId = sql.projectEntries.decode(row);
        if (pools) await scopeProject(client, projectId);
        const pool = pools ? (await client.query(installedPool.text)).rows.map(installedPool.decode)[0] : undefined;
        projects.push({ projectId, lifecycle: tag, ...(pool?.poolId === "main" && { places: pool.totalSlots }) });
      }
    },
  });
  return outcome === "ready" || outcome === "expand" ? { state: outcome, projects } : outcome;
}

/** A failed scope must never look empty. Keep only whole projects from the same read-only snapshot. */
export async function inventory(steps: Steps, config: Parameters<typeof verify>[1]) {
  const projects: ReturnType<typeof project>[] = [];
  const unread: { projectId: string; reason: "read_failed" | "invalid_row" }[] = [];
  let entries: { projectId: string; row: Record<string, unknown> }[] | undefined;
  const read = async (client: Client) => {
    const directory = await client.query(sql.projectEntries.text);
    entries = directory.rows.map((row) => ({ projectId: sql.projectEntries.decode(row), row }));
    for (const { projectId, row } of entries) {
      await client.query("savepoint project");
      let reason: "read_failed" | "invalid_row" = "read_failed";
      try {
        const data = await readProject(client, projectId, row.lifecycle === lifecycle.archived);
        reason = "invalid_row";
        projects.push(project(projectId, row, data));
      } catch {
        unread.push({ projectId, reason });
        await client.query("rollback to savepoint project");
      }
      await client.query("release savepoint project");
    }
  };
  const outcome = await verify(steps, config, { inspect: read });
  if (outcome === "ready" && !unread.length) return { state: "complete" as const, projects };
  if (!entries) return outcome;
  // A lost connection can prevent even the rollback to the project's savepoint.
  for (const { projectId } of entries.slice(projects.length + unread.length))
    unread.push({ projectId, reason: "read_failed" });
  return { state: "incomplete" as const, projects, unread };
}
