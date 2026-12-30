import { fileURLToPath } from "node:url";
import type { workspaceEditor } from "@acharapakha/factory-connectors/workspace-clone";
import {
  type ClientPrincipal,
  type OpenRunFolderResult,
  type RunActions,
  validateOpenRunFolderInput,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { readRunState, readTogether } from "@acharapakha/factory-platform-db";
import { openForOwner, type Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { isWorking } from "./work.ts";

const cli = fileURLToPath(new URL("../../../cli/src/main.ts", import.meta.url));
const quote = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;
const warning =
  "These are the agent's own files. It may see and overwrite your changes. Keep the editor in restricted mode.";
const roles = { wrote: "writer", reviewed: "reviewer", planned: "researcher", helped: "helper" };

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
        const run = await readRunState(context, id);
        if (run?.state.runId !== id) return;
        const working = viewing && run.active && !run.terminal && isWorking(run.state.tag);
        return {
          projectId,
          runId: id,
          canOpen: folders.supported && (await folders.exists(projectId, id)),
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
        if (!selected && !runId) {
          // Only fall back to another run when nobody is working.
          for (const run of runs.toReversed()) {
            if (await folders.exists(project, run.runId)) {
              selected = run;
              break;
            }
          }
        }
        if (!selected)
          return refused(runId ? "This item has no such run." : "This item has no remaining workspace folder.");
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
