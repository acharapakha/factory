import { addAbortListener } from "node:events";
import fs, { readdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { TurnExecution } from "@acharapakha/factory-contracts";
import type { SessionHandle, TokenCounts, WorkerRuntime } from "@acharapakha/factory-ports/worker-runtime";
import { isUsage, type TurnUsed } from "../../questions.ts";
import type { SessionHostOptions, Values } from "./bindings.ts";
import { privateParent, Refusal, read, replace } from "./private.ts";

type UsageHost = Pick<SessionHostOptions, "root" | "hostId" | "used" | "report" | "held">;
interface Source {
  readonly profileId: string;
  readonly checkpoint: string;
  readonly before: TurnUsed;
}
type Reread = (profileId: string, checkpoint: string) => Promise<TokenCounts | undefined>;

function add(
  { cacheWriteTokens: previousWrites, atMost: previousAtMost, ...used }: TurnUsed,
  { inputTokens, cachedTokens, cacheWriteTokens, outputTokens }: TokenCounts,
  atMost = false,
): TurnUsed | undefined {
  if (
    inputTokens === undefined ||
    cachedTokens === undefined ||
    outputTokens === undefined ||
    ![inputTokens, cachedTokens, outputTokens].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    cachedTokens > inputTokens ||
    (cacheWriteTokens !== undefined &&
      (!Number.isSafeInteger(cacheWriteTokens) ||
        cacheWriteTokens < 0 ||
        cacheWriteTokens > inputTokens - cachedTokens))
  )
    return undefined;
  const upperBound = previousAtMost === true || atMost;
  const total = {
    ...used,
    newInputTokens: used.newInputTokens + (inputTokens - cachedTokens),
    cachedInputTokens: used.cachedInputTokens + cachedTokens,
    outputTokens: used.outputTokens + outputTokens,
    ...(previousWrites !== undefined &&
      cacheWriteTokens !== undefined && {
        cacheWriteTokens: previousWrites + cacheWriteTokens,
      }),
    ...(upperBound && { atMost: true as const }),
  };
  return isUsage(total) ? total : undefined;
}

const pending = ({ root, hostId }: UsageHost) => join(root, "usage", "pending", hostId);
const record = /^journal-[a-f0-9]{64}\.json$/;
const partial = /^journal-[a-f0-9]{64}\.json\.[a-f0-9-]{36}\.partial$/;

function report(host: UsageHost, code: string) {
  try {
    host.report(code);
  } catch {
    // A failed diagnostic must not interrupt a turn or its usage recovery.
  }
}

async function remove(host: UsageHost, file: string, code = "usage_recovery_failed") {
  await fs.rm(file, { force: true }).catch(() => report(host, code));
}

function newer(known: TurnUsed | undefined, measured: TurnUsed | undefined) {
  return measured &&
    (!known ||
      (measured.newInputTokens >= known.newInputTokens &&
        measured.cachedInputTokens >= known.cachedInputTokens &&
        measured.outputTokens >= known.outputTokens))
    ? measured
    : undefined;
}

function isSource(value: unknown): value is Source {
  return (
    !!value &&
    typeof value === "object" &&
    "before" in value &&
    isUsage(value.before) &&
    "profileId" in value &&
    typeof value.profileId === "string" &&
    "checkpoint" in value &&
    typeof value.checkpoint === "string"
  );
}

async function fromSource(host: UsageHost, source: Source, reread: Reread) {
  try {
    const counts = await reread(source.profileId, source.checkpoint);
    return counts && add(source.before, counts);
  } catch {
    report(host, "usage_read_failed");
  }
}

async function recoverRecord(host: UsageHost, file: string, reread?: Reread): Promise<TurnUsed | undefined> {
  let text: string | undefined;
  try {
    text = await read(file);
  } catch {
    report(host, "usage_recovery_failed");
    if (reread) await fs.rm(file, { force: true });
    else await remove(host, file);
    return;
  }
  if (text === undefined) return;
  let used: unknown;
  try {
    used = JSON.parse(text);
  } catch {
    // A malformed record is discarded like any other invalid value.
  }
  if (isUsage(used)) return used;
  if (
    reread &&
    used &&
    typeof used === "object" &&
    "source" in used &&
    isSource(used.source) &&
    "total" in used &&
    (used.total === null || isUsage(used.total))
  ) {
    // Older checkpoints could still hold just the preceding invocation's total.
    const previous = isDeepStrictEqual(used.total, used.source.before) ? undefined : (used.total ?? undefined);
    const measured = await fromSource(host, used.source, reread);
    // A conflicting native report cannot establish a complete total.
    const final = measured ? newer(previous, measured) : previous;
    try {
      // Close the source durably before another invocation can extend the native record.
      await replace(file, JSON.stringify(final ?? null));
    } catch {
      report(host, "usage_checkpoint_failed");
      await fs.rm(file, { force: true });
      return;
    }
    if (final) return final;
    await remove(host, file);
    return;
  }
  if (used !== null) report(host, "usage_record_invalid");
  await remove(host, file);
}

/** Start with old checkpoints. Only finished streams can add files to this pass. */
export async function recoverUsage(host: UsageHost, reread: Reread) {
  if (host.held) return { retry: async () => {}, send: async () => false, closed: Promise.resolve(false) };
  const usage = join(host.root, "usage");
  const parent = join(usage, "pending");
  const folder = pending(host);
  const files = new Set<string>();
  const discarded: string[] = [];
  let listed = false;
  try {
    await privateParent(usage);
    await privateParent(parent);
    await privateParent(folder);
    for (const name of await readdir(folder)) {
      if (record.test(name)) files.add(join(folder, name));
      else if (partial.test(name)) discarded.push(join(folder, name));
    }
    listed = true;
    // Earlier hosts saved raw events here without a run, generation or turn.
    for (const name of await readdir(usage)) if (record.test(name)) discarded.push(join(usage, name));
  } catch {
    report(host, "usage_recovery_failed");
  }
  async function send(file: string, used: TurnUsed, checkpointed = true) {
    try {
      await host.used(used);
    } catch (error) {
      const retryable = !(error instanceof Refusal);
      if (retryable && checkpointed) files.add(file);
      report(host, "usage_store_failed");
      if (retryable) return false;
    }
    await remove(host, file);
    return true;
  }
  // Resolve startup sources before sending any totals. Store outages must not leave
  // a checkpoint open across a conversation restore.
  const closed = (async () => {
    for (const file of discarded) {
      report(host, "usage_record_invalid");
      await remove(host, file);
    }
    let complete = listed;
    for (const file of files) {
      try {
        if (!(await recoverRecord(host, file, reread))) files.delete(file);
      } catch {
        report(host, "usage_checkpoint_remove_failed");
        files.delete(file);
        complete = false;
      }
    }
    return complete;
  })();
  async function flush() {
    await closed;
    for (const file of files) {
      const used = await recoverRecord(host, file);
      if (used && !(await send(file, used))) break;
      files.delete(file);
    }
  }
  let pass: Promise<void> | undefined;
  const retry = () =>
    (pass ??= flush().finally(() => {
      pass = undefined;
    }));
  void retry();
  return { retry, send, closed };
}

/** Checkpoint the numbers before reading the next event. Publish only once the stream is done or the host restarts. */
export function attemptUsage(
  host: UsageHost,
  { fence, logicalTurn }: TurnExecution,
  journalId: string,
  send: (file: string, used: TurnUsed, checkpointed: boolean) => Promise<boolean>,
) {
  const file = join(pending(host), `${journalId}.json`);
  let total: TurnUsed | undefined = {
    runId: fence.runId,
    generation: fence.generation,
    turn: logicalTurn.logicalTurnSeq,
    newInputTokens: 0,
    cacheWriteTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
  };
  let reported = false;
  let checkpointed = false;
  let published: Promise<boolean> | undefined;

  async function discard() {
    if (checkpointed) await remove(host, file, "usage_checkpoint_remove_failed");
    checkpointed = false;
  }

  async function save(source?: Source) {
    try {
      await replace(file, JSON.stringify(source ? { source, total: reported ? total : null } : total));
      checkpointed = true;
    } catch {
      checkpointed = false;
      report(host, "usage_checkpoint_failed");
      await remove(host, file, "usage_checkpoint_remove_failed");
    }
  }

  return {
    /** Each invocation replaces its own snapshot. A writer's second go adds only its own counts. */
    invocation(profileId: string) {
      const before = total;
      const previouslyReported = reported;
      // Only a measurement of this invocation can make the combined total publishable.
      reported = false;
      let source: Source | undefined;
      async function snapshot(counts: TokenCounts, final?: "exact" | "upper_bound") {
        if (!before || !total) return;
        const measured = add(before, counts, final === "upper_bound");
        if (!measured) {
          // Withdraw the earlier snapshot, keeping the native checkpoint for recovery.
          if (!reported) return;
          reported = false;
          return source ? save(source) : discard();
        }
        if (final === "exact" && reported && !newer(total, measured)) return;
        if (final) source = undefined;
        if (!final && reported && (!newer(total, measured) || isDeepStrictEqual(measured, total))) return;
        reported = true;
        total = measured;
        await save(source);
      }
      return {
        async start(handle: SessionHandle<Values>) {
          try {
            const checkpoint = await handle.measureUsage?.(snapshot);
            if (checkpoint !== undefined && before) {
              source = { profileId, checkpoint, before };
              return save(source);
            }
          } catch {
            report(host, "usage_read_failed");
          }
          // Without a native checkpoint, a crash must not expose the earlier total.
          await discard();
        },
        final: (counts: TokenCounts, quality: "exact" | "upper_bound" = "exact") => snapshot(counts, quality),
        async finish(runtime: WorkerRuntime<Values>, unsent: boolean) {
          if (!total) return;
          if (unsent) {
            total = before;
            reported = previouslyReported;
          } else if (source) {
            const measured = await fromSource(host, source, async (_, checkpoint) => runtime.readUsage?.(checkpoint));
            const latest = newer(reported ? total : undefined, measured);
            if (latest) {
              total = latest;
              reported = true;
            }
          }
          if (!reported) {
            if (!unsent) total = undefined;
            await discard();
          } else if (source || unsent) await save();
        },
      };
    },
    async observe(event: TokenCounts, atMost = false) {
      if (!total) return;
      total = add(total, event, atMost);
      if (total) await save();
      else await discard();
      reported = true;
    },
    /** What the turn used so far, unless an invocation gave no usable numbers. */
    known: () => (reported ? total : undefined),
    publish() {
      if (reported && total) published = send(file, total, checkpointed);
    },
    async settled(signal?: AbortSignal) {
      if (!published || signal?.aborted) return;
      if (!signal) {
        await published;
        return;
      }
      const interrupted = Promise.withResolvers<void>();
      using _listener = addAbortListener(signal, () => interrupted.resolve());
      await Promise.race([published, interrupted.promise]);
    },
  };
}
