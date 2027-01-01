import {
  findModels,
  loadOwnProviders,
  type ModelDiscoveryProblem,
  PROVIDERS,
} from "@acharapakha/factory-connectors/providers";
import { type InstanceProjects, validateId } from "@acharapakha/factory-contracts";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import { editableModel, machineDefaults, parseProjectFile } from "@acharapakha/factory-features/projects/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { PoolModel } from "@acharapakha/factory-ports/worker-runtime";
import type { Env } from "./project-operator.ts";

type Project = Extract<ReturnType<typeof parseProjectFile>, { ok: true }>["value"];
type Choices = NonNullable<InstanceProjects["projects"][number]["modelChoices"]>;
type Choice = Choices["models"][number];

const problemText: Record<ModelDiscoveryProblem, string> = {
  not_installed: "The provider program is not installed.",
  not_signed_in: "Sign in to the provider with a subscription.",
  no_models: "The provider offers no models that the factory can use.",
  unreadable: "The factory could not read the provider's models.",
};

export async function projectEditDefaults(env: Env) {
  const packs = await loadPacks();
  const { entries } = await loadOwnWorkTypes(env.FACTORY_OWN_ROOT, packs, whyOwnWorkTypeCannotRun, console.error);
  return machineDefaults({ image: "none", dataRoot: "/" }, { ...packs, workTypes: [...packs.workTypes, ...entries] });
}

const nameOf = (id: string) =>
  id.replace(/(^|[-_])([a-z])/g, (_, boundary, letter) => (boundary ? " " : "") + letter.toUpperCase());

export function modelDiscovery(env: Env, find = findModels) {
  const known = new Map<string, Choice[]>();
  let last: { until: number; choices: Choices } | undefined;
  let reading: Promise<Choices> | undefined;
  async function discover(): Promise<Choices> {
    const providers = [...PROVIDERS, ...(await loadOwnProviders(env.FACTORY_OWN_ROOT, console.error))];
    const problems = new Map<string, string>();
    const offeredByProvider = new Map<string, readonly PoolModel[]>();
    const found = await find({
      env,
      signal: AbortSignal.timeout(20_000),
      providers,
      report: () => {},
      unavailable: (id, reason, models) => {
        if (!validateId(id)) return;
        problems.set(id, problemText[reason]);
        if (models) offeredByProvider.set(id, models);
      },
    });
    for (const { id, models } of found) offeredByProvider.set(id, models);
    const models: Choice[] = [];
    for (const [id, offered] of offeredByProvider) {
      if (!validateId(id)) continue;
      const pairs = new Map<string, { free: Set<string>; paid: Set<string> }>();
      for (const entry of offered) {
        if (!entry || typeof entry !== "object") continue;
        const { model, effort, efforts, beyondPlan } = entry;
        if (!validateId(model)) continue;
        const pair = pairs.get(model) ?? { free: new Set<string>(), paid: new Set<string>() };
        const target = beyondPlan === false ? pair.free : pair.paid;
        for (const value of Array.isArray(efforts) ? [...efforts, effort] : [effort]) {
          if (validateId(value) && /^[a-z][a-z0-9_-]{0,63}$/.test(value)) target.add(value);
        }
        if (pair.free.size || pair.paid.size) pairs.set(model, pair);
      }
      const choices = Array.from(
        pairs,
        ([model, { free, paid }]): Choice => ({
          id: model,
          name: nameOf(model),
          provider: id,
          efforts: [...(free.size ? free : paid)],
          ...(!free.size && { unavailable: "This model costs extra beyond the subscription." }),
        }),
      );
      if (choices.length) known.set(id, choices);
      else if (!problems.has(id)) problems.set(id, problemText.no_models);
      if (!problems.has(id)) models.push(...choices);
    }
    for (const [provider, unavailable] of problems)
      models.push(...(known.get(provider) ?? []).map((model) => ({ ...model, unavailable })));
    return {
      models,
      providerProblems: Array.from(problems, ([provider, reason]) => ({ provider, reason })),
    };
  }
  return () => {
    if (last && last.until > Date.now()) return Promise.resolve(last.choices);
    // The board polls projects even while discovery is still in progress.
    reading ??= discover()
      .then((choices) => {
        last = { choices, until: Date.now() + 10_000 };
        return choices;
      })
      .finally(() => {
        reading = undefined;
      });
    return reading;
  };
}

export function projectModelChoices(project: Project, discovery: Choices): Choices {
  const editable = editableModel({ project });
  const models = discovery.models.map((model) => {
    const unavailable =
      model.unavailable ??
      (!editable
        ? "This project's model is managed in its settings file or chosen automatically."
        : model.provider !== editable.provider
          ? "This project uses another provider."
          : undefined);
    return { ...model, ...(unavailable && { unavailable }) };
  });
  // Even after a restart the file names models the factory knows about.
  for (const { provider, model, effort } of Object.values(project.profiles)) {
    if (models.some((choice) => choice.provider === provider && choice.id === model)) continue;
    const unavailable =
      discovery.providerProblems.find((problem) => problem.provider === provider)?.reason ??
      "The provider did not offer this model.";
    models.push({ id: model, name: nameOf(model), provider, efforts: [effort], unavailable });
  }
  return { models, providerProblems: discovery.providerProblems };
}

export function readProjectModelChoices(env: Env, discover = modelDiscovery(env)) {
  return async (text: string, projectId: string): Promise<Choices | undefined> => {
    const parsed = parseProjectFile(text, await projectEditDefaults(env));
    if (parsed.ok && parsed.value.projectId === projectId) return projectModelChoices(parsed.value, await discover());
  };
}

export function acceptsModelChoice(
  project: Project,
  discovery: Choices,
  change: { model?: string; effort?: string },
): boolean {
  const current = editableModel({ project });
  return (
    !!current &&
    projectModelChoices(project, discovery).models.some(
      ({ id, provider, efforts, unavailable }) =>
        !unavailable &&
        provider === current.provider &&
        id === (change.model ?? current.model) &&
        efforts.includes(change.effort ?? current.effort),
    )
  );
}
