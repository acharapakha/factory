// The launcher's step that writes the next version of a project's file. It changes no project and opens no database.
import { dirname } from "node:path";
import {
  changeProjectFile,
  editableModel,
  type ProjectFileChange,
  parseProjectFile,
  selectedModelProfiles,
} from "@acharapakha/factory-features/projects/api";
import { type Discovery, replace, searchTeam, type TeamProblem } from "./project-find.ts";
import { acceptsModelChoice, modelDiscovery, projectEditDefaults } from "./project-models.ts";
import { type Env, ownerLogin, SetupProblem } from "./project-operator.ts";
import { isChange, isProjectRequestProblem, readRequest, requestKey, requestPaths } from "./project-requests.ts";
import { describeProjectTeams } from "./project-ticket-settings.ts";
import { loadTrackers, trackerNamed, trackers } from "./trackers.ts";

/** What the edit wrote, for the launcher. A refusal leaves no next version behind. */
export type Edited = { ok: true; ownProfile?: string } | (TeamProblem & { missingRoles?: readonly string[] });

export const editUsage = "project edit <request> [profile of another project...]";

const trackerForChange = async (connector: string, env: Env, outside: Partial<Discovery>) =>
  outside.trackers
    ? trackerNamed(outside.trackers, connector)
    : (trackerNamed(trackers(env), connector) ?? trackerNamed(await loadTrackers(env), connector));

export async function changeTeamLookup(connector: string, env: Env, outside: Partial<Discovery>) {
  if (outside.team) return outside.team;
  const entry = await trackerForChange(connector, env, outside);
  return async (name: string) => {
    // Linear supplies the same matches and refusal codes as it did before trackers were selectable.
    if (entry?.id === "connector-linear") return (await entry.find?.(name)) ?? { ok: false, code: "linear_login" };
    return entry ? searchTeam(entry, name) : ({ ok: false, code: "team_not_found" } as const);
  };
}

export async function editProject(
  args: readonly string[],
  env: Env,
  readFile: (path: string) => Promise<string>,
  outside: Partial<Discovery>,
  discover = modelDiscovery(env),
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

  const { linearTeams, teams, projectId: _, expectedRevision: _seen, modelSelection, ...change } = request.change;
  const changingTeams = teams !== undefined || linearTeams !== undefined;
  const defaults = await projectEditDefaults(env);
  const text = await readFile(earlier);
  if (change.model !== undefined || change.effort !== undefined) {
    const parsed = parseProjectFile(text, defaults);
    if (!parsed.ok) return answer({ ok: false, code: "setup_failed" });
    if (!editableModel({ project: parsed.value })) return answer({ ok: false, code: "custom_profiles" });
    if (!acceptsModelChoice(parsed.value, await discover(), change))
      return answer({ ok: false, code: "model_choice_unavailable" });
  }
  let modelPool: ProjectFileChange["modelPool"];
  if (modelSelection === null) modelPool = null;
  else if (modelSelection) {
    const keys = new Set(modelSelection.map(({ provider, model }) => JSON.stringify([provider, model])));
    if (keys.size !== modelSelection.length) return answer({ ok: false, code: "model_choice_unavailable" });
    modelPool = selectedModelProfiles((await discover()).offered, modelSelection);
    if (!modelPool) return answer({ ok: false, code: "model_choice_unavailable" });
  }
  const teamIds = new Set<string>();
  let differentWorkspace = false;
  if (changingTeams) {
    const parsed = parseProjectFile(text, defaults);
    if (!parsed.ok) {
      console.error(`The project file can't take this change: ${parsed.error.code}`);
      return answer({ ok: false, code: "setup_failed" });
    }
    const tracker = parsed.value.configuration.connectors.find(({ port }) => port === "work-source");
    if (!tracker) return answer({ ok: false, code: "team_not_found" });
    const newIds = (teams ?? []).map(({ id }) => id).filter((id) => !parsed.value.allowedTeamIds.includes(id));
    if (newIds.length) {
      const entry = await trackerForChange(tracker.connector, env, outside);
      const found = await describeProjectTeams(entry ? [entry] : [], tracker, newIds, async () => true);
      if (found.some(({ name }) => name === undefined)) return answer({ ok: false, code: "tracker_unreadable" });
    }
    for (const { id } of teams ?? []) teamIds.add(id);
    const findTeam = linearTeams && (await changeTeamLookup(tracker.connector, env, outside));
    if (findTeam)
      for (const name of linearTeams) {
        const team = await findTeam(name);
        if (!team.ok) {
          const { code } = team;
          const problem = { code, ...("matches" in team && { matches: [...team.matches] }) };
          return answer({
            ok: false,
            ...(isProjectRequestProblem({ step: "checking", ...problem }) ? problem : { code }),
          });
        }
        differentWorkspace ||=
          team.settings.connector !== tracker.connector ||
          team.settings.connectorInstanceId !== tracker.connectorInstanceId;
        for (const id of team.settings.allowedTeamIds) teamIds.add(id);
      }
  }
  const result = changeProjectFile(
    text,
    { ...change, ...(modelPool !== undefined && { modelPool }), ...(changingTeams && { teamIds: [...teamIds] }) },
    taken,
    defaults,
  );
  if (!result.ok) {
    const { code } = result.error;
    if (code === "custom_profiles") return answer({ ok: false, code });
    if ("missingRoles" in result.error && Array.isArray(result.error.missingRoles))
      return answer({ ok: false, code: "model_choice_unavailable", missingRoles: result.error.missingRoles });
    console.error(`The project file can't take this change: ${code}`);
    return answer({ ok: false, code: "setup_failed" });
  }
  if (
    modelSelection &&
    modelPool &&
    modelSelection.some(
      ({ provider, model }) =>
        !Object.values(modelPool).some((profile) => profile.provider === provider && profile.model === model),
    )
  )
    return answer({ ok: false, code: "model_choice_unavailable" });
  // Report lookup and file-edit refusals before a workspace mismatch, as in the Linear edit.
  if (differentWorkspace) return answer({ ok: false, code: "team_not_found" });
  await replace(draft, result.value.text);
  const { ownProfile } = result.value;
  return answer({ ok: true, ...(ownProfile && { ownProfile }) });
}
