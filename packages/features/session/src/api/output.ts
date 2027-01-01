import type { ProjectId, RunCommand, RunId, RunOutput } from "@acharapakha/factory-contracts";
import { type AgentReport, progressLine } from "@acharapakha/factory-contracts/words";
import { isOwner, type ProjectContext, readRunState } from "@acharapakha/factory-platform-db";
import type { CommandSnapshot, Execution, OutputSample } from "../samples.ts";
import { type activityBuffer, isCurrent, key } from "./activity.ts";

type Snapshot = Pick<RunOutput, "state" | "omitted" | "messages">;
interface Window extends Snapshot {
  execution: string;
  bytes: number;
}
interface Latest {
  projectId: ProjectId;
  runId: RunId;
  execution: string;
  sequence: number;
  omitted?: true;
  failure?: "withheld" | "unavailable";
  report?: AgentReport;
  conversation?: AgentReport;
  command?: CommandSnapshot;
}

const runKey = (projectId: ProjectId, runId: RunId) => JSON.stringify([projectId, runId]);

/** One execution per run, shared by authorized readers. Silence never expires a live message. */
export function outputBuffer() {
  const turns = new Map<string, Window>();
  const reports = new Map<string, Latest>();

  function publish(update: OutputSample) {
    const { projectId } = update.logicalTurn;
    const { runId } = update.fence;
    const id = runKey(projectId, runId);
    const execution = key(update);
    let latest = reports.get(id);
    if (latest?.execution !== execution) {
      latest = { projectId, runId, execution, sequence: 0 };
      reports.delete(id);
      reports.set(id, latest);
    }
    if (update.state === "command") {
      const previous = latest.command;
      const snapshot = update.snapshot;
      latest.command =
        previous?.startedAt === snapshot.startedAt && previous.view.variant === "withheld"
          ? { ...snapshot, view: previous.view }
          : snapshot;
      return;
    }
    if (latest.failure) return;
    if (update.state === "report") {
      latest.conversation = { runId, at: update.at, line: update.line };
      latest.report = latest.conversation;
      return;
    }
    let turn = turns.get(id);
    if (turn?.execution !== execution)
      turn = {
        execution,
        bytes: 0,
        state: "none",
        omitted: Boolean(latest.omitted || latest.sequence > 0),
        messages: [],
      };
    if (update.state === "omitted") {
      latest.omitted = true;
      turn.omitted = true;
    } else if (update.state === "text") {
      const { message } = update;
      if (message.sequence <= latest.sequence) return;
      turn.omitted ||= message.sequence !== latest.sequence + 1;
      latest.sequence = message.sequence;
      turn.state = "text";
      turn.messages.push(message);
      const lines = message.text.split(/\r?\n/);
      if (message.cut) lines.pop();
      const line = lines.findLast(progressLine);
      if (line) latest.report = { runId, at: message.at, line };
      turn.bytes += Buffer.byteLength(message.text);
      while (turn.messages.length > 100 || turn.bytes > 64 * 1024) {
        const first = turn.messages.shift();
        if (!first) break;
        turn.bytes -= Buffer.byteLength(first.text);
        turn.omitted = true;
      }
    } else {
      latest.failure = update.state;
      delete latest.report;
      delete latest.conversation;
      turns.delete(id);
      return;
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
    const current = key(execution);
    if (turns.get(id)?.execution === current) turns.delete(id);
    if (reports.get(id)?.execution === current) reports.delete(id);
  }

  function keep(projectId: ProjectId, runId: RunId, current: Execution | null) {
    const id = runKey(projectId, runId);
    const expected = current && key(current);
    if (!expected || reports.get(id)?.execution !== expected) reports.delete(id);
    if (!expected || turns.get(id)?.execution !== expected) turns.delete(id);
  }

  function nextRun(projectId: ProjectId): RunId | undefined {
    for (const [id, entry] of reports) {
      if (entry.projectId !== projectId) continue;
      reports.delete(id);
      reports.set(id, entry);
      return entry.runId;
    }
  }

  function read(projectId: ProjectId, runId: RunId, current: Execution | null): Snapshot {
    keep(projectId, runId, current);
    const id = runKey(projectId, runId);
    const turn = turns.get(id);
    if (!turn) return { state: reports.get(id)?.failure ?? "none", omitted: false, messages: [] };
    return { state: turn.state, omitted: turn.omitted, messages: turn.messages.slice() };
  }
  function report(current: Execution) {
    const entry = reports.get(runKey(current.logicalTurn.projectId, current.fence.runId));
    return entry?.execution === key(current) ? entry.report : undefined;
  }
  function lastMessageAt(current: Execution) {
    const turn = turns.get(runKey(current.logicalTurn.projectId, current.fence.runId));
    return turn?.execution === key(current) ? turn.messages.at(-1)?.at : undefined;
  }
  function command(current: Execution) {
    const entry = reports.get(runKey(current.logicalTurn.projectId, current.fence.runId));
    return entry?.execution === key(current) ? entry.command : undefined;
  }
  function conversation(current: Execution) {
    const entry = reports.get(runKey(current.logicalTurn.projectId, current.fence.runId));
    return entry?.execution === key(current) ? entry.conversation : undefined;
  }
  return { publish, end, keep, nextRun, read, report, conversation, lastMessageAt, command };
}

async function liveTurn(context: ProjectContext, runId: RunId) {
  if (!isOwner(context)) return undefined;
  const run = await readRunState(context, runId);
  if (!run || run.state.runId !== runId) return undefined;
  return run.turn && isCurrent(run, run.turn) ? run.turn : null;
}

export async function readRunCommand(
  context: ProjectContext,
  runId: RunId,
  output: ReturnType<typeof outputBuffer>,
  clean: (answer: RunCommand | string) => Promise<boolean>,
): Promise<RunCommand | undefined> {
  const turn = await liveTurn(context, runId);
  if (turn === undefined) return undefined;
  output.keep(context.projectId, runId, turn);
  const snapshot = turn && output.command(turn);
  const answer = {
    projectId: context.projectId,
    runId,
    turn: turn?.logicalTurn.logicalTurnSeq ?? null,
    snapshot: snapshot ?? null,
  };
  if (!turn || !snapshot) return (await clean(answer)) ? answer : undefined;

  // Only a change to withheld needs a second pass, to check the redacted answer too.
  for (;;) {
    const { view } = snapshot;
    const safe =
      (await clean(answer)) && (view.variant !== "visible" || (await clean([view.command, ...view.lines].join("\n"))));
    if (!safe) {
      if (view.variant !== "visible") return undefined;
      const current = output.command(turn);
      if (current?.startedAt === snapshot.startedAt) current.view = { variant: "withheld" };
      snapshot.view = { variant: "withheld" };
      continue;
    }

    const live = await liveTurn(context, runId);
    if (live === undefined) return undefined;
    const current = output.command(turn);
    if (!live || key(live) !== key(turn) || current?.startedAt !== snapshot.startedAt) {
      const empty = { ...answer, turn: live?.logicalTurn.logicalTurnSeq ?? null, snapshot: null };
      return (await clean(empty)) ? empty : undefined;
    }
    if (current.view.variant === "withheld") snapshot.view = current.view;
    if (snapshot.view.variant === view.variant) return answer;
  }
}

export async function readRunOutput(
  context: ProjectContext,
  runId: RunId,
  output: ReturnType<typeof outputBuffer>,
): Promise<RunOutput | undefined> {
  const turn = await liveTurn(context, runId);
  if (turn === undefined) return undefined;
  return {
    projectId: context.projectId,
    runId,
    turn: turn?.logicalTurn.logicalTurnSeq ?? null,
    asOf: new Date().toISOString(),
    ...output.read(context.projectId, runId, turn),
  };
}

/** Only for a visible working run. A later turn of that run cannot inherit the note. */
export async function readAgentStatus(
  context: ProjectContext,
  runId: RunId,
  live: { output: ReturnType<typeof outputBuffer>; activity: ReturnType<typeof activityBuffer> },
): Promise<{ finished: boolean; changedAt?: string; reports: AgentReport[] } | undefined> {
  const run = await readRunState(context, runId);
  const turn = run?.turn && isCurrent(run, run.turn) ? run.turn : null;
  live.output.keep(context.projectId, runId, turn);
  if (!turn) return;
  const activity = live.activity.agentActivity(turn);
  if (activity?.finished) return { finished: true, changedAt: activity.changedAt, reports: [] };

  const start = activity?.startedAt;
  const latest = live.output.report(turn);
  const conversation = live.output.conversation(turn);
  const reports = [conversation, ...(latest === conversation ? [] : [latest])].filter(
    (report): report is AgentReport => !!report && (!start || Date.parse(report.at) >= Date.parse(start)),
  );
  const outputAt = live.output.lastMessageAt(turn);
  const eventAt = activity?.lastEventAt;
  const activeAt =
    outputAt &&
    (!start || Date.parse(outputAt) >= Date.parse(start)) &&
    (!eventAt || Date.parse(outputAt) > Date.parse(eventAt))
      ? outputAt
      : eventAt;
  if (activeAt && activeAt !== reports[0]?.at) reports.push({ runId, at: activeAt });
  return { finished: false, ...(activity && { changedAt: activity.changedAt }), reports };
}
