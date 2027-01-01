import { isDeepStrictEqual } from "node:util";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { currentProposal, manualInstructions, type ProjectEnvironment } from "../environment.ts";
import type { WorkerProfiles } from "../profiles.ts";
import { readProjectYaml } from "../project-yaml.ts";
import type { parseProjectFileWithLaunch } from "./index.ts";

/** Everything that may change in a file without its owner's hand. What isn't named stays. */
export interface ProjectFileChange {
  readonly approveSetup?: string;
  readonly environment?: ProjectEnvironment | null;
  readonly teamIds?: readonly string[];
  readonly model?: string;
  readonly effort?: string;
  readonly modelPool?: WorkerProfiles | null;
  readonly workType?: string;
}

const bindingsKey = "project.bindings.{role}";
type Parse = typeof parseProjectFileWithLaunch;
type Read = Extract<ReturnType<Parse>, { ok: true }>["value"];

export function generatedReviewer(leadProfileId: string, model: string) {
  const profile = { provider: "codex", model, effort: "medium", modelClass: "review" };
  const profileId = `codex-review-${digest(profile).slice(7, 15)}`;
  return {
    profileId,
    profiles: { [profileId]: profile },
    bindings: { lead: { chain: [leadProfileId] }, validator: { chain: [profileId], distinct_provider_from: "lead" } },
  };
}

/** The names that a change gives a project's own Claude profile. The owner didn't choose them. */
const ownName = (projectId: string, id: string) =>
  new RegExp(`^p-${projectId.slice(0, 8)}(?:-[2-9]|-[1-9][0-9]+)?$`).test(id);

/** Compare just the declared profiles. The parser also supplies implicit Claude profiles. */
export function generatedModel(project: Read["project"]) {
  const lead = project.bindings.lead?.chain[0];
  const id = project.bindings.validator?.chain[0];
  if (!lead || !id || project.workType !== "ticket_with_review") return;
  const model = project.profiles[id]?.model;
  if (!model) return;
  const expected = generatedReviewer(lead, model);
  if (!isDeepStrictEqual(project.bindings, expected.bindings)) return;
  const declared = Object.fromEntries(Object.keys(project.profileLines).map((key) => [key, project.profiles[key]]));
  if (lead !== project.profileId) {
    const profile = declared[lead];
    if (!profile || !ownName(project.projectId, lead)) return;
    if (profile.provider !== "claude" || profile.modelClass !== "coding") return;
    delete declared[lead];
  }
  if (isDeepStrictEqual(declared, expected.profiles)) return model;
}

/** What a change must leave alone. Compared at the end, so that a mistake here changes no file. */
function untouched({ project, launch }: Read, environment: ProjectEnvironment | null = launch.environment ?? null) {
  const { trackerStatus: _teams, environment: _previous, ...switches } = launch;
  const { [bindingsKey]: _bindings, ...settings } = project.settings;
  const { projectId, profileId, provider, configuration } = project;
  return { switches, environment: environment ?? undefined, settings, projectId, profileId, provider, configuration };
}

/** What works in this project, or undefined if its owner chose several models or another program. */
function workingProfile({ project: { provider, bindings, profiles, explicit } }: Pick<Read, "project">) {
  const lead = bindings.lead?.chain[0] ? profiles[bindings.lead.chain[0]] : undefined;
  if (!explicit) return lead;
  const alike = Object.entries(bindings).every(([role, binding]) => {
    const profile = binding?.chain.length === 1 && binding.chain[0] ? profiles[binding.chain[0]] : undefined;
    return (
      ["lead", "validator"].includes(role) &&
      !binding?.distinct_provider_from &&
      profile?.provider === provider &&
      profile.model === lead?.model &&
      profile.effort === lead.effort
    );
  });
  return alike ? lead : undefined;
}

export function editableModel({ project }: Pick<Read, "project">) {
  if (project.modelPool) return;
  const lead = project.bindings.lead?.chain[0];
  return generatedModel(project) && lead ? project.profiles[lead] : workingProfile({ project });
}

/**
 * Edits the named values in the owner's file and keeps its comments. A profile name means one model in every project,
 * and a project can't take another name after its first ticket. So if one of the names is `taken` by another
 * project, a new model gets profiles of this project's own, and the roles are bound to them.
 */
