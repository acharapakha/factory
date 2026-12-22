import * as C from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

type Turn = [string, number];
export const binding = declare<Turn, { batch: C.BoundBatch; objectiveDigest: C.Digest | null }>(
  "callback",
  "select batch,'sha256:'||encode(objective_digest,'hex') as hash from public.resolutions where assignment_id=$1 and logical_turn_seq=$2",
  (r) => {
    if (!C.validateBoundBatch(r.batch) || (r.hash !== null && !C.validateDigest(r.hash)))
      throw new Error("Invalid binding");
    return { batch: r.batch, objectiveDigest: r.hash };
  },
);
export const bind = declare<[string, ...Turn, string | null, Buffer | null, string], void>(
  "callback",
  "insert into public.resolutions values ($1,$2,$3,$4,$5,$6)",
  () => {},
);
function delivery(r: Readonly<Record<string, unknown>>) {
  if (!C.validateDelivery(r.delivery)) throw new Error("Invalid delivery");
  return r.delivery;
}
export const pending = declare<[string, string[]], C.Delivery>(
  "callback",
  `select delivery from public.deliveries where assignment_id=$1 and logical_turn_seq is null
 and delivery_id=any($2::varchar[]) order by delivery_id for update`,
  delivery,
);
export const bound = declare<Turn, C.Delivery>(
  "callback",
  "select delivery from public.deliveries where assignment_id=$1 and logical_turn_seq=$2 order by delivery_id for update",
  delivery,
);
export const updateDelivery = declare<
  [string, number | null, string | null, number | null, string | null, string],
  void
>(
  "callback",
  "update public.deliveries set logical_turn_seq=$2,run_id=$3,generation=$4,attempt_id=$5,delivery=$6 where delivery_id=$1",
  () => {},
);
export const stage = declare<[string, ...Turn, number, string, Buffer, string], boolean>(
  "callback",
  "insert into public.staged_messages values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning true",
  () => true,
);
interface Stage {
  tool: string;
  request: C.StagedRequest;
}
function stageRow(r: Readonly<Record<string, unknown>>): Stage {
  if (!C.validateStagedRequest(r.request) || !C.validateId(r.tool)) throw new Error("Invalid staged request");
  return { tool: r.tool, request: r.request };
}
const stages =
  "select request,tool from public.staged_messages where assignment_id=$1 and logical_turn_seq=$2 order by publication_slot";
export const slots = declare<Turn, Stage>("callback", stages, stageRow);
export const lockSlots = declare<Turn, Stage>("callback", `${stages} for update`, stageRow);
export const finish = declare<[...Turn, number, string], void>(
  "callback",
  "update public.staged_messages set request=$4 where assignment_id=$1 and logical_turn_seq=$2 and publication_slot=$3",
  () => {},
);
export const sequence = declare<[string], number>(
  "callback",
  "select coalesce(max(sequence),0) as last from public.messages where pipeline_id=$1",
  (r) => counter(r.last),
);
export const post = declare<[string, string, ...Turn, number, string, number, string], void>(
  "callback",
  "insert into public.messages values ($1,$2,$3,$4,$5,$6,$7,$8)",
  () => {},
);
export const deliver = declare<[string, string, string, string, string], void>(
  "callback",
  "insert into public.deliveries values ($1,$2,$3,$4,null,null,null,null,$5)",
  () => {},
);
export const evidence = declare<[string[]], number>(
  "callback",
  "select count(*) as n from public.visible_ledger where id=any($1::varchar[])",
  (r) => counter(r.n),
);
export const labelSources = declare<[string, string], C.Labels>(
  "callback",
  "select value from jsonb_array_elements(public.turn_labels($1,$2))",
  (r) => {
    if (!C.validateLabels(r.value)) throw new Error("Invalid context labels");
    return r.value;
  },
);
