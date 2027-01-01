import { type SettingsValues, validateId, validateSettingsPatchForProject } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";
import { type AttemptUsage, decodeAttempt } from "./runs.ts";
import { spendRows } from "./spend.ts";

export type Decision = "allow" | "spend_limit" | "spend_unknown";
export interface Proposal {
  provider: string;
  model: string;
  cap: SettingsValues["spend.hard_cap"] | null;
}

interface Admission extends Proposal {
  previous: Decision | null;
  snapshotId: string | null;
  revision: string;
  digest: string;
}

// A turn can use newer settings than its assembly. The model stays pinned to the attempt's session.
export const admission = declare<[string, number, string, number, string], Admission>(
  "callback",
  `select a.assembly->>'provider' as provider,v.launch_content->>'model' as model,
   s.snapshot#>'{values,spend.hard_cap}' as cap,s.revision,'sha256:'||encode(s.snapshot_hash,'hex') as digest,
   m.decision,m.snapshot_id
 from public.assembly_results ar
 join public.session_assemblies a using(project_id,session_id)
 join public.visible_launch_content v using(project_id,session_id)
 join public.settings_snapshots s on s.project_id=ar.project_id and s.machine_id=a.assembly->>'machineId'
 left join public.turn_meter m on (m.project_id,m.run_id,m.generation,m.logical_turn_seq)=
   (ar.project_id,ar.run_id,ar.generation,$4)
 where ar.run_id=$1 and ar.generation=$2 and ar.attempt_id=$3 and s.snapshot_id=$5`,
  ({ provider, model, cap, revision, digest, decision, snapshot_id: snapshotId }) => {
    if (
      !validateId(provider) ||
      typeof model !== "string" ||
      typeof revision !== "string" ||
      typeof digest !== "string" ||
      (snapshotId !== null && !validateId(snapshotId)) ||
      (decision !== null && decision !== "allow" && decision !== "spend_limit" && decision !== "spend_unknown")
    )
      throw new Error("Invalid turn admission");
    const patch: unknown = { "spend.hard_cap": cap };
    return {
      provider,
      model,
      cap: validateSettingsPatchForProject(patch) ? (patch["spend.hard_cap"] ?? null) : null,
      revision,
      digest,
      previous: decision,
      snapshotId,
    };
  },
);

/** The settings that the live turn was admitted under. A turn without a spending limit was never metered. */
export const admittedUnder = declare<[string, number, number], string>(
  "callback",
  "select snapshot_id from public.turn_meter where run_id=$1 and generation=$2 and logical_turn_seq=$3",
  ({ snapshot_id: snapshotId }) => {
    if (!validateId(snapshotId)) throw new Error("Invalid turn admission");
    return snapshotId;
  },
);

// Concurrent reservations have not spent yet. Once admitted, a missing report stays a gap
// until there is proof of non-launch. A real report always counts, even before metering.
export const earlierUsage = declare<[string], AttemptUsage>(
  "callback",
  `select * from (${spendRows}) a where item_id=$1 and (decided_at is not null or not pending)`,
  decodeAttempt,
);

export const saveDecision = declare<[string, string, number, string, number, string, Decision], void>(
  "callback",
  `insert into public.turn_meter
   (project_id,run_id,generation,attempt_id,logical_turn_seq,snapshot_id,decision,decided_at)
 values ($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
  () => {},
);
