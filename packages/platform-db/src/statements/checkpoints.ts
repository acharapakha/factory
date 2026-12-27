import * as C from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export const appendCheckpoint = declare<[string, string, string, number, string], boolean>(
  "callback",
  `insert into public.agent_checkpoints
   select $1,$2,$3,$4,n+1,$5,clock_timestamp()
   from (select coalesce(max(number),0) as n from public.agent_checkpoints where run_id=$2) prior
   where n<40 returning true`,
  () => true,
);

export const visits = declare<[string], { traversalId: string; startedAt: string; endedAt: string | null }>(
  "callback",
  `select traversal_id,queued_at,released_at from public.stage_turns where item_id=$1 order by sequence`,
  ({ traversal_id: traversalId, queued_at: start, released_at: end }) => {
    if (!C.validateId(traversalId) || !(start instanceof Date) || !(end === null || end instanceof Date))
      throw new Error("Invalid stage visit");
    return { traversalId, startedAt: start.toISOString(), endedAt: end?.toISOString() ?? null };
  },
);

type Checkpoint = C.WorkPath["passes"][number]["checkpoints"][number];
export const checkpoints = declare<[string], { traversalId: string; checkpoint: Checkpoint }>(
  "callback",
  `select r.traversal_id,c.run_id,c.logical_turn_seq,c.number,c.step,c.recorded_at
   from public.runs r join public.agent_checkpoints c using(project_id,run_id)
   where r.item_id=$1 order by recorded_at,run_id,number`,
  (row) => {
    const { traversal_id: traversalId, run_id: runId, number, step, recorded_at: time } = row;
    const logicalTurnSeq = counter(row.logical_turn_seq);
    const recordedAt = time instanceof Date && time.toISOString();
    if (
      !C.validateId(traversalId) ||
      !C.validateRunId(runId) ||
      !C.validateTurnSeq(logicalTurnSeq) ||
      typeof number !== "number" ||
      !C.validateInstant(recordedAt) ||
      !C.validateCheckpointInput(step)
    )
      throw new Error("Invalid stored checkpoint");
    return { traversalId, checkpoint: { runId, logicalTurnSeq, number, recordedAt, step } };
  },
);
