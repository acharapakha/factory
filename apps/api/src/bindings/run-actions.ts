import { fileURLToPath } from "node:url";
import type { workspaceEditor } from "@acharapakha/factory-connectors/workspace-clone";
import {
  type ClientPrincipal,
  type OpenRunFolderResult,
  type RunActions,
  type RunId,
  validateOpenRunFolderInput,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { type ProjectContext, readRunItem, readRunState, readTogether } from "@acharapakha/factory-platform-db";
import { openForOwner, type Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { isWorking, terminal } from "./work.ts";

const cli = fileURLToPath(new URL("../../../cli/src/main.ts", import.meta.url));
const quote = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;
const warning =
  "These are the agent's own files. It may see and overwrite your changes. Keep the editor in restricted mode.";
const roles = { wrote: "writer", reviewed: "reviewer", planned: "researcher", helped: "helper" };

async function folderStatus(context: ProjectContext, id: RunId, itemId?: string) {
  // Resume reports idle before restoration. Only a provisioned attempt can reserve an executable turn.
  const item = itemId ?? (await readRunItem(context, id));
  const turns = item ? await readTogether(context, (read) => read.itemAttemptUsage(item)) : [];
  const run = await readRunState(context, id);
  if (run?.state.runId === id && run.fence.runId === id) {
    const state = run.state.tag;
    if (terminal.includes(state)) return { run, reason: "This run has already ended." };
    const heldTurn = turns.some((turn) => turn.runId === id && turn.generation === run.fence.generation);
    const provisioned = heldTurn || (run.state.tag === "suspended" && run.state.provisioned);
    if (run.active && !run.terminal && provisioned && state !== "provisioning" && state !== "recovering")
      return { run };
  }
  return { run, reason: "This agent's folder is still being prepared." };
}

export function runActionBindings(
  db: Repositories,
  ownsInstance: (caller: ClientPrincipal) => Promise<boolean>,
  folders: ReturnType<typeof workspaceEditor>,
  viewing: boolean,
): readonly Binding[] {
  async function owner(caller: ClientPrincipal, project: string) {
    if (caller.verifiedOwnerChannel && (await ownsInstance(caller))) return openForOwner(db, caller, project);
  }

  return [
    [
      "GetRunActions",
      async (caller, _input, { projectId, id }) => {
        if (!validateProjectId(projectId) || !validateRunId(id)) return;
        const context = await owner(caller, projectId);
        if (!context) return;
        const { run, reason } = await folderStatus(context, id);
        if (run?.state.runId !== id) return;
        const working = viewing && run.active && !run.terminal && isWorking(run.state.tag);
        return {
          projectId,
          runId: id,
          canOpen: folders.supported && !reason && (await folders.exists(projectId, id)),
          ...(working && {
            attachCommand: [process.execPath, cli, "--project", projectId, "attach", id].map(quote).join(" "),
          }),
        } satisfies RunActions;
      },
    ],
    [
      "OpenRunFolder",
      async (caller, input, _params, _stepUp, check, _clean, checkLogin) => {
        if (!validateOpenRunFolderInput(input)) throw new OperationProblem("invalid_request");
        const { requestId, targetProjectId: project, itemId, runId, editor } = input;
        const context = await owner(caller, project);
        if (!context) return;
        if (!check || !checkLogin) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
        await check();
        const runs = await readTogether(context, (read) => read.itemRuns(itemId));
        const refused = (reason: string): OpenRunFolderResult => ({
          requestId,
          answer: { variant: "refused", reason },
        });
        const candidates = runs.filter((run) => (runId ? run.runId === runId : isWorking(run.state)));
        if (candidates.length > 1) {
          const choices = candidates.map(({ program, part, runId }) =>
            [program ?? "unknown", part ? roles[part] : "agent", runId].join(" "),
          );
          return refused(`Choose a working agent by run ID from ${choices.join(", ")}.`);
        }
        let selected = candidates[0];
        if (!selected) {
          if (runId) return refused("This item has no such run.");
          selected = runs.findLast((run) => !terminal.includes(run.state));
          if (!selected || !(await folders.exists(project, selected.runId)))
            return refused("This item has no remaining workspace folder.");
        }
        const { reason } = await folderStatus(context, selected.runId, itemId);
        if (reason) return refused(reason);
        await checkLogin();
        const result = await folders.open(project, selected.runId, editor);
        if (result.reason !== undefined) return refused(result.reason);
        return {
          requestId,
          answer: { variant: "opened", runId: selected.runId, editor: result.editor, warning },
        } satisfies OpenRunFolderResult;
      },
    ],
  ];
}
