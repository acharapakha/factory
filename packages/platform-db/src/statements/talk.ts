import * as C from "@acharapakha/factory-contracts";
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
 a.ask_id,a.open,a.revision,a.respondent_id,a.opened_at,a.wait_until,a.answer_id,r.item_id,m.body,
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
