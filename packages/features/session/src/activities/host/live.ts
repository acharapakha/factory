import { type TurnExecution, validateProjectId } from "@acharapakha/factory-contracts";
import {
  answers,
  asksTracker,
  HOST_KEY,
  HOST_PATH,
  type HostQuestions,
  hostProjectPath,
  readJson,
  SPLIT_ANSWER_MS,
} from "../../questions.ts";
import { isActivity, isOutput, isTiming } from "../../samples.ts";
import { Refusal } from "./private.ts";

/**
 * Asks the control side about the live run over its loopback address. **Without an answer every call fails**, so the
 * host never goes on with a run that it can't confirm. The error names no address and no key.
 */
export function liveAnswers(options: {
  url: string;
  key: string;
  projectId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Required<HostQuestions> {
  const { url, key, projectId, timeoutMs } = options;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error("The address for live answers must be on 127.0.0.1");
  if (!HOST_KEY.test(key)) throw new Error("The key for live answers is not valid");
  if (projectId !== undefined && !validateProjectId(projectId))
    throw new Error("The project for live answers is not valid");
  const base = projectId === undefined ? `${url}${HOST_PATH}` : `${url}${hostProjectPath(projectId)}`;

  async function call<T>(name: string, question: object, valid: (value: unknown) => value is T): Promise<T> {
    let status: number;
    let body: unknown;
    try {
      if (
        (name === "output" && !isOutput(question)) ||
        (name === "activity" && !isActivity(question)) ||
        (name === "timing" && !isTiming(question))
      )
        throw new Error("invalid_sample");
      const timeout = AbortSignal.timeout(
        timeoutMs ?? (asksTracker(name) ? SPLIT_ANSWER_MS + 5_000 : name === "remarks" ? 3_000 : 15_000),
      );
      const reply = await fetch(`${base}${name}`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(question),
        redirect: "error",
        signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
      });
      status = reply.status;
      body = reply.body ? await readJson(reply.body) : undefined;
    } catch {
      throw new Error("no_live_answer");
    }
    if (name === "used" && (status === 400 || status === 409)) throw new Refusal("usage_refused");
    if (typeof body === "object" && body !== null) {
      if (status === 200 && "answer" in body && valid(body.answer)) return body.answer;
      if (status === 409 && "code" in body && body.code === "attempt_superseded") throw new Refusal(body.code);
    }
    throw new Error("no_live_answer");
  }
  return {
    binding: (request) => call("binding", request, answers.binding),
    original: async (request) => (await call("original", request, answers.original)) ?? undefined,
    policy: (execution: TurnExecution) => call("policy", execution, answers.policy),
    turn: (execution: TurnExecution) => call("turn", execution, answers.turn),
    staged: (execution: TurnExecution) => call("staged", execution, answers.staged),
    committedRound: (question) => call("committedRound", question, answers.open),
    recordConversation: (question) => call("recordConversation", question, answers.accepted),
    remarks: (question) => call("remarks", question, answers.open),
    handoffs: (question) => call("handoffs", question, answers.handoffs),
    keepQuestion: (question) => call("keepQuestion", question, answers.accepted),
    ended: (question) => call("ended", question, answers.ended),
    open: (question) => call("open", question, answers.open),
    checked: (question) => call("checked", question, answers.accepted),
    output: (question) => call("output", question, answers.accepted),
    activity: (question) => call("activity", question, answers.accepted),
    timing: (question) => call("timing", question, answers.accepted),
    allowance: (question) => call("allowance", question, answers.allowance),
    split: (question) => call("split", question, answers.split),
    pendingSplit: (question) => call("pendingSplit", question, answers.pendingSplit),
    roundScope: (question) => call("roundScope", question, answers.roundScope),
    ticket: (question) => call("ticket", question, answers.ticket),
    place: (question) => call("place", question, answers.place),
    used: (question) => call("used", question, answers.accepted),
  };
}
