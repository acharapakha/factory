import * as C from "@acharapakha/factory-contracts";
import { grantKind, live } from "../directory.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

interface Question {
  kind: "question";
  id: string;
  runId: C.RunId;
  sequence: number;
  text: string;
  options: string[];
  revision: string;
  openedAt: string;
  waitUntil: string;
  respondentId: string;
  state: "open" | "cancelled" | "answered";
  answerId: string | null;
}

// Never read the staged proposal here. The posted envelope supplies the words and their order.
export const questions = declare<[string], Question>(
  "callback",
  `select a.project_id,a.run_id,a.assignment_id,a.logical_turn_seq,a.publication_slot,
 a.proof_ref,a.ask_id,a.open,a.revision,a.respondent_id,a.opened_at,a.wait_until,a.answer_id,r.item_id,m.body,
 (s.tool='pipeline_ask' and s.request->>'state'='posted' and s.request->>'dispositionRef'=t.checkpoint_id) as posted
 from public.asks a
 join public.staged_messages s using(project_id,assignment_id,logical_turn_seq,publication_slot)
 join public.runs r using(project_id,run_id,assignment_id)
 left join public.turns t using(project_id,run_id,assignment_id,logical_turn_seq)
 left join public.visible_messages m using(project_id,message_id)
 where r.item_id=$1 and a.message_id is not null`,
  (row) => {
    const { body, run_id: runId, revision, respondent_id: respondentId, answer_id: answerId } = row;
    if (
      row.posted !== true ||
      !C.validateRunId(runId) ||
      !C.validateId(revision) ||
      !C.validateId(respondentId) ||
      !(row.opened_at instanceof Date && row.wait_until instanceof Date) ||
      !(answerId === null || C.validateId(answerId)) ||
      !C.validateMessage(body) ||
      C.checkRules(body).length ||
      body.projectId !== row.project_id ||
      body.pipelineId !== row.item_id ||
      body.messageId !== row.ask_id ||
      body.from.actorId !== runId ||
      body.identity.variant !== "turn" ||
      body.identity.requestIdentity.logicalTurn.projectId !== row.project_id ||
      body.identity.requestIdentity.logicalTurn.assignmentId !== row.assignment_id ||
      body.identity.requestIdentity.logicalTurn.logicalTurnSeq !== counter(row.logical_turn_seq) ||
      body.identity.requestIdentity.publicationSlot !== counter(row.publication_slot) ||
      body.address !== "human" ||
      body.body.value.variant !== "inline" ||
      body.body.value.data.variant !== "question"
    )
      throw new Error("Invalid posted question");
    const { text, options } = body.body.value.data;
    return {
      kind: "question",
      id: body.messageId,
      runId,
      sequence: body.sequence,
      text,
      options,
      revision,
      openedAt: row.opened_at.toISOString(),
      waitUntil: row.wait_until.toISOString(),
      respondentId,
      state: row.open ? "open" : answerId ? "answered" : "cancelled",
      answerId,
    };
  },
);

export const stageAsk = declare<[string, string, string, string, number, number, string], void>(
  "callback",
  `insert into public.asks(project_id,ask_id,run_id,assignment_id,logical_turn_seq,publication_slot,proposal,open)
 values ($1,$2,$3,$4,$5,$6,$7,false)`,
  () => {},
);
export const proposal = declare<[string], C.PipelineAskInput>(
  "callback",
  "select public.staged_question($1) as input",
  ({ input }) => {
    if (!C.validatePipelineAskInput(input)) throw new Error("Missing staged question");
    return input;
  },
);
export const respondent = declare<[string], string>(
  "callback",
  `select encode(p.id,'hex') as id from public.principals p join public.project_grants g on g.principal_id=p.id
 where g.target_project_id=$1 and g.grant_kind=${grantKind.owner} and p.state=${live} and g.state=${live}`,
  (r) => String(r.id),
);
export const promote = declare<[string, string, string, string, string], boolean>(
  "callback",
  `update public.asks set open=true,message_id=ask_id,respondent_id=$2,revision=$3,opened_at=$4,
 wait_until=$4::timestamptz + $5::interval where ask_id=$1 and message_id is null returning true`,
  () => true,
);

export const lockAsk = declare<
  [string, string],
  {
    runId: C.RunId;
    assignmentId: C.AssignmentId;
    revision: string;
    until: number;
    respondent: string;
    answer: string | null;
    cancel: string | null;
  }
>(
  "callback",
  `select a.run_id,a.assignment_id,a.revision,a.wait_until,a.respondent_id,a.answer_id,a.cancel_reason
 from public.asks a join public.runs r using(project_id,run_id,assignment_id)
 where r.item_id=$1 and a.ask_id=$2 and a.message_id is not null for update of a`,
  (r) => {
    const {
      run_id: runId,
      assignment_id: assignmentId,
      revision,
      wait_until,
      respondent_id: respondent,
      answer_id: answer,
      cancel_reason: cancel,
    } = r;
    if (
      !C.validateRunId(runId) ||
      !C.validateAssignmentId(assignmentId) ||
      !C.validateId(revision) ||
      !(wait_until instanceof Date) ||
      !C.validateId(respondent) ||
      !(answer === null || C.validateId(answer)) ||
      !(cancel === null || C.validateId(cancel))
    )
      throw new Error("Invalid wait");
    return { runId, assignmentId, revision, until: wait_until.getTime(), respondent, answer, cancel };
  },
);
/** The stage may end before the wait does. The owner then sees the earlier end. */
export const shorten = declare<[string, string], number>(
  "callback",
  `update public.asks set wait_until=greatest(opened_at,$2::timestamptz) where ask_id=$1 and open and wait_until>$2
 returning wait_until`,
  ({ wait_until }) => {
    if (!(wait_until instanceof Date)) throw new Error("Invalid wait");
    return wait_until.getTime();
  },
);
export const closeAsk = declare<[string, string, string], void>(
  "callback",
  "update public.asks set open=false,cancel_reason=$2,proof_ref=$3 where ask_id=$1 and open",
  () => {},
);

// A later committed turn, including one adopted by a replacement, consumes this fallback.
export const fallback = declare<[string, string], { question: string; recommended: string; labels: C.Labels }>(
  "callback",
  questions.text +
    `
 and a.assignment_id=$2 and a.cancel_reason='owner_timeout'
 and not exists(select from public.turns later where later.assignment_id=$2
 and later.logical_turn_seq>a.logical_turn_seq and later.checkpoint_id is not null)`,
  (row) => {
    const q = questions.decode(row);
    const recommended = q.options.find((_, i) => row.proof_ref === `o${i + 1}`);
    if (!recommended || !C.validateMessage(row.body)) throw new Error("Unknown recommendation");
    return { question: q.text, recommended, labels: row.body.body.labels };
  },
);
export const selectOption = declare<[string, string, string], void>(
  "callback",
  "update public.asks set open=false,answer_id=$2,option_id=$3 where ask_id=$1 and open",
  () => {},
);
