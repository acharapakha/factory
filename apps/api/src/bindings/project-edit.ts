// The launcher's step that writes the next version of a project's file. It changes no project and opens no database.
import { dirname } from "node:path";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import { changeProjectFile, machineDefaults } from "@acharapakha/factory-features/projects/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { type Discovery, replace, team } from "./project-find.ts";
import { type Env, ownerLogin, SetupProblem } from "./project-operator.ts";
import {
  isChange,
  isProjectRequestProblem,
  type ProjectRequestProblem,
  readRequest,
  requestKey,
  requestPaths,
} from "./project-requests.ts";

/** What the edit wrote, for the launcher. A refusal leaves no next version behind. */
export type Edited =
  { ok: true; ownProfile?: string } | ({ ok: false } & Pick<ProjectRequestProblem, "code" | "matches">);

export const editUsage = "project edit <request> [profile of another project...]";

export async function editProject(
  args: readonly string[],
  env: Env,
  readFile: (path: string) => Promise<string>,
  outside: Partial<Discovery>,
) {
  const [file, ...taken] = args;
  if (!file) throw new SetupProblem(`Use ${editUsage}`);
  const owner = await ownerLogin(env);
  const request = readRequest(file);
  if (!request || !isChange(request) || request.instanceId !== owner.actor.instanceId)
    throw new SetupProblem("Invalid project change.");
  const { draft, found, earlier } = requestPaths(dirname(file), requestKey(request));
  const answer = async (result: Edited) => {
    if (!result.ok) await replace(draft, null);
    await replace(found, JSON.stringify(result));
    return "Project edit complete.";
  };

  const { linearTeams, projectId: _, expectedRevision: _seen, ...change } = request.change;
  const trackerIds = new Set<string>();
  const teamIds: string[] = [];
  for (const name of linearTeams ?? []) {
    const linear = await (outside.team ?? team)(name, env);
    if (!linear.ok) {
      const matches = "matches" in linear ? { matches: [...linear.matches] } : {};
      const problem = { code: linear.code, ...matches };
      return answer({
        ok: false,
        ...(isProjectRequestProblem({ step: "checking", ...problem }) ? problem : { code: linear.code }),
      });
    }
    trackerIds.add(linear.settings.connectorInstanceId);
    teamIds.push(...linear.settings.allowedTeamIds);
  }

  const packs = await loadPacks();
  const { entries, refused } = await loadOwnWorkTypes(
    env.FACTORY_OWN_ROOT,
    packs,
    whyOwnWorkTypeCannotRun,
    console.error,
  );
  const workTypes = [...packs.workTypes.filter(({ definition }) => !refused.has(definition.typeId)), ...entries];
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, { ...packs, workTypes });
  const result = changeProjectFile(
    await readFile(earlier),
    { ...change, ...(linearTeams && { teamIds: [...new Set(teamIds)] }) },
    taken,
    defaults,
  );
  if (!result.ok) {
    const { code } = result.error;
    if (code === "custom_profiles") return answer({ ok: false, code });
    console.error(`The project file can't take this change: ${code}`);
    return answer({ ok: false, code: "setup_failed" });
  }
  // The login of the plugin can belong to another organization than the project.
  if ([...trackerIds].some((id) => id !== result.value.tracker)) return answer({ ok: false, code: "team_not_found" });
  await replace(draft, result.value.text);
  const { ownProfile } = result.value;
  return answer({ ok: true, ...(ownProfile && { ownProfile }) });
}
