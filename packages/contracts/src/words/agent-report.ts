import type { WorkStatus } from "../../generated/types/work/WorkStatus.ts";
import { span } from "./usage-text.ts";

export const AGENT_REPORTS_HEADER = "Factory-Agent-Reports";

/** A scanned report and the latest observed activity of the same turn. */
export interface AgentReport {
  readonly runId: string;
  readonly at: string;
  readonly line?: string;
  readonly activeAt?: string;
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
  const age = (instant: string) => span(Math.floor((clock - Date.parse(instant)) / 60_000));
  for (const [index, { run }] of active.entries()) {
    const report = reports.find(({ runId }) => runId === run?.runId);
    const label = active.length > 1 ? `Agent ${index + 1}: ` : "";
    const activeAt = report?.activeAt ?? (report?.line ? report.at : undefined);
    const activityNote = activeAt ? `last active ${age(activeAt)} ago` : "last activity unknown";
    const parsed = report?.line && progressLine(report.line);
    if (report && parsed) {
      const { activity, percent, minutes } = parsed;
      notes.push(
        `${label}${activityNote}. Report: ${activity}, ${percent} % done, about ${minutes} more minute${minutes === 1 ? "" : "s"} (said ${age(report.at)} ago)`,
      );
    } else {
      notes.push(`${label}${activityNote}`);
    }
  }
  if (notes.length) return notes.join(". ");
}
