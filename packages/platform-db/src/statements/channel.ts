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
  `select coalesce(greatest(
    (select max(sequence) from public.messages where pipeline_id=$1),
    (select max(sequence) from public.owner_remarks where item_id=$1)
  ),0) as last`,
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
export const labelSources = declare<[string], C.Labels>(
  "callback",
  "select value from jsonb_array_elements(public.run_labels($1))",
  (r) => {
    if (!C.validateLabels(r.value)) throw new Error("Invalid context labels");
    return r.value;
  },
);
export const assignment = declare<[string], string>(
  "callback",
  "select assignment_id from public.runs where run_id=$1",
  (r) => {
    if (!C.validateAssignmentId(r.assignment_id)) throw new Error("Invalid run");
    return r.assignment_id;
  },
);
// Every scan before the next checkpoint gives the same list, so a repeated scan changes no later input.
export const abandonedSlots = declare<[string], Stage & { reason: C.TurnAbandonEvent }>(
  "callback",
  `select s.request,s.tool,t.abandon_reason as reason from public.staged_messages s
 join public.turns t using(project_id,assignment_id,logical_turn_seq)
 where assignment_id=$1 and t.abandon_reason is not null and logical_turn_seq>
  (select coalesce(max(logical_turn_seq),0) from public.turns where assignment_id=$1 and checkpoint_id is not null)
 order by logical_turn_seq,s.publication_slot for update of s`,
  (r) => {
    if (!C.validateTurnAbandonEvent(r.reason)) throw new Error("Invalid turn");
    return { ...stageRow(r), reason: r.reason };
  },
);
export const interrupted = declare<[string], { delivery: C.Delivery; logicalTurn: C.LogicalTurn }>(
  "callback",
  `select d.delivery,project_id,assignment_id,logical_turn_seq from public.deliveries d
 join public.turns t using(project_id,assignment_id,logical_turn_seq)
 where assignment_id=$1 and t.abandon_reason is not null order by d.delivery_id for update of d`,
  (r) => {
    const logicalTurn = {
      projectId: r.project_id,
      assignmentId: r.assignment_id,
      logicalTurnSeq: counter(r.logical_turn_seq),
    };
    if (!C.validateLogicalTurn(logicalTurn)) throw new Error("Invalid turn");
    return { delivery: delivery(r), logicalTurn };
  },
);
export const mail = declare<[string, number | null, string], { delivery: C.Delivery; message: C.Message }>(
  "callback",
  `select d.delivery,m.body,d.project_id,d.delivery_id,d.message_id,d.assignment_id from public.deliveries d join public.visible_messages m using(project_id,message_id)
 where d.assignment_id=$1 and d.delivery->>'resolvedRunId'=$3
 and (d.logical_turn_seq=$2 or (d.logical_turn_seq is null and d.delivery->>'state'='pending'))
 order by (m.body->>'sequence')::bigint,d.delivery_id`,
  (r) => {
    const row = delivery(r);
    const message = r.body;
    if (
      !C.validateMessage(message) ||
      C.checkRules(message).length ||
      C.checkRules(row).length ||
      row.projectId !== r.project_id ||
      message.projectId !== row.projectId ||
      row.deliveryId !== r.delivery_id ||
      row.messageId !== r.message_id ||
      message.messageId !== row.messageId ||
      row.recipientAssignmentId !== r.assignment_id ||
      !message.resolvedAssignmentIds.includes(row.recipientAssignmentId)
    )
      throw new Error("Invalid message");
    return { delivery: row, message };
  },
);
