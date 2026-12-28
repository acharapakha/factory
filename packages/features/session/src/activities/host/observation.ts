import type { RuntimeEvent, RuntimeValues } from "@acharapakha/factory-ports/worker-runtime";
import { WORKSPACE_TOOL_NAMES } from "./workspace-tools/index.ts";

const names = new Map<string, string>();
for (const name of WORKSPACE_TOOL_NAMES) names.set(`mcp__sandbox__${name}`, name);
for (const name of ["checkpoint", "evidence_read", "get_work_context", "pipeline_read", "record_evidence"])
  names.set(`mcp__factory__${name}`, name);

interface Row {
  sequence: number;
  elapsedMs: number;
  phase: "turn" | "tool";
  tool: string | null;
  status: "working" | "finished" | "denied" | "error" | "limit" | "interrupted";
  call: number | null;
  callCount: number;
}

export interface Update {
  rows: Row[];
  timing?: { startMs: number; endMs: number; toolMs: number; callCount: number; incomplete: boolean };
}

interface Call {
  tool: string;
  call: number;
}

/** One execution. Anchor the monotonic readings to UTC once, before the runtime starts. */
export function turnObservation(tools: readonly string[], startedAtMs: number, origin: number) {
  const enabled = new Set(tools);
  const open = new Map<string, Call>();
  let sequence = 0;
  let callCount = 0;
  let elapsedMs = 0;
  let startMs: number | undefined;
  let toolMs = 0;
  let incomplete = false;
  let ended = false;

  function advance(now: number) {
    const next = Math.floor(now - origin);
    if (!Number.isSafeInteger(next) || next < elapsedMs) {
      incomplete = true;
      return;
    }
    // The entire interval since the last event belongs to tools if at least one was open.
    if (open.size) toolMs += next - elapsedMs;
    elapsedMs = next;
  }

  function row(status: Row["status"], active?: Call): Row {
    return {
      sequence: ++sequence,
      elapsedMs,
      phase: active ? "tool" : "turn",
      tool: active && enabled.has(active.tool) ? (names.get(active.tool) ?? null) : null,
      status,
      call: active?.call ?? null,
      callCount,
    };
  }

  function finish(status: "finished" | "limit" | "error" | "interrupted"): Update {
    ended = true;
    const endMs = startedAtMs + elapsedMs;
    const rows = Array.from(open.values(), (active) => row("interrupted", active));
    open.clear();
    incomplete ||= startMs === undefined || rows.length > 0 || status === "interrupted";
    rows.push(row(status));
    return { rows, timing: { startMs: startMs ?? endMs, endMs, toolMs, callCount, incomplete } };
  }

  function observe(event: RuntimeEvent<RuntimeValues>, now: number): Update {
    if (ended) return { rows: [] };
    advance(now);
    switch (event.type) {
      case "session.started":
        if (startMs !== undefined) break;
        startMs = startedAtMs + elapsedMs;
        return { rows: [row("working")] };
      case "tool.requested": {
        if (startMs === undefined || open.has(event.callId)) break;
        const active = { tool: event.tool, call: ++callCount };
        open.set(event.callId, active);
        return { rows: [row("working", active)] };
      }
      case "tool.completed": {
        const active = open.get(event.callId);
        if (!active || active.tool !== event.tool) break;
        open.delete(event.callId);
        const status = event.status === "ok" ? "finished" : event.status === "denied" ? "denied" : "error";
        return { rows: [row(status, active)] };
      }
      case "turn.completed":
        return finish("finished");
      case "turn.limit":
        return finish("limit");
      case "error":
        return finish("error");
      default:
        return { rows: [] };
    }
    incomplete = true;
    return { rows: [] };
  }

  function interrupt(now: number): Update {
    if (ended) return { rows: [] };
    advance(now);
    return finish("interrupted");
  }

  return { observe, interrupt };
}
