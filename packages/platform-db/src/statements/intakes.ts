import {
  type IntakeRecord,
  type ItemId,
  type ItemState,
  type Labels,
  validateContract,
  validateId,
  validateIntakeRecord,
  validateItemId,
  validateItemState,
  validateLabels,
} from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

/** The ticket as it was read at the start. Its text is untrusted, and its labels must go wherever the text goes. */
export interface IntakeTicket {
  readonly identifier: string;
  readonly objective: { readonly text: string; readonly labels: Labels };
  /** Under the objective's labels. Absent for a start from before titles were kept. */
  readonly title?: string;
}
export interface Intake {
  readonly record: IntakeRecord;
  readonly ticket: IntakeTicket;
  readonly itemId: string;
  readonly tryNumber: number | null;
  readonly workType: string;
  /** Where the work starts from. Both are set when the intake is admitted. */
  readonly repository: string | null;
  readonly baseRevision: string | null;
}

function isTicket(v: unknown): v is IntakeTicket {
  if (!v || typeof v !== "object" || !("identifier" in v) || !("objective" in v)) return false;
  const { identifier, objective } = v;
  if ("title" in v && typeof v.title !== "string") return false;
  if (!validateId(identifier) || !objective || typeof objective !== "object") return false;
  return (
    "text" in objective &&
    typeof objective.text === "string" &&
    "labels" in objective &&
    validateLabels(objective.labels)
  );
}
const optional = (v: unknown): v is string | null => v === null || validateId(v);

const columns = "record,ticket,item_id,try_number,work_type,repository,base_revision";
function decode(row: Readonly<Record<string, unknown>>): Intake {
  const {
    record,
    ticket,
    item_id: itemId,
    try_number: tryNumber,
    work_type: workType,
    repository,
    base_revision: baseRevision,
  } = row;
  if (
    !validateIntakeRecord(record) ||
    !validateContract("urn:factory:intake:IntakeRecord:1", record).ok ||
    !isTicket(ticket) ||
    !validateId(itemId) ||
    (tryNumber !== null && (typeof tryNumber !== "number" || !Number.isSafeInteger(tryNumber) || tryNumber < 1)) ||
    !validateId(workType) ||
    !optional(repository) ||
    !optional(baseRevision)
  )
    throw new Error("Invalid stored intake");
  return { record, ticket, itemId, tryNumber, workType, repository, baseRevision };
}

/** One start of a project is decided at a time. */
export const lockStarts = declare<[string], void>(
  "callback",
  "select pg_advisory_xact_lock(hashtextextended($1, 3))",
  () => {},
);

export interface AdmissionPolicy {
  readonly mode: "manual" | "auto";
  readonly maxOpen: number;
  readonly revision: number;
  readonly draining: boolean;
}

export const admissionPolicy = declare<[], AdmissionPolicy>(
  "callback",
  "select mode,max_open,revision,draining from public.admission_policy",
  ({ mode, max_open: maxOpen, revision, draining }) => {
    if (
      (mode !== "manual" && mode !== "auto") ||
      typeof maxOpen !== "number" ||
      !Number.isSafeInteger(maxOpen) ||
      maxOpen < 1 ||
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      typeof draining !== "boolean"
    )
      throw new Error("Invalid stored admission policy");
    return { mode, maxOpen, revision, draining };
  },
);

export const saveAdmissionPolicy = declare<[string, string, number, number, boolean], void>(
  "callback",
  `insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,$2,$3,$4,$5)
   on conflict (project_id) do update set mode=excluded.mode,max_open=excluded.max_open,
     revision=excluded.revision,draining=excluded.draining`,
  () => {},
);

interface LatestTry extends Intake {
  readonly status: ItemState | null;
  /** The relay knows the start never arrived. */
  readonly undelivered: boolean;
}
// A dead first claim was refused or expired before sending. Later claims need proof
// that no earlier send could have lost its reply.
export const UNDELIVERED = `exists(select from public.outbox o where o.project_id=i.project_id and o.kind=1
  and o.target_ref=i.item_id and o.dedupe_key=i.intake_id and o.state=3
  and (o.attempt_count=1 or o.delivery_outcome='never_sent'))`;
const latest = `select i.${columns.replaceAll(",", ",i.")},p.status,${UNDELIVERED} as undelivered
 from public.intakes i left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
 where i.try_number is not null and`;
function decodeTry(row: Readonly<Record<string, unknown>>): LatestTry {
  const { status, undelivered } = row;
  if ((status !== null && !validateItemState(status)) || typeof undelivered !== "boolean")
    throw new Error("Invalid stored intake");
  return { ...decode(row), status, undelivered };
}
export const latestTry = declare<[string, string], LatestTry>(
  "callback",
  `${latest} i.connector_id=$1 and i.source_object_id=$2 order by i.try_number desc limit 1`,
  decodeTry,
);
/** Every try of the project that may still be at work. */
export const openTries = declare<[], LatestTry>(
  "callback",
  `${latest} coalesce(p.status,'received') not in ('closed','failed','cancelled')
   and not (p.status is null and i.record->>'disposition'='dismissed') order by i.received_at,i.intake_id`,
  decodeTry,
);
export const triesOfItems = declare<[readonly string[]], LatestTry>(
  "callback",
  `${latest} i.item_id=any($1)`,
  decodeTry,
);

/** The items that were started after the named one in the list, the newest start first. No row's place ever changes. */
export const startedItems = declare<[string | null, number], { itemId: ItemId; intake: LatestTry; startedAt: Date }>(
  "callback",
  `${latest.replace("select ", "select i.received_at,")} i.intake_id in (
   select intake_id from public.intakes where try_number is not null and ($1::varchar is null
    or (received_at,intake_id)<(select received_at,intake_id from public.intakes where item_id=$1 and try_number is not null))
   order by received_at desc,intake_id desc limit $2)
  order by i.received_at desc,i.intake_id desc`,
  (row) => {
    const { item_id: itemId, received_at: startedAt } = row;
    if (!validateItemId(itemId) || !(startedAt instanceof Date)) throw new Error("Invalid stored intake");
    return { itemId, intake: decodeTry(row), startedAt };
  },
);

export const byIntake = declare<[string], Intake>(
  "callback",
  `select ${columns} from public.intakes where intake_id=$1 for update`,
  decode,
);
export const insertIntake = declare<
  [string, string, string, string, number | null, string, string, string, string, string],
  void
>("callback", "insert into public.intakes values ($1,$2,$3,$4,$5,$6,$7,$8,$9,null,null,$10)", () => {});
export const settleIntake = declare<[string, string, string | null, string | null], void>(
  "callback",
  "update public.intakes set record=$2,repository=$3,base_revision=$4 where intake_id=$1",
  () => {},
);
