import type { WorkStatus } from "../../generated/types/work/WorkStatus.ts";
import { span } from "./usage-text.ts";

export const AGENT_REPORTS_HEADER = "Factory-Agent-Reports";

/** With a line, at is its report time. Without a line, it is the last observed agent event. */
export interface AgentReport {
  readonly runId: string;
  readonly at: string;
  readonly line?: string;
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
    const report = reports.find(({ runId, line }) => runId === run?.runId && line !== undefined);
    const event = reports.find(({ runId, line }) => runId === run?.runId && line === undefined);
    if (!report && !event) continue;
    const latest = Math.max(report ? Date.parse(report.at) : 0, event ? Date.parse(event.at) : 0);
    const seconds = Math.max(0, Math.floor((clock - latest) / 1_000));
    const age = seconds < 60 ? `${seconds} s` : span(Math.floor(seconds / 60));
    const agent = active.length > 1 ? `Agent ${index + 1}` : "The agent";
    const activity = `${agent} was last active ${age} ago`;
    const parsed = report?.line && progressLine(report.line);
    if (!report || !parsed) {
      notes.push(`${activity} and has yet to report`);
      continue;
    }
    const reportAge = span(Math.floor((clock - Date.parse(report.at)) / 60_000));
    const { activity: estimate, percent, minutes } = parsed;
    notes.push(
      `${activity} and reported ${estimate}, ${percent} % done, about ${minutes} more minute${minutes === 1 ? "" : "s"} (said ${reportAge} ago)`,
    );
  }
  if (notes.length) return { count: active.length, text: notes.join(". ") };
}
