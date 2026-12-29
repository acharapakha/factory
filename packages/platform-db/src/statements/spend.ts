import {
  type ItemId,
  type SettingsValues,
  validateId,
  validateItemId,
  validateSettingsPatchForProject,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";
import { type AttemptUsage, attemptRows, decodeAttempt, itemAttempts, itemAttemptUsage } from "./runs.ts";

interface SpendStart {
  itemId: ItemId;
  workType: string | null;
  ticket: { connectorId: string; sourceObjectId: string; ticketIdentifier: string; tryNumber: number } | null;
  settings: { cap: SettingsValues["spend.hard_cap"]; warnThresholds: number[]; softTokenBudget?: number } | null;
}

// A start can precede its item projection. An item without a ticket still belongs to the project.
// Group tickets newest first, keeping try order within each. Unlinked items start at their first transition.
// Before the first decision use the latest resolved settings. Revisions alone only order one machine.
export const spendStarts = declare<[], SpendStart>(
  "callback",
  `with starts as (
   select project_id,item_id,intake_id,connector_id,source_object_id,try_number,ticket->>'identifier' as identifier,work_type,
     max(received_at) over (partition by connector_id,source_object_id) as latest_start
   from public.intakes where try_number is not null
 ), last_decision as (
   select distinct on (r.project_id,r.item_id) r.project_id,r.item_id,m.snapshot_id
   from public.turn_meter m join public.runs r using(project_id,run_id)
   order by r.project_id,r.item_id,m.decided_at desc,m.run_id,m.logical_turn_seq desc,m.generation desc
 )
 select item_id,coalesce(i.work_type,s.work_type) as work_type,connector_id,source_object_id,try_number,identifier,
   v.snapshot#>'{values,spend.hard_cap}' as cap,v.snapshot#>'{values,spend.warn_thresholds}' as thresholds,
   o.preconditions#>'{start,workTypeEntry}' as entry
 from starts s full join public.items_projection i using(project_id,item_id)
 left join last_decision d using(project_id,item_id)
 left join public.outbox o on o.project_id=s.project_id and o.target_ref=s.item_id and o.dedupe_key=s.intake_id
   and o.kind=1 and o.contract='urn:factory:pipeline:BoundIntakeSignal:1'
 left join public.activity_results a on s.item_id is null and a.operation='pipeline.recordTransition.v1'
   and a.result->>'itemId'=i.item_id and a.result->>'revision'='1'
 left join public.settings_snapshots v on v.snapshot_id=coalesce(d.snapshot_id,(
   select snapshot_id from public.settings_snapshots
   order by (snapshot->>'resolvedAt')::timestamptz desc,revision desc,snapshot_id limit 1))
 order by latest_start desc nulls last,(a.result->>'recordedAt')::timestamptz desc nulls last,
   connector_id,source_object_id,try_number,item_id`,
  (row) => {
    const {
      item_id: itemId,
      work_type: workType,
      connector_id: connectorId,
      source_object_id: sourceObjectId,
      identifier: ticketIdentifier,
      try_number: tryNumber,
    } = row;
    if (!validateItemId(itemId) || (workType !== null && !validateId(workType))) throw new Error("Invalid spend item");
    let ticket = null;
    if (tryNumber !== null) {
      if (
        !validateId(connectorId) ||
        !validateId(sourceObjectId) ||
        !validateId(ticketIdentifier) ||
        typeof tryNumber !== "number" ||
        !Number.isSafeInteger(tryNumber) ||
        tryNumber < 1
      )
        throw new Error("Invalid spend ticket");
      ticket = { connectorId, sourceObjectId, ticketIdentifier, tryNumber };
    }
    const patch: unknown = { "spend.hard_cap": row.cap, "spend.warn_thresholds": row.thresholds };
    if ((row.cap == null) !== (row.thresholds == null) || !validateSettingsPatchForProject(patch))
      throw new Error("Invalid spend settings");
    const cap = patch["spend.hard_cap"];
    const warnThresholds = patch["spend.warn_thresholds"];
    const entry = row.entry;
    if (entry != null) {
      if (!validateWorkTypePackEntry(entry) || entry.definition.typeId !== workType)
        throw new Error("The item's stored work type is invalid.");
      if (!cap || cap.variant === "off") {
        const { softTokenBudget, warnPercent } = entry.defaultBudget;
        return {
          itemId,
          workType,
          ticket,
          settings: {
            cap: { variant: "off" },
            softTokenBudget,
            warnThresholds: warnPercent.map((percent) => percent / 100),
          },
        };
      }
    }
    return { itemId, workType, ticket, settings: cap && warnThresholds ? { cap, warnThresholds } : null };
  },
);

interface SpendAttempt extends Omit<AttemptUsage, "receivedAt"> {
  itemId: ItemId;
  decidedAt: string | null;
  receivedAt: string | null;
  pending: boolean;
}

// A refusal or a proven non-launch creates no gap. Never discard an actual report.
export const spendRows = `select a.*,m.decided_at,
   a.new_input_tokens is null and a.reserved and f.generation=a.generation and f.attempt_id is not null
   and not f.terminal and f.run_state->>'tag' not in ('completed','cancelled','failed','superseded')
   and i.status not in ('delivered','failed','closed','cancelled')
   and coalesce(i.route->-1->>'traversalId'=a.traversal_id,true) as pending
 from (${attemptRows}) a
 join public.run_fences f using(project_id,run_id)
 join public.items_projection i using(project_id,item_id)
 left join public.turn_meter m on (m.project_id,m.run_id,m.generation,m.logical_turn_seq)=
   (a.project_id,a.run_id,a.generation,a.logical_turn_seq)
 where a.new_input_tokens is not null
   or (m.decision is null and a.abandon_reason is distinct from 'nothing_presented')
   or (m.decision='allow' and m.not_launched is not true)`;

export const itemSpendAttempts: typeof itemAttemptUsage = declare(
  "callback",
  itemAttempts(spendRows),
  itemAttemptUsage.decode,
);

export const spendAttempts = declare<[], SpendAttempt>(
  "callback",
  `${spendRows} order by a.item_id,a.run_id,a.logical_turn_seq,a.generation`,
  (row) => {
    const { item_id: itemId, decided_at: decidedAt, pending } = row;
    if (!validateItemId(itemId) || (decidedAt !== null && !(decidedAt instanceof Date)) || typeof pending !== "boolean")
      throw new Error("Invalid spend attempt");
    const { receivedAt, ...attempt } = decodeAttempt(row);
    return {
      ...attempt,
      itemId,
      decidedAt: decidedAt?.toISOString() ?? null,
      receivedAt: receivedAt?.toISOString() ?? null,
      pending,
    };
  },
);
