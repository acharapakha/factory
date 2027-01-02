import {
  type ItemManifest,
  type RuntimeManifest,
  type StageRuntime,
  validateId,
  validateItemManifest,
  validateRuntimeManifest,
  validateStageRuntime,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { UNDELIVERED } from "./intakes.ts";
import { deliveries, retained } from "./work.ts";

export const active = declare<[], { releaseId: string; revision: number }>(
  "callback",
  "select release_id,revision from public.active_release",
  (row) => {
    if (!validateId(row.release_id)) throw new Error("Invalid active release");
    return { releaseId: row.release_id, revision: counter(row.revision) };
  },
);

/** Started tickets whose workflow still runs or is about to. */
export const OPEN_WORK = `select item_id,status,revision,null as intake_id
 from public.items_projection where status not in ('failed','closed','cancelled')
  or item_id in (${retained})
 union all select i.item_id,null,null,i.intake_id from public.intakes i
 where i.try_number is not null and i.record->>'disposition'<>'dismissed'
  and not exists(select from public.items_projection p where p.item_id=i.item_id)
  and not ${UNDELIVERED}`;
export const holdQuestions = declare<[string, number], void>(
  "private",
  `insert into public.question_holds (project_id,item_id,revision)
   select $1,item_id,$2 from (${OPEN_WORK}) work on conflict do nothing`,
  () => {},
);
/** Every open ticket stays in the place it began in. An earlier switch already holds the older ones. */
export const holdPlaces = declare<[string, number], void>(
  "private",
  `insert into public.place_holds (project_id,item_id,choice)
   select $1,item_id,$2 from (${OPEN_WORK}) work on conflict do nothing`,
  () => {},
);
export const questionsHeld = declare<[string], boolean>(
  "callback",
  "select from public.question_holds where item_id=$1",
  () => true,
);

export const openItemId = declare<[], string>(
  "private",
  `select item_id from (${OPEN_WORK}) work
 union all select target_ref from (${deliveries}) d where kind=1 limit 1`,
  (row) => {
    if (!validateId(row.item_id)) throw new Error("Invalid open item");
    return row.item_id;
  },
);
// An undelivered workflow message still needs its receiver, even without an item row.
export const hasOpenItem = declare<[], boolean>(
  "callback",
  `select where exists(${OPEN_WORK}) or exists(select from (${deliveries}) d where kind=1)`,
  () => true,
);

export const insertRelease = declare<[string, string, string, string, string, string], boolean>(
  "callback",
  "insert into public.runtime_releases values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true",
  () => true,
);

export const activate = declare<[string, string, number, string], void>(
  "callback",
  `insert into public.active_release values ($1,$2,$3,$4)
 on conflict (project_id) do update set release_id=excluded.release_id,revision=excluded.revision,updated_at=excluded.updated_at`,
  () => {},
);

interface Release {
  releaseId: string;
  manifest: RuntimeManifest;
  compatibilityEvidenceRef: string;
  reason: string | null;
}

export const release = declare<[string | null, string | null], Release>(
  "callback",
  `select release_id,manifest,compatibility_evidence_ref,reason from public.runtime_releases
   left join public.runtime_revocations using(project_id,release_id)
   where release_id=$1 or manifest_id=$2`,
  ({ release_id: releaseId, manifest, compatibility_evidence_ref: compatibilityEvidenceRef, reason }) => {
    if (
      !validateId(releaseId) ||
      !validateRuntimeManifest(manifest) ||
      !validateId(compatibilityEvidenceRef) ||
      (reason !== null && !validateId(reason))
    )
      throw new Error("Invalid runtime release");
    return { releaseId, manifest, compatibilityEvidenceRef, reason };
  },
);

export const revoke = declare<[string, string, string, string], void>(
  "callback",
  "insert into public.runtime_revocations values ($1,$2,$3,$4)",
  () => {},
);

export const item = declare<[string, string | null, string | null], { digest: string; manifest: ItemManifest }>(
  "callback",
  "select encode(request_digest,'hex') as digest,manifest from public.item_manifests where item_id=$1 or admission_id=$2 or manifest_id=$3",
  ({ digest, manifest }) => {
    if (typeof digest !== "string" || !validateItemManifest(manifest)) throw new Error("Invalid item manifest");
    return { digest, manifest };
  },
);

export const insertItem = declare<[string, string, string, string, string, string, string], boolean>(
  "callback",
  "insert into public.item_manifests values ($1,$2,$3,$4,decode($5,'hex'),$6,$7) on conflict do nothing returning true",
  () => true,
);

export const pin = declare<[string, string], { stageRuntimeRef: string; runtime: StageRuntime }>(
  "callback",
  "select stage_runtime_ref,runtime from public.stage_runtime_pins where item_id=$1 and traversal_id=$2",
  ({ stage_runtime_ref: stageRuntimeRef, runtime }) => {
    if (!validateId(stageRuntimeRef) || !validateStageRuntime(runtime)) throw new Error("Invalid stage runtime pin");
    return { stageRuntimeRef, runtime };
  },
);

export const insertPin = declare<[string, string, string, string, string, string], boolean>(
  "callback",
  "insert into public.stage_runtime_pins values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true",
  () => true,
);
