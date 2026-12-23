import { createHash } from "node:crypto";
import { ApiError, type CallOptions } from "@acharapakha/factory-contracts/sdk";
import type { Approval } from "./approval-card.ts";
import { changeText } from "./change-text.ts";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { commandLine, PROGRAM } from "./program.ts";
import { ID } from "./receipt-store.ts";

/** The read of the change itself. A server that keeps no changes doesn't offer it. */
export const READ_CHANGE = "GetEntryEvidence";

/** The bytes of the change, or why there are none to show. */
async function stored(client: Client, approvalId: string, memberId: string, expected: string, call: CallOptions) {
  let sent: Awaited<ReturnType<Client["getEntryEvidence"]>>;
  try {
    sent = await client.getEntryEvidence(approvalId, memberId, call);
  } catch (error) {
    if (error instanceof ApiError && error.problem.code !== "POLICY_STORE_UNAVAILABLE") throw error;
    return "change_unreadable";
  }
  const bytes = Buffer.from(sent.bytes, "base64");
  const same = `sha256:${createHash("sha256").update(bytes).digest("hex")}` === expected;
  return same && bytes.length === sent.byteCount ? bytes : "change_differs";
}

function pageOf({ scope, state }: Approval, commit: string, diff: string, bytes: Uint8Array, approve: string): string {
  const { lines, writtenOut, binaryFiles } = changeText(bytes);
  return [
    `Change of approval ${scope.approvalId} (${state})`,
    `Commit: ${commit}`,
    `Diff: ${diff}`,
    `Digest of the card: ${scope.scopeDigest}`,
    ...(binaryFiles ? [`NOT SHOWN: the content of ${binaryFiles} binary file(s). Each one is named below.`] : []),
    ...(writtenOut
      ? [
          `Written out: control, direction and unseen characters, and bytes that are no text, in ${writtenOut} line(s). These lines start with "!". There \\t, \\r, \\u{202e} and \\x{ff} stand for such signs, and \\\\ for one backslash.`,
        ]
      : []),
    "",
    ...lines,
    "",
    // Whoever doesn't see this line doesn't see the whole change.
    `End of the change: ${bytes.length} bytes of commit ${commit}.`,
    `Digest of the card: ${scope.scopeDigest}`,
    ...(state === "pending" ? [`Decide with: ${approve}`] : []),
  ].join("\n");
}

export function diffVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "diff",
    summary: "Show the exact change that <approval> is bound to, before anything is pushed.",
    async run({ args, project }) {
      const [id] = args;
      if (args.length !== 1 || id === undefined || !ID.test(id))
        return { status: "usage", message: `use ${PROGRAM} diff <approval>` };
      return commands.read(project, ["GetApproval", READ_CHANGE], async ({ client }, call) => {
        const view = await client.getApproval(id, call);
        const { approvalId, scopeDigest, steps } = view.scope;
        const diffs = view.bundle.items.filter(({ variant }) => variant === "diff");
        const commits = new Set(steps.map(({ artifactRevision }) => artifactRevision));
        const [diff] = diffs;
        const [commit] = commits;
        if (!diff || diffs.length > 1 || !commit || commits.size > 1) return { status: "refused", code: "no_change" };
        const bytes = await stored(client, approvalId, diff.ref.id, diff.digest, call);
        if (typeof bytes === "string") return { status: "refused", code: bytes };
        return {
          status: "ok",
          pager: true,
          data: {
            approvalId,
            state: view.state,
            commit,
            scopeDigest,
            diffDigest: diff.digest,
            byteCount: bytes.length,
            bytes: bytes.toString("base64"),
          },
          text: pageOf(
            view,
            commit,
            `${diff.ref.id} (${diff.digest})`,
            bytes,
            commandLine(project, "approve", approvalId),
          ),
        };
      });
    },
  };
}
