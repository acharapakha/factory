// P02-T02 args guard (Node side): replay a history with the interceptor and a callDuringReplay sink, then compare
// each emitted command's input digest with the input recorded in the history, per command kind and order.
import { createHash } from "node:crypto";
import type { temporal } from "@temporalio/proto";
import proto from "@temporalio/proto";
import { Worker } from "@temporalio/worker";
import type { CommandKind, Emitted } from "./interceptor.ts";

const EventType = proto.temporal.api.enums.v1.EventType;
const interceptorPath = new URL("./interceptor.ts", import.meta.url).pathname;

interface Recorded {
  kind: CommandKind;
  eventId: string;
  name: string;
  digest: string;
}
export interface Mismatch {
  kind: CommandKind;
  seq: number | null;
  name: string;
  eventId: string;
  historyDigest: string;
  replayDigest: string;
}

const hashParts = (parts: { encoding: Uint8Array | number[]; data: Uint8Array | number[] }[]) => {
  const h = createHash("sha256");
  for (const p of parts)
    h.update(Uint8Array.from(p.encoding)).update("\0").update(Uint8Array.from(p.data)).update("\0");
  return h.digest("hex").slice(0, 16);
};
const digestOf = (payloads: temporal.api.common.v1.IPayload[] | null | undefined) =>
  hashParts((payloads ?? []).map((p) => ({ encoding: p.metadata?.encoding ?? [], data: p.data ?? [] })));

function recorded(history: temporal.api.history.v1.IHistory): Recorded[] {
  const out: Recorded[] = [];
  for (const e of history.events ?? []) {
    const eventId = String(e.eventId);
    switch (e.eventType) {
      case EventType.EVENT_TYPE_ACTIVITY_TASK_SCHEDULED: {
        const a = e.activityTaskScheduledEventAttributes;
        out.push({
          kind: "activity",
          eventId,
          name: a?.activityType?.name ?? "",
          digest: digestOf(a?.input?.payloads),
        });
        break;
      }
      case EventType.EVENT_TYPE_START_CHILD_WORKFLOW_EXECUTION_INITIATED: {
        const a = e.startChildWorkflowExecutionInitiatedEventAttributes;
        out.push({ kind: "child", eventId, name: a?.workflowType?.name ?? "", digest: digestOf(a?.input?.payloads) });
        break;
      }
      case EventType.EVENT_TYPE_SIGNAL_EXTERNAL_WORKFLOW_EXECUTION_INITIATED: {
        const a = e.signalExternalWorkflowExecutionInitiatedEventAttributes;
        out.push({ kind: "signal", eventId, name: a?.signalName ?? "", digest: digestOf(a?.input?.payloads) });
        break;
      }
      case EventType.EVENT_TYPE_WORKFLOW_EXECUTION_CONTINUED_AS_NEW: {
        const a = e.workflowExecutionContinuedAsNewEventAttributes;
        const name = a?.workflowType?.name ?? "";
        out.push({ kind: "continueAsNew", eventId, name, digest: digestOf(a?.input?.payloads) });
        break;
      }
    }
  }
  return out;
}

export class ArgsGuardError extends Error {
  readonly mismatches: Mismatch[];
  constructor(mismatches: Mismatch[]) {
    super(
      `args guard: ${mismatches.length} command(s) with changed input: ${mismatches
        .map(
          (m) =>
            `${m.kind} "${m.name}" seq=${m.seq ?? "-"} (history event ${m.eventId}): history=${m.historyDigest} replay=${m.replayDigest}`,
        )
        .join("; ")}`,
    );
    this.name = "ArgsGuardError";
    this.mismatches = mismatches;
  }
}

/** Replays `history` on `workflowsPath`; throws the replay error, or ArgsGuardError on a changed command input. */
export async function replayWithArgsGuard(
  workflowsPath: string,
  history: temporal.api.history.v1.IHistory,
  workflowId: string,
): Promise<{ emitted: Emitted[] }> {
  const emitted: Emitted[] = [];
  await Worker.runReplayHistory(
    {
      workflowsPath,
      interceptors: { workflowModules: [interceptorPath] },
      sinks: { argsGuard: { emit: { fn: (_info, cmd: Emitted) => void emitted.push(cmd), callDuringReplay: true } } },
    },
    history,
    workflowId,
  );
  const want = recorded(history);
  const mismatches: Mismatch[] = [];
  for (const kind of ["activity", "child", "signal", "continueAsNew"] as const) {
    const w = want.filter((r) => r.kind === kind);
    const got = emitted.filter((c) => c.kind === kind);
    // A count difference is a changed command sequence, which plain replay already rejects; the guard compares
    // the commands both sides have.
    for (let i = 0; i < Math.min(w.length, got.length); i++) {
      const r = w[i] as Recorded;
      const c = got[i] as Emitted;
      const replayDigest = hashParts(c.payloads);
      if (replayDigest !== r.digest) {
        mismatches.push({ kind, seq: c.seq, name: c.name, eventId: r.eventId, historyDigest: r.digest, replayDigest });
      }
    }
  }
  if (mismatches.length > 0) throw new ArgsGuardError(mismatches);
  return { emitted };
}
