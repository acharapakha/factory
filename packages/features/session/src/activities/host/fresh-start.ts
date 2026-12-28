import { addAbortListener } from "node:events";
import type { AssemblyReceipt } from "@acharapakha/factory-contracts";
import type { SessionHostOptions } from "./bindings.ts";
import type { Prepared } from "./prepare.ts";
import { scan, withhold } from "./scan.ts";
import { commandRunner, type Sandbox } from "./workspace-tools/container.ts";

const limitMs = 30_000;
const maxBytes = 8 * 1024 * 1024;

// Start with the tracked files at HEAD, then include edits, deletions and new files without touching the real index.
const capture = `exec 2>/dev/null
dir=$(mktemp -d /tmp/index.XXXXXXXX)
trap 'rm -rf "$dir"' EXIT
export GIT_INDEX_FILE="$dir/index" GIT_CONFIG_GLOBAL=/dev/null GIT_NO_REPLACE_OBJECTS=1
workspace_git() { git -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"; }
workspace_git read-tree HEAD
workspace_git add -A
workspace_git diff --cached --binary --no-color --no-ext-diff --no-textconv --no-renames "$1" --`;

interface Earlier {
  projectId: string;
  assignmentId: string;
  revision: string | undefined;
  reason: "progress_silent" | "progress_loop";
  patch?: Uint8Array;
}

export function freshStarts(host: SessionHostOptions) {
  const held = new Map<string, Earlier>();

  async function keep(p: Prepared, reason: Earlier["reason"], signal: AbortSignal) {
    const { projectId, assignmentId, runId } = p.receipt;
    const revision = p.revision;
    const earlier: Earlier = { projectId, assignmentId, revision, reason };
    if (revision && p.content.writer && p.resources.plan.workspace === "isolated_clone") {
      const result = await commandRunner(p.box).run(
        {
          argv: ["sh", "-ec", capture, "sh", revision],
          workdir: "/workspace",
          limitMs,
          keep: { head: maxBytes, tail: 0 },
        },
        signal,
      );
      if (
        signal.aborted ||
        result.kind !== "exited" ||
        result.exitCode !== 0 ||
        result.outOfMemory ||
        result.output.dropped
      )
        return;
      const patch = result.output.head;
      if (patch.length) {
        const cancelled = Promise.withResolvers<void>();
        const until = AbortSignal.any([signal, AbortSignal.timeout(limitMs)]);
        using _listener = addAbortListener(until, () => cancelled.resolve());
        const finding = await Promise.race([scan(p.output, patch), cancelled.promise]);
        if (finding) {
          await Promise.race([withhold(p.output, patch, finding), cancelled.promise]);
          return;
        }
        if (until.aborted) return;
        earlier.patch = patch;
      }
    }
    if (signal.aborted) return;
    held.set(runId, earlier);
    // A cancelled run may never return for its patch.
    const oldest = held.keys().next().value;
    if (held.size > 8 && oldest !== undefined) held.delete(oldest);
  }

  async function take(receipt: AssemblyReceipt, revision: string | undefined, writer: Sandbox | undefined) {
    const { runId, projectId, assignmentId } = receipt;
    const earlier = held.get(runId);
    held.delete(runId);
    if (
      !earlier ||
      earlier.projectId !== projectId ||
      earlier.assignmentId !== assignmentId ||
      earlier.revision !== revision
    )
      return;
    const why = earlier.reason === "progress_silent" ? "showed no activity" : "repeated the same failing call";
    let note = `The earlier attempt was stopped because it ${why}.`;
    if (writer && earlier.patch) {
      const result = await commandRunner(writer)
        .run(
          {
            argv: ["git", "apply", "--whitespace=nowarn", "-"],
            stdin: earlier.patch,
            workdir: "/workspace",
            limitMs,
            keep: { head: 0, tail: 0 },
          },
          AbortSignal.timeout(limitMs),
        )
        .catch(() => undefined);
      if (result?.kind === "exited" && result.exitCode === 0)
        note += " Its work is in /workspace as uncommitted changes.";
      else {
        try {
          host.report("progress_apply_failed");
        } catch {
          // A diagnostic must not prevent a fresh start.
        }
      }
    }
    return `${note} Check the work, go on from there and take a different step.`;
  }
  return { keep, take };
}
