import type { ProjectId, RunId, RunOutput } from "@acharapakha/factory-contracts";
import { type AgentReport, progressLine } from "@acharapakha/factory-contracts/words";
import { isOwner, type ProjectContext, readRunState } from "@acharapakha/factory-platform-db";
import type { Execution, OutputSample } from "../samples.ts";
import { type activityBuffer, isCurrent, key } from "./activity.ts";

type Snapshot = Pick<RunOutput, "state" | "omitted" | "messages">;
interface Window extends Snapshot {
  execution: string;
  bytes: number;
  report?: AgentReport;
}

const runKey = (projectId: ProjectId, runId: RunId) => JSON.stringify([projectId, runId]);

/** One execution per run, shared by authorized readers. Silence never expires a live message. */
export function outputBuffer() {
  const turns = new Map<string, Window>();

  function publish(update: OutputSample) {
    const id = runKey(update.logicalTurn.projectId, update.fence.runId);
    const execution = key(update);
    let turn = turns.get(id);
    if (turn?.execution !== execution) turn = { execution, bytes: 0, state: "none", omitted: false, messages: [] };
    if (turn.state === "withheld" || turn.state === "unavailable") return;
    if (update.state === "omitted") turn.omitted = true;
    else if (update.state === "text") {
      const { message } = update;
      const previous = turn.messages.at(-1)?.sequence ?? 0;
      if (message.sequence <= previous) return;
      turn.omitted ||= message.sequence !== previous + 1;
      turn.state = "text";
      turn.messages.push(message);
      const lines = message.text.split(/\r?\n/);
      if (message.cut) lines.pop();
      const line = lines.findLast(progressLine);
      if (line) turn.report = { runId: update.fence.runId, at: message.at, line };
      turn.bytes += Buffer.byteLength(message.text);
      while (turn.messages.length > 100 || turn.bytes > 64 * 1024) {
        const first = turn.messages.shift();
        if (!first) break;
        turn.bytes -= Buffer.byteLength(first.text);
        turn.omitted = true;
      }
    } else {
      turn.state = update.state;
      delete turn.report;
      turn.messages = [];
      turn.bytes = 0;
    }
    turns.delete(id);
    turns.set(id, turn);
    if (turns.size > 10) {
      const oldest = turns.keys().next();
      if (!oldest.done) turns.delete(oldest.value);
    }
  }

  function end(execution: Execution) {
    const id = runKey(execution.logicalTurn.projectId, execution.fence.runId);
    if (turns.get(id)?.execution === key(execution)) turns.delete(id);
  }

  function read(projectId: ProjectId, runId: RunId, current: Execution | null): Snapshot {
    const id = runKey(projectId, runId);
    const turn = turns.get(id);
    if (!current || turn?.execution !== key(current)) {
      turns.delete(id);
      return { state: "none", omitted: false, messages: [] };
    }
    return { state: turn.state, omitted: turn.omitted, messages: turn.messages.slice() };
  }
  function currentWindow(current: Execution) {
    const turn = turns.get(runKey(current.logicalTurn.projectId, current.fence.runId));
    return turn?.execution === key(current) ? turn : undefined;
  }
  function report(current: Execution) {
    return currentWindow(current)?.report;
  }
  function lastActiveAt(current: Execution) {
    return currentWindow(current)?.messages.at(-1)?.at;
  }
  return { publish, end, read, report, lastActiveAt };
}

export async function readRunOutput(
  context: ProjectContext,
  runId: RunId,
  output: ReturnType<typeof outputBuffer>,
): Promise<RunOutput | undefined> {
  if (!isOwner(context)) return undefined;
  const run = await readRunState(context, runId);
  if (!run || run.state.runId !== runId) return undefined;
  const turn = run.turn && isCurrent(run, run.turn) ? run.turn : null;
  return {
    projectId: context.projectId,
    runId,
    turn: turn?.logicalTurn.logicalTurnSeq ?? null,
    asOf: new Date().toISOString(),
    ...output.read(context.projectId, runId, turn),
  };
}

/** Only for a visible run. The current reservation must still match the observations. */
export async function readAgentStatus(
  context: ProjectContext,
  runId: RunId,
  live: { output: ReturnType<typeof outputBuffer>; activity: ReturnType<typeof activityBuffer> },
) {
  const run = await readRunState(context, runId);
  if (!run?.turn || !isCurrent(run, run.turn)) return;
  const activity = live.activity.agentActivity(run.turn);
  if (activity?.finished) return { finished: true, changedAt: activity.changedAt };
  const report = live.output.report(run.turn);
  const activityAt = activity?.activeAt;
  const textAt = live.output.lastActiveAt(run.turn);
  const activeAt = textAt && (!activityAt || Date.parse(textAt) > Date.parse(activityAt)) ? textAt : activityAt;
  return {
    finished: false,
    changedAt: activity?.changedAt,
    report: activeAt ? { ...(report ?? { runId, at: activeAt }), activeAt } : undefined,
  };
}
