import type { WorkStatus } from "../../generated/types/work/WorkStatus.ts";
import words from "./en.json" with { type: "json" };
import { span } from "./usage-text.ts";

export const AGENT_REPORTS_HEADER = "Factory-Agent-Reports";

/** With a line, at is its report time. Without a line, it is the last observed agent event. */
export interface AgentReport {
  readonly runId: string;
  readonly at: string;
  readonly line?: string;
}

export const CONVERSATION_REPORTS = {
  resumed: "The agent continued its conversation after an interruption because its task and workspace were recovered",
  round_resumed: "The same agent continued its conversation from the previous round",
  quota: "A new agent took over because the previous agent reached its account limit",
  too_long: "A new agent took over because the previous conversation reached its context limit",
  refused: "A new agent took over because the program refused the previous conversation",
  work_unread:
    "A new agent started from the last finished change because the previous agent's output could not be read in full. The previous files are kept for the owner",
  objective_changed: "A new agent took over because the ticket changed",
  permissions_changed: "A new agent took over because its permissions changed",
  provider_changed: "A new agent took over because another provider was chosen",
  account_changed: "A new agent took over because its account changed",
  tools_changed: "A new agent took over because its tools changed",
  program_changed: "A new agent took over because the program or its settings changed",
  setup_changed: "A new agent took over because the assignment setup changed",
  binding_changed: "A new agent took over because the task, permissions or program changed",
  workspace_missing: "A new agent took over because the previous workspace could not be restored",
  unsupported: "A new agent took over because this connector cannot restore a conversation",
  missing: "A new agent took over because no saved conversation was available",
  stalled: "A new agent took over because the previous agent stopped making progress",
} as const;

export type ConversationReport = (typeof CONVERSATION_REPORTS)[keyof typeof CONVERSATION_REPORTS];

export function isConversationReport(line: unknown): line is ConversationReport {
  return Object.values(CONVERSATION_REPORTS).some((report) => report === line);
}

export function progressLine(line: string) {
  if (line.length > 90) return;
  const match = /^Progress: ([A-Za-z]+(?:[ -][A-Za-z]+)*) \| (100|[1-9]?\d)% \| (0|[1-9]\d{0,3}) min$/.exec(line);
  if (!match?.[1] || match[1].length > 60 || Number(match[3]) > 1440) return;
  return { activity: match[1], percent: match[2], minutes: Number(match[3]) };
}

export function agentNotes({ tasks }: WorkStatus, reports: readonly AgentReport[], clock: number) {
  if (tasks.variant !== "known") return;
  const active = tasks.items.filter(({ run }) => run?.phase === "in_turn");
  const notes: string[] = [];
  for (const [index, { run }] of active.entries()) {
    const conversation = reports.find(({ runId, line }) => runId === run?.runId && isConversationReport(line));
    const report = reports.find(
      ({ runId, line }) => runId === run?.runId && line !== undefined && !isConversationReport(line),
    );
    const event = reports.find(({ runId, line }) => runId === run?.runId && line === undefined);
    if (conversation?.line) notes.push(conversation.line);
    if (!report && (!event || conversation)) continue;
    const latest = Math.max(report ? Date.parse(report.at) : 0, event ? Date.parse(event.at) : 0);
    const seconds = Math.max(0, Math.floor((clock - latest) / 1_000));
    const age = seconds < 60 ? `${seconds} s` : span(Math.floor(seconds / 60));
    const agent = active.length > 1 ? `Agent ${index + 1}` : "The agent";
    const activity = `${agent} was last active ${age} ago`;
    const line = report?.line;
    const parsed = line && progressLine(line);
    if (!report || !parsed) {
      notes.push(`${activity} and has yet to report`);
      continue;
    }
    const reportAge = span(Math.floor((clock - Date.parse(report.at)) / 60_000));
    const { activity: estimate, percent, minutes } = parsed;
    const turnPercent = words.status.turnPercent.replace("{percent}", percent ?? "");
    notes.push(
      `${activity} and reported ${estimate}, ${turnPercent}, about ${minutes} more minute${minutes === 1 ? "" : "s"} (said ${reportAge} ago)`,
    );
  }
  if (notes.length) return { count: active.length, text: notes.join(". ") };
}
