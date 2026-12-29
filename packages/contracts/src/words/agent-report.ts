import type { WorkStatus } from "../../generated/types/work/WorkStatus.ts";
import { span } from "./usage-text.ts";

export const AGENT_REPORTS_HEADER = "Factory-Agent-Reports";

/** Without a line, at is the start of a turn that has yet to report. */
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
    const report = reports.find(({ runId }) => runId === run?.runId);
    if (!report) continue;
    const age = Math.floor((clock - Date.parse(report.at)) / 60_000);
    const label = active.length > 1 ? `Agent ${index + 1}: ` : "";
    if (age >= 10) notes.push(`${label}no report for ${span(age)}`);
    else if (report.line) {
      const parsed = progressLine(report.line);
      if (!parsed) continue;
      const { activity, percent, minutes } = parsed;
      notes.push(
        `${label}${activity}, ${percent} % done, about ${minutes} more minute${minutes === 1 ? "" : "s"} (said ${span(age)} ago)`,
      );
    }
  }
  if (notes.length) return { count: active.length, text: notes.join(". ") };
}
