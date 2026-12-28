import { isDeepStrictEqual } from "node:util";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { ownReviewer } from "../profiles.ts";
import { mapping, readProjectYaml } from "../project-yaml.ts";
import type { parseProjectFileWithLaunch } from "./index.ts";

/** Everything that may change in a file without its owner's hand. What isn't named stays. */
export interface ProjectFileChange {
  readonly teamIds?: readonly string[];
  readonly model?: string;
  readonly effort?: string;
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

/**
 * Codex writes, too. The first writer keeps its place, and each reviewer follows for what the other one wrote. The
 * effort is the one that the isolation check ran with.
 */
export function generatedRoles(leadProfileId: string, model: string) {
  const reviewer = generatedReviewer(leadProfileId, model);
  const profile = { provider: "codex", model, effort: "medium", modelClass: "coding" };
  const writerId = `codex-write-${digest(profile).slice(7, 15)}`;
  return {
    profiles: { ...reviewer.profiles, [writerId]: profile },
    bindings: {
      lead: { chain: [leadProfileId, writerId] },
      validator: { ...reviewer.bindings.validator, chain: [reviewer.profileId, ownReviewer(leadProfileId)] },
    },
  };
}

/** The names that a change gives a project's own Claude profile. The owner didn't choose them. */
const ownName = (projectId: string, id: string) =>
  new RegExp(`^p-${projectId.slice(0, 8)}(?:-[2-9]|-[1-9][0-9]+)?$`).test(id);

/** Compare just the declared profiles. The parser also supplies implicit Claude profiles. */
function modelOf(project: Read["project"], roles: typeof generatedReviewer | typeof generatedRoles) {
  const lead = project.bindings.lead?.chain[0];
  const id = project.bindings.validator?.chain[0];
  if (!lead || !id || project.workType !== "ticket_with_review") return;
  const model = project.profiles[id]?.model;
  if (!model) return;
  const expected = roles(lead, model);
  if (!isDeepStrictEqual(project.bindings, expected.bindings)) return;
  const declared = Object.fromEntries(Object.keys(project.profileLines).map((key) => [key, project.profiles[key]]));
  if (lead !== project.profileId) {
    const profile = declared[lead];
    if (!profile || !ownName(project.projectId, lead)) return;
    if (profile.provider !== "claude" || profile.modelClass !== "coding") return;
    delete declared[lead];
    // Only the primary profile has an implicit reviewer.
    const reviewer = ownReviewer(lead);
    if (expected.bindings.validator.chain.includes(reviewer)) {
      if (!isDeepStrictEqual(declared[reviewer], { ...profile, modelClass: "review" })) return;
      delete declared[reviewer];
    }
  }
  if (isDeepStrictEqual(declared, expected.profiles)) return model;
}

/** The Codex model of a file with only the generated reviewer. */
export const generatedModel = (project: Read["project"]) => modelOf(project, generatedReviewer);

/** The same for a file with Codex in both roles. */
export const generatedWriter = (project: Read["project"]) => modelOf(project, generatedRoles);

/** What a change must leave alone. Compared at the end, so that a mistake here changes no file. */
function untouched({ project, launch }: Read) {
  const { trackerStatus: _teams, ...switches } = launch;
  const { [bindingsKey]: _bindings, ...settings } = project.settings;
  const { projectId, profileId, provider, configuration } = project;
  return { switches, settings, projectId, profileId, provider, configuration };
}

/** What works in this project, or undefined if its owner chose several models or another program. */
function workingProfile({ project: { bindings, profiles, explicit } }: Read) {
  const lead = bindings.lead?.chain[0] ? profiles[bindings.lead.chain[0]] : undefined;
  if (!explicit) return lead;
  const alike = Object.entries(bindings).every(([role, binding]) => {
    const profile = binding?.chain.length === 1 && binding.chain[0] ? profiles[binding.chain[0]] : undefined;
    return (
      ["lead", "validator"].includes(role) &&
      !binding?.distinct_provider_from &&
      profile?.provider === "claude" &&
      profile.model === lead?.model &&
      profile.effort === lead.effort
    );
  });
  return alike ? lead : undefined;
}

/**
 * Edits the named values in the owner's file and keeps its comments. A profile name means one model in every project,
 * and a project can't take another name after its first ticket. So if one of the names is `taken` by another
 * project, a new model gets profiles of this project's own, and the roles are bound to them.
 */
export function changeFile(
  parse: Parse,
  text: string,
  { teamIds, model, effort, workType }: ProjectFileChange,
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

  if (teamIds && !isDeepStrictEqual(new Set(teamIds), new Set(project.allowedTeamIds))) {
    doc.set("allowedTeamIds", doc.createNode([...teamIds]));
    const reported = launch.trackerStatus?.teamIds.filter((id) => teamIds.includes(id));
    if (reported?.length) doc.set("trackerStatusTeamIds", doc.createNode(reported));
    else doc.delete("trackerStatusTeamIds");
  }

  const type = workType ?? project.workType;
  const writer = generatedWriter(project);
  const generated = writer ?? generatedModel(project);
  const lead = project.bindings.lead?.chain[0];
  const working = generated && lead ? project.profiles[lead] : workingProfile(before.value);
  const wanted = { model: model ?? working?.model, effort: effort ?? working?.effort };
  const other = wanted.model !== working?.model || wanted.effort !== working?.effort;
  // A profile that stays the same keeps its name, unless the reviewer that it needs has a name of another project.
  const stays =
    !other &&
    lead !== undefined &&
    ownName(project.projectId, lead) &&
    (type === "ticket_without_validation" || !taken.includes(`${lead}-review`));
  const own = stays ? lead : ownProfile(project.projectId, taken);
  if (other || type !== project.workType) {
    if (!working) return err({ code: "custom_profiles" });
    doc.set("workType", type);
    const separate = generated
      ? lead !== project.profileId || (other && taken.includes(project.profileId))
      : project.explicit || (other && shared);
    if (separate) {
      const work = defaults.pack.workTypes?.find(({ definition }) => definition.typeId === type);
      if (!work) return err({ code: "unknown_work_type" });
      const bound: Record<string, { chain: string[]; distinct_provider_from?: string }> = {};
      const roles = new Set(work.stageBindings.map((stage) => stage.primaryRole));
      const kept =
        generated && roles.has("validator")
          ? (writer ? generatedRoles : generatedReviewer)(own, generated).bindings
          : undefined;
      for (const role of roles) {
        const review = role === "validator";
        const id = review ? `${own}-review` : own;
        const codex = review ? kept?.validator : kept?.lead;
        if (codex) bound[role] = codex;
        if (codex && !codex.chain.includes(id)) continue;
        const profile = { provider: "claude", ...wanted, modelClass: review ? "review" : "coding" };
        for (const [key, value] of Object.entries(profile)) doc.setIn(["profiles", id, key], value);
        bound[role] ??= { chain: [id] };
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

  const next = doc.toString({ lineWidth: 0 });
  const after = parse(next, defaults);
  if (!after.ok) return after;
  if (!isDeepStrictEqual(untouched(after.value), untouched(before.value)))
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
  const { profileLines: _lines, ownerProof: _proof, ...rest } = project;
  return { rest, launch };
}

interface Roles {
  readonly profiles: object;
  readonly bindings: Readonly<
    Record<string, { readonly chain: readonly string[]; readonly distinct_provider_from?: string }>
  >;
}

/** Only what is actually written in the file counts. The parsed project also has implicit Claude profiles. */
export function reviewFile(text: string) {
  const yaml = readProjectYaml(text);
  if (!yaml.ok) throw new Error("Cannot read the project file.");
  const { doc } = yaml.value;
  const input = doc.toJS();
  const settings = input.settings ?? {};
  const roles = settings[bindingsKey];
  const lead = roles?.lead?.chain?.[0];
  const own = typeof lead === "string" && ownName(String(input.projectId), lead) ? input.profiles?.[lead] : undefined;
  /** What a change of model or effort leaves behind: Claude alone, under a name of this project. */
  const separate = (workType: string) => {
    const validator = `${lead}-review`;
    const review = workType === "ticket_with_review";
    return {
      profiles: { [lead]: own, ...(review && { [validator]: { ...own, modelClass: "review" } }) },
      bindings: { lead: { chain: [lead] }, ...(review && { validator: { chain: [validator] } }) },
    };
  };
  /** The new roles name the primary Claude profiles. This project's own ones take their places. */
  const withOwn = ({ profiles, bindings }: Roles): Roles => {
    const reviewer = `${lead}-review`;
    const names = new Map([
      [input.profileId, lead],
      [ownReviewer(input.profileId), reviewer],
    ]);
    const bound = Object.entries(bindings).map(([role, binding]) => {
      const chain = binding.chain.map((id) => names.get(id) ?? id);
      return [role, { ...binding, chain }] as const;
    });
    const reviews = bound.some(([, { chain }]) => chain.includes(reviewer));
    return {
      profiles: { [lead]: own, ...(reviews && { [reviewer]: { ...own, modelClass: "review" } }), ...profiles },
      bindings: Object.fromEntries(bound),
    };
  };
  const alone =
    own?.provider === "claude" &&
    isDeepStrictEqual({ profiles: input.profiles, bindings: roles }, separate(input.workType));
  return {
    /** The factory gave this project a Claude profile of its own. */
    ownProfile: own !== undefined,
    chosen:
      !alone &&
      (doc.has("profiles") ||
        Object.values(roles ?? {}).some((role) => mapping(role) && Array.isArray(role.chain) && role.chain.length)),
    edit(workType: string, review?: Roles) {
      doc.set("workType", workType);
      input.workType = workType;
      if (own) review = review ? withOwn(review) : separate(workType);
      if (review) {
        doc.set("profiles", doc.createNode(review.profiles));
        doc.setIn(["settings", bindingsKey], doc.createNode(review.bindings));
        input.profiles = review.profiles;
        input.settings = { ...settings, [bindingsKey]: review.bindings };
      } else {
        doc.delete("profiles");
        doc.deleteIn(["settings", bindingsKey]);
        delete input.profiles;
        delete settings[bindingsKey];
      }
      const next = doc.toString({ lineWidth: 0 });
      const parsed = readProjectYaml(next);
      if (!parsed.ok || !isDeepStrictEqual(parsed.value.doc.toJS(), input)) throw new Error("Other settings changed.");
      return next;
    },
  };
}
