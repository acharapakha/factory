import { rename } from "node:fs/promises";
import { join } from "node:path";
import type { Digest, TurnExecution, TurnExecutionResult } from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import type { SessionHostOptions } from "./bindings.ts";
import type { execute } from "./execute.ts";
import { head } from "./materialize.ts";
import { mirrorPath } from "./mirrors.ts";
import { handleOutput } from "./output.ts";
import type { Prepared } from "./prepare.ts";
import { hash, Refusal, requireHost, take } from "./private.ts";
import { checkPush } from "./push.ts";
import { scan, withhold } from "./scan.ts";

/** Until the turn is about to be sealed, the mirror is with the turn's other folders, which every end removes. */
const unsealed = (root: string, id: string) => join(root, "turns", `${id}.git`);
export const keepMirror = (root: string, id: string) => rename(unsealed(root, id), mirrorPath(root, id));

/** Every text as it is, since JSON writes a quote or a line end differently. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
}

async function freeze(host: SessionHostOptions, p: Prepared, request: TurnExecution, id: string, revision: string) {
  const { resources, content, folders } = p;
  requireHost(
    content.workspace && folders.workspace && resources.plan.workspace === "isolated_clone",
    "workspace_missing",
  );
  const { repository, baseRevision } = content.workspace;
  let summaryDigest: Digest | undefined;
  const checked = await checkPush(
    {
      ...p.output,
      stage: async (summary, diff) => {
        summaryDigest = hash(canonicalJson(JSON.parse(JSON.stringify(summary))));
        await host.stage(id, summary, diff, mirrorPath(host.root, id), summaryDigest);
      },
    },
    {
      ...(await host.policy(request, revision)),
      repository,
      baseRevision,
      headRevision: revision,
      sourceBranch: "work",
      runPath: folders.workspace,
      mirrorPath: unsealed(host.root, id),
    },
  );
  if (!checked.ok) throw new Refusal(checked.error.kind);
  requireHost(summaryDigest, "summary_missing");
  return summaryDigest;
}

export async function finish(
  host: SessionHostOptions,
  p: Prepared,
  request: TurnExecution,
  journalId: string,
  { end, quota, usage }: Awaited<ReturnType<typeof execute>>,
) {
  const { resources, content, box, output } = p;
  requireHost(!resources.errors.length, "turn_cleanup_failed");
  const { logicalTurn, fence } = request;
  const facts = end.type === "turn.completed" ? await host.facts(request, usage, journalId) : undefined;
  const turnOutcome =
    facts?.waiting || (end.type === "turn.completed" && end.stopReason === "waiting")
      ? "waiting_for"
      : end.type === "turn.completed" && end.stopReason === "end"
        ? "result"
        : "continue";
  const final = turnOutcome === "result";
  if (final) {
    await resources.closeTools();
    requireHost(!resources.errors.length, "tools_close_failed");
  }
  let wipCommit: string | undefined;
  let summaryDigest: Digest | undefined;
  if (content.workspace) {
    const { baseRevision: base, start } = content.workspace;
    const revision = await head(box, base);
    // What an earlier attempt committed is not the work of this one.
    if (revision !== base && revision !== start?.headRevision) {
      requireHost(resources.plan.workspace === "isolated_clone", "validator_changed");
      wipCommit = revision;
    } else if (final && resources.plan.workspace === "isolated_clone") host.report("no_commit");
  }
  if (final) {
    const stopped = take(await host.containers.stop(box.containerId, box.scope, { timeoutMs: 0 }), "stop_failed");
    requireHost(stopped.exitCode !== null, "stop_unconfirmed");
    if (wipCommit) summaryDigest = await freeze(host, p, request, journalId, wipCommit);
  }
  const common = { logicalTurn, fence, ...(wipCommit && { wipCommit }), ...(quota && { quotaObservation: quota }) };
  let result: TurnExecutionResult;
  if (end.type === "turn.limit") {
    result = {
      ...common,
      variant: "limit_hit",
      kind: end.kind,
      ...(end.resetsAt !== null && { resetsAt: end.resetsAt }),
    };
  } else {
    requireHost(facts, "facts_missing");
    if (facts.validatorOutput) {
      const bytes = facts.validatorOutput;
      requireHost(bytes.length <= 65536, "validator_output_too_large");
      take(
        await handleOutput(output, { kind: "artifact", byteLength: bytes.length, chunks: [bytes] }),
        "validator_output_withheld",
      );
    }
    result = {
      ...common,
      variant: "completed",
      journalRef: journalId,
      journalDigest: hash(""),
      consumedDeliveryIds: request.deliveryIds,
      stagedRequests: facts.stagedRequests,
      failureObservations: facts.failureObservations,
      stopReason: end.stopReason,
      turnOutcome,
      usageRef: journalId,
    };
  }
  const bytes = Buffer.from([JSON.stringify(result), ...texts(result)].join("\n"));
  const reason = await scan(output, bytes);
  if (reason) {
    await withhold(output, bytes, reason);
    throw new Refusal("result_withheld");
  }
  return { result, summaryDigest, final };
}
