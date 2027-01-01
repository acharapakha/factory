import { tmuxAttachView } from "@acharapakha/factory-connectors/attach-tmux";
import { type ActivityEvent, ApiError, type ClientOptions, createClient } from "@acharapakha/factory-contracts/sdk";

type Snapshot = Extract<ActivityEvent, { kind: "snapshot" }>["snapshot"];
type Row = Extract<ActivityEvent, { kind: "row" }>["row"];

// The wire vocabulary can grow. Never pass an unrecognized name to the renderer.
const phases = new Set([
  "requested",
  "provisioning",
  "suspended",
  "idle",
  "in_turn",
  "awaiting_approval",
  "awaiting_input",
  "recovering",
  "stopping",
  "stopped",
  "attached",
  "admitting",
]);
const tools = new Set([
  "read_file",
  "write_file",
  "edit_file",
  "search",
  "run",
  "handoff",
  "handoff_reasons",
  "evidence_read",
  "get_work_context",
  "pipeline_read",
  "record_evidence",
]);

function header({ role, turn, phase, freshness }: Snapshot) {
  return {
    role: role === "writer" || role === "reviewer" || role === "researcher" ? role : "unknown",
    ...(turn === null ? {} : { counters: { turn } }),
    phase: phases.has(phase) ? phase : "unknown",
    status: freshness,
  };
}

function action({ sequence, elapsedMs, phase, tool, status, call, callCount }: Row) {
  return {
    elapsedMs,
    ...(phase === "tool" ? { tool: tool && tools.has(tool) ? tool : null } : { phase }),
    status,
    counters: { ...(call === null ? {} : { call }), calls: callCount },
    sequence,
  };
}

export async function watch(
  binding: ClientOptions & { commands?: boolean },
  runId: string,
  root: string,
  stop: AbortController,
  createView = tmuxAttachView<string, null>,
) {
  const { signal } = stop;
  const client = createClient({ ...binding, signal, onDeprecation: () => {} });
  // Open and renewal run independently of the stream. Pin the first real attempt seen by either.
  let attempt: Pick<Snapshot, "attemptId" | "generation"> | undefined;
  let result = "viewer_unavailable";
  function finish(reason: string) {
    if (!signal.aborted) {
      result = reason;
      stop.abort();
    }
    return false;
  }
  function current({ attemptId, generation, phase }: Snapshot) {
    if (attempt && (attemptId !== attempt.attemptId || generation !== attempt.generation)) {
      return finish("attempt_superseded");
    }
    if (["completed", "failed", "cancelled", "superseded"].includes(phase)) {
      return finish(attempt ? "closed" : "run_ended");
    }
    if (attemptId !== null) attempt ??= { attemptId, generation };
    return !signal.aborted;
  }

  const view = createView({
    root,
    authority: {
      async check(_, target) {
        try {
          // Record a failed read before the connector's one-second grant deadline.
          return current(await client.getRunActivity(target, { timeoutMs: 800 }));
        } catch (error) {
          return finish(
            error instanceof ApiError && ["access_denied", "unauthenticated"].includes(error.problem.code)
              ? "access_denied"
              : "request_failed",
          );
        }
      },
    },
  });
  const started = await view.start(runId);
  if (!started.ok) return result;
  const handle = started.value;
  try {
    const opened = await view.open(handle, null, { fd: 0, term: process.env.TERM ?? "" });
    if (!opened.ok) return result;
    const viewer = opened.value;
    result = "viewer_ended";
    void viewer.ended.then((end) => {
      finish(end === "detached" ? "closed" : result);
    });
    let displayedTurn: Snapshot["turn"] | undefined;
    // A slow optional read must not hold up activity or grant renewal.
    async function refreshCommand({ turn, asOf }: Snapshot) {
      const command = await client.getRunCommand(runId, { timeoutMs: 800 }).then(
        (answer) => {
          if (answer.turn !== turn) return "failed" as const;
          const { snapshot } = answer;
          if (!snapshot || snapshot.end) return snapshot;
          return { ...snapshot, elapsedMs: Math.max(0, Date.parse(asOf) - Date.parse(snapshot.startedAt)) };
        },
        () => "failed" as const,
      );
      if (!signal.aborted && turn === displayedTurn && !view.append(handle, { command }).ok) finish("viewer_ended");
    }
    try {
      let lastHeader = "";
      for await (const event of client.watchRunActivity(runId)) {
        if (signal.aborted) break;
        switch (event.kind) {
          case "snapshot": {
            if (!current(event.snapshot)) return result;
            if (binding.commands) {
              const { turn } = event.snapshot;
              if (displayedTurn !== undefined && displayedTurn !== turn && !view.append(handle, { command: null }).ok)
                return "viewer_ended";
              displayedTurn = turn;
              void refreshCommand(event.snapshot);
            }
            const row = header(event.snapshot);
            const key = JSON.stringify(row);
            if (key === lastHeader) continue;
            const { startedAt, asOf } = event.snapshot;
            const clock = startedAt ? { elapsedMs: Math.max(0, Date.parse(asOf) - Date.parse(startedAt)) } : {};
            if (!view.append(handle, { ...row, ...clock }).ok) return "viewer_ended";
            if (!binding.commands && !lastHeader && !view.append(handle, { command: "unsupported" }).ok)
              return "viewer_ended";
            lastHeader = key;
            break;
          }
          case "row":
            if (!view.append(handle, action(event.row)).ok) return "viewer_ended";
            break;
          case "gap":
            if (!view.append(handle, { status: "gap", counters: { after: event.after, before: event.before } }).ok)
              return "viewer_ended";
            break;
          case "end":
            if (event.reason === "ended") return "closed";
            if (event.reason === "denied") return "access_denied";
            if (event.reason === "replaced") return "attempt_superseded";
            return "request_failed";
        }
      }
      return result;
    } finally {
      await view.close(viewer);
    }
  } finally {
    stop.abort();
    await view.stop(handle);
  }
}
