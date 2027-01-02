import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setImmediate as defer } from "node:timers/promises";
import {
  findModels,
  loadOwnProviders,
  type ModelDiscoveryProblem,
  PROVIDERS,
  providerSearchEnv,
} from "@acharapakha/factory-connectors/providers";
import { type InstanceProjects, type SettingsValues, validateId } from "@acharapakha/factory-contracts";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import {
  choosesModels,
  editableModel,
  machineDefaults,
  modelProfiles,
  type ParsedProjectYaml,
  parseProjectFile,
  profilesForProviders,
} from "@acharapakha/factory-features/projects/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { PoolModel, ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import type { Env } from "./project-operator.ts";

type Project = Extract<ReturnType<typeof parseProjectFile>, { ok: true }>["value"];
type Choices = NonNullable<InstanceProjects["projects"][number]["modelChoices"]>;
type Choice = Choices["models"][number];

type Discovery = Choices & { offered: Awaited<ReturnType<typeof findModels>>; retryOnRead: boolean };
type LoadOwnProviders = () => Promise<readonly ProviderConnector<unknown>[]>;
type Installed = Pick<SettingsValues, "user.model_profiles.{id}" | "project.bindings.{role}">;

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

export function modelDiscovery(
  env: Env,
  find = findModels,
  stop?: AbortSignal,
  loadOwn: LoadOwnProviders = () => loadOwnProviders(env.FACTORY_OWN_ROOT, console.error),
) {
  const known = new Map<string, Choice[]>();
  let last: { until: number; choices: Discovery } | undefined;
  let reading: Promise<Discovery> | undefined;
  async function discover(): Promise<Discovery> {
    const providers = [...PROVIDERS, ...(await loadOwn())];
    let retryOnRead = false;
    const problems = new Map<string, string>();
    const offeredByProvider = new Map<string, readonly PoolModel[]>();
    const deadline = AbortSignal.timeout(20_000);
    const found = await find({
      env,
      signal: stop ? AbortSignal.any([deadline, stop]) : deadline,
      providers,
      report: () => {},
      unavailable: (id, reason, models) => {
        if (!validateId(id)) return;
        if (reason === "unreadable" || reason === "not_signed_in") retryOnRead = true;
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
      if (choices.length) {
        if (!problems.has(id) || !known.has(id)) known.set(id, choices);
      } else if (!problems.has(id)) problems.set(id, problemText.no_models);
      if (!problems.has(id)) models.push(...choices);
    }
    for (const [provider, unavailable] of problems)
      models.push(...(known.get(provider) ?? []).map((model) => ({ ...model, unavailable })));
    return {
      models,
      offered: found,
      retryOnRead,
      providerProblems: Array.from(problems, ([provider, reason]) => ({ provider, reason })),
    };
  }
  return (fresh = false) => {
    if (!fresh && last && last.until > Date.now()) return Promise.resolve(last.choices);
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

const maxDiscoveryAge = 60 * 60 * 1_000;
const providerChangeInterval = 30_000;

function fileStamp(path: string | undefined) {
  if (!path) return;
  try {
    const stat = statSync(path, { bigint: true });
    return `${path}:${stat.dev}:${stat.ino}:${stat.ctimeNs}:${stat.mtimeNs}`;
  } catch {
    return;
  }
}

/** Observe dedicated login files without opening credentials or starting the provider. */
function loginInputs(env: Env) {
  const home = env.HOME || homedir();
  const claude = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  const codex = env.CODEX_HOME || join(home, ".codex");
  const gemini = join(home, ".gemini");
  return JSON.stringify(
    [
      join(claude, ".credentials.json"),
      join(codex, "auth.json"),
      join(gemini, "oauth_creds.json"),
      join(gemini, "google_accounts.json"),
    ].map(fileStamp),
  );
}

function programInputs(env: Env, own: readonly ProviderConnector<unknown>[]) {
  const search = (providers: readonly ProviderConnector<unknown>[], settings: Env) =>
    providers.map((provider) => {
      try {
        return fileStamp(provider.find(settings));
      } catch {
        return undefined;
      }
    });
  return JSON.stringify([...search(PROVIDERS, env), ...search(own, providerSearchEnv(env))]);
}

/** One snapshot and one lookup for the installation. Reads only schedule the lookup. */
export function backgroundModelDiscovery(
  env: Env,
  stop: AbortSignal,
  {
    find = findModels,
    loadOwn = () => loadOwnProviders(env.FACTORY_OWN_ROOT, console.error),
  }: { find?: typeof findModels; loadOwn?: LoadOwnProviders } = {},
) {
  let own: readonly ProviderConnector<unknown>[] = [];
  let programs: string | undefined;
  let logins: string | undefined;
  const discover = modelDiscovery(env, find, stop, async () => {
    own = await loadOwn();
    // A program installed or replaced during a lookup must still be noticed.
    programs = programInputs(env, own);
    return own;
  });
  let snapshot: Discovery | undefined;
  let checked = 0;
  let retryAfter = 0;
  let reading = false;

  function refresh() {
    if (stop.aborted || reading) return;
    reading = true;
    void defer()
      .then(async () => {
        if (stop.aborted) return;
        const choices = await discover(true);
        if (stop.aborted) return;
        // Discovery can renew credentials itself. Start watching from the resulting state.
        logins = loginInputs(env);
        checked = Date.now();
        retryAfter = choices.retryOnRead ? checked + providerChangeInterval : 0;
        snapshot = { ...choices, checkedAt: new Date(checked).toISOString() };
      })
      .catch(() => {
        retryAfter = Date.now() + providerChangeInterval;
      })
      .finally(() => {
        reading = false;
      });
  }
  refresh();
  if (!stop.aborted) {
    const timer = setInterval(() => {
      if (reading) return;
      const nextPrograms = programInputs(env, own);
      const nextLogins = loginInputs(env);
      const changed =
        (programs !== undefined && nextPrograms !== programs) || (logins !== undefined && nextLogins !== logins);
      programs = nextPrograms;
      logins = nextLogins;
      if (changed) refresh();
    }, providerChangeInterval).unref();
    stop.addEventListener("abort", () => clearInterval(timer), { once: true });
  }
  return () => {
    const now = Date.now();
    if (retryAfter ? now >= retryAfter : !snapshot || now - checked >= maxDiscoveryAge) refresh();
    return snapshot;
  };
}

export function projectModelChoices(project: Project, discovery: Discovery, installed?: Installed): Choices {
  const automatic = !choosesModels(project);
  const installedProfiles = installed?.["user.model_profiles.{id}"];
  const installedIds = new Set(
    Object.values(installed?.["project.bindings.{role}"] ?? {}).flatMap((binding) => binding?.chain ?? []),
  );
  const discoveredPool =
    !installed && automatic ? profilesForProviders(modelProfiles(discovery.offered), project.providers) : {};
  const declared = Object.values(project.profiles);
  const profiles = installedIds.size
    ? Array.from(installedIds).flatMap((id) => installedProfiles?.[id] ?? [])
    : Object.keys(discoveredPool).length
      ? Object.values(discoveredPool)
      : Object.values(project.bindings).flatMap((binding) =>
          (binding?.chain ?? []).flatMap((id) => project.profiles[id] ?? []),
        );

  const models: Choice[] = discovery.models.map(({ unavailable, ...model }) => {
    const active = profiles.find((profile) => profile.provider === model.provider && profile.model === model.id);
    if (!active)
      return unavailable
        ? { ...model, unavailable }
        : { ...model, ineligible: "This model is outside the project's current pool." };
    const discoveryNotice =
      unavailable ??
      (model.efforts.includes(active.effort)
        ? undefined
        : "The provider's discovery did not list the configured effort.");
    return { ...model, selectedEffort: active.effort, ...(discoveryNotice && { discoveryNotice }) };
  });
  // The provider may know a model by name without listing it during enumeration.
  const fileModel = project.model ? [{ provider: project.provider, ...project.model }] : [];
  for (const { provider, model, effort } of [...profiles, ...declared, ...fileModel]) {
    if (models.some((choice) => choice.provider === provider && choice.id === model)) continue;
    const unavailable =
      discovery.providerProblems.find((problem) => problem.provider === provider)?.reason ??
      (discovery.offered.some(({ id }) => id === provider)
        ? "The provider's discovery did not list this model."
        : "The factory could not check this provider's models.");
    const active = profiles.some((profile) => profile.provider === provider && profile.model === model);
    models.push({
      id: model,
      name: nameOf(model),
      provider,
      efforts: [effort],
      ...(active ? { selectedEffort: effort, discoveryNotice: unavailable } : { unavailable }),
    });
  }
  const machinePool =
    automatic &&
    (installedProfiles
      ? installedIds.size > 0 && !installedIds.has(project.profileId)
      : Object.keys(discoveredPool).length > 0);
  const legacyNotice =
    project.model &&
    (project.modelPool
      ? "The model and effort in the project file have no effect while the selected pool is in use."
      : machinePool
        ? "The model and effort in the project file have no effect while the machine pool is in use."
        : undefined);
  return {
    models,
    providerProblems: discovery.providerProblems,
    ...(discovery.checkedAt && { checkedAt: discovery.checkedAt }),
    ...(legacyNotice && { legacyNotice }),
  };
}

export function readProjectModelChoices(
  env: Env,
  discover: () => Discovery | undefined | Promise<Discovery> = modelDiscovery(env),
) {
  return async (
    source: string | ParsedProjectYaml,
    projectId: string,
    installed?: Installed,
  ): Promise<Choices | undefined> => {
    const discovery = await discover();
    if (!discovery) return;
    const parsed = parseProjectFile(source, await projectEditDefaults(env));
    if (parsed.ok && parsed.value.projectId === projectId)
      return projectModelChoices(parsed.value, discovery, installed);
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
    discovery.models.some(
      ({ id, provider, efforts, unavailable }) =>
        !unavailable &&
        provider === current.provider &&
        id === (change.model ?? current.model) &&
        efforts.includes(change.effort ?? current.effort),
    )
  );
}