export function changeFile(
  parse: Parse,
  text: string,
  { teamIds, model, effort, modelPool, workType, environment, approveSetup }: ProjectFileChange,
  taken: readonly string[],
  defaults: ResolutionInputs,
) {
  const before = parse(text, defaults);
  if (!before.ok) return before;
  const yaml = readProjectYaml(text);
  if (!yaml.ok) return yaml;
  const { doc } = yaml.value;
  const { project, launch } = before.value;
  const shared = Object.keys(project.profiles).some((id) => taken.includes(id));
  const own = ownProfile(project.projectId, taken);

  const previous = launch.environment;
  if (approveSetup !== undefined) {
    if (environment !== undefined || !previous || !currentProposal(previous, approveSetup))
      return err({ code: "stale_setup" });
    environment = { ...previous, instructions: approveSetup };
  } else if (environment?.tools && Object.keys(environment).length === 2 && previous) {
    // A description alone keeps the owner's base and commands, even on a fresh request.
    const { instructions: previousLines, ...rest } = previous;
    const instructions = manualInstructions(previousLines);
    environment = { ...rest, ...environment, ...(instructions && { instructions }) };
  }

  // Only the owner says what commands may read. A change keeps it, also one that removes the rest of the environment,
  // and one that would alter it is refused below.
  if (previous?.readable && environment !== undefined && !environment?.readable)
    environment = { ...(environment ?? { run: previous.run }), readable: previous.readable };
  // Only the owner says that commands run without a container, or no longer do.
  if (environment !== undefined && (environment?.run === "machine") !== (previous?.run === "machine"))
    return err({ code: "changed_other_settings" });
  if (environment === null) doc.delete("environment");
  else if (environment) {
    // Update retained scalars in place so their comments survive replacement.
    const { commands, ...choice } = environment;
    for (const key of ["run", "image", "devcontainer", "dockerfile", "tools", "instructions"] as const) {
      if (choice[key] === undefined) doc.deleteIn(["environment", key]);
      else doc.setIn(["environment", key], choice[key]);
    }
    if (!commands) doc.deleteIn(["environment", "commands"]);
    else {
      if (!launch.environment?.commands) doc.setIn(["environment", "commands"], doc.createNode({}));
      for (const key of ["install", "build", "test"] as const) {
        const path = ["environment", "commands", key];
        if (commands[key] === undefined) doc.deleteIn(path);
        else doc.setIn(path, commands[key]);
      }
    }
  }

  if (teamIds && !isDeepStrictEqual(new Set(teamIds), new Set(project.allowedTeamIds))) {
    doc.set("allowedTeamIds", doc.createNode([...teamIds]));
    const reported = launch.trackerStatus?.teamIds.filter((id) => teamIds.includes(id));
    if (reported?.length) doc.set("trackerStatusTeamIds", doc.createNode(reported));
    else doc.delete("trackerStatusTeamIds");
  }

  const type = workType ?? project.workType;
  const generated = generatedModel(project);
  const lead = project.bindings.lead?.chain[0];
  const working = editableModel(before.value);
  const wanted = { model: model ?? working?.model, effort: effort ?? working?.effort };
  const other = wanted.model !== working?.model || wanted.effort !== working?.effort;
  if (modelPool !== undefined || project.modelPool || (!project.model && !other)) doc.set("workType", type);
  else if (other || type !== project.workType) {
    if (!working) return err({ code: "custom_profiles" });
    doc.set("workType", type);
    const separate = generated
      ? lead !== project.profileId || (other && taken.includes(project.profileId))
      : project.explicit || (other && shared);
    if (separate) {
      const work = defaults.pack.workTypes?.find(({ definition }) => definition.typeId === type);
      if (!work) return err({ code: "unknown_work_type" });
      const bound: Record<string, { chain: string[]; distinct_provider_from?: string }> = {};
      for (const role of new Set(work.stageBindings.map((stage) => stage.primaryRole))) {
        const review = role === "validator";
        if (review && generated) {
          bound[role] = generatedReviewer(own, generated).bindings.validator;
          continue;
        }
        const id = review ? `${own}-review` : own;
        const profile = { provider: project.provider, ...wanted, modelClass: review ? "review" : "coding" };
        for (const [key, value] of Object.entries(profile)) doc.setIn(["profiles", id, key], value);
        bound[role] = { chain: [id] };
      }
      const now = Object.values(bound).flatMap(({ chain }) => chain);
      const then = project.explicit ? Object.values(project.bindings).flatMap((binding) => binding?.chain ?? []) : [];
      for (const id of then) if (id !== project.profileId && !now.includes(id)) doc.deleteIn(["profiles", id]);
      doc.setIn(["settings", bindingsKey], doc.createNode(bound));
    } else {
      doc.set("model", wanted.model);
      doc.set("effort", wanted.effort);
      if (generated && type === "ticket_without_validation") {
        doc.delete("profiles");
        doc.deleteIn(["settings", bindingsKey]);
      }
    }
  }

  if (modelPool === null) doc.delete("modelPool");
  else if (modelPool) doc.set("modelPool", doc.createNode(modelPool));

  const next = doc.toString({ lineWidth: 0 });
  const after = parse(next, defaults);
  if (!after.ok) return after;
  if (!isDeepStrictEqual(untouched(after.value), untouched(before.value, environment)))
    return err({ code: "changed_other_settings" });
  const isNew = Object.hasOwn(after.value.project.profiles, own) && !Object.hasOwn(project.profiles, own);
  return ok({
    /** Printing can move spaces. If no value is new, the owner's own text stays. */
    text: isDeepStrictEqual(chosen(after.value), chosen(before.value)) ? text : next,
    /** The new name in the file, if this change brought it. */
    ...(isNew && { ownProfile: own }),
    tracker: project.configuration.connectors.find(({ port }) => port === "work-source")?.connectorInstanceId,
  });
}

/**
 * The first eight characters tell a factory's few projects apart. A project that was added as a copy of this one has
 * its profiles too, so a later change here needs the next name.
 */
function ownProfile(projectId: string, taken: readonly string[]) {
  const name = `p-${projectId.slice(0, 8)}`;
  for (let id = name, next = 2; ; id = `${name}-${next++}`)
    if (!taken.includes(id) && !taken.includes(`${id}-review`)) return id;
}

/** Without line numbers, which printing can move. */
function chosen({ project, launch }: Read) {
  const { profileLines: _lines, ownerProof: _proof, questionLine: _question, ...rest } = project;
  return { rest, launch };
}
