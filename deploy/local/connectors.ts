// The catalogue of what a person can connect, and whether each is ready. It works without a project and while the
// factory doesn't run. No line holds an address, a path or a login.

import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { linearAgentSettings } from "../../apps/api/src/bindings/linear-tracker.ts";
import { findGitHubRepositories, findGitHubRepository } from "../../packages/connectors/github/src/index.ts";
import {
  linearAgentRequirements,
  linearPlugin,
  listLinearTeams,
} from "../../packages/connectors/linear-agent/src/index.ts";
import { loadOwnProviders, PROVIDERS, providerSearchEnv } from "../../packages/connectors/providers/src/index.ts";
import type { CodeHostSettings, TrackerSettings } from "../../packages/features/projects/src/api/index.ts";
import { installed } from "../../packages/platform/host-program/src/find.ts";
import { type ProviderConnector, RuntimeFault } from "../../packages/ports/src/worker-runtime/index.ts";

interface Found {
  /** `unclear`: it is there, but nobody can say that it is ready. */
  readonly state: "ready" | "not_installed" | "signed_out" | "used_up" | "unclear";
  /** What was seen, if the state alone doesn't say it. */
  readonly detail?: string;
  /** What its user does next. */
  readonly next?: string;
}

/** One thing that a first project can use. */
export interface Choice<Settings> {
  /** How its owner knows it. */
  readonly name: string;
  /** What its owner needs to know to use it. */
  readonly note?: string;
  /** Its tickets are written for the factory, so nobody is asked before they start. */
  readonly forFactory?: true;
  /** Its part of the project file, or what its owner does first. */
  settings(): Promise<Settings | { readonly next: string }>;
}

export interface Connector {
  /** The name of its folder in `packages/connectors`. */
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  /** It does the work of tickets. */
  readonly worker?: true;
  check(env: NodeJS.ProcessEnv): Promise<Found>;
  /** The repositories to choose from. `origin` is the remote of the folder that the owner stands in. */
  repositories?(env: NodeJS.ProcessEnv, origin?: string): Promise<readonly Choice<CodeHostSettings>[]>;
  /** The places of tickets to choose from. `data` is the factory's data folder. */
  tickets?(env: NodeJS.ProcessEnv, data: string): Promise<readonly Choice<TrackerSettings>[]>;
}

const LONGEST_MS = 120_000;

export const providerEntry = (provider: ProviderConnector<unknown>): Connector => ({
  id: `runtime-${provider.id}`,
  name: provider.title,
  purpose: "does the work of a ticket",
  worker: true,
  check: async (env) => {
    const { install, signIn } = provider;
    const program = provider.find(env);
    if (!program) return { state: "not_installed", next: `${install} ${signIn}` };
    try {
      const signal = AbortSignal.timeout(LONGEST_MS);
      const models = await provider.models(program, signal);
      if (!models.some(({ beyondPlan }) => !beyondPlan))
        return { state: "unclear", detail: "its login offers no model that the factory can use within the plan" };
      const plan = await provider.quota(program, signal);
      if (plan.variant === "unavailable") return { state: "ready", detail: "how much of its plan is left is unknown" };
      const usage = plan.windows.length === 1 && plan.windows[0]?.kind === "usage" ? plan.windows[0] : undefined;
      if (plan.windows.some(({ limitReached }) => limitReached))
        return usage ? { state: "used_up", detail: "spending limit reached" } : { state: "used_up" };
      if (usage) {
        const detail =
          usage.unit === "percent" && usage.remaining !== undefined
            ? `billed by usage, ${usage.remaining}% of spending limit left`
            : "billed by usage, no spending limit";
        return { state: "ready", detail };
      }
      return { state: "ready" };
    } catch (error) {
      // Never the text of another error: it could quote the program's answer.
      const reason = error instanceof RuntimeFault ? error.reason : "no_answer";
      if (reason === "login_missing") return { state: "signed_out", next: signIn };
      // An old program can harm the login, so nobody is told to sign in to it.
      const next = reason === "program_too_old" ? `Update ${provider.title}.` : `If it isn't signed in: ${signIn}`;
      return { state: "unclear", detail: `its check ended with ${reason}`, next };
    }
  },
});

export const githubEntry = (find = findGitHubRepositories, findOne = findGitHubRepository): Connector => ({
  id: "github",
  name: "GitHub",
  purpose: "holds the repositories and the pull requests",
  check: async () =>
    (await find()).ok
      ? { state: "ready" }
      : {
          state: "unclear",
          detail: "its program gh gave no answer from GitHub",
          next: "If gh is missing, install it, on a Mac with brew install gh. If it isn't signed in, run gh auth login. Otherwise check the network.",
        },
  repositories: async (_env, origin) => {
    const found = await find(origin);
    if (!found.ok) return [];
    return found.repositories.map(({ owner, name }) => ({
      name: `${owner}/${name}`,
      settings: async () => {
        const one = await findOne(`${owner}/${name}`);
        if (one.ok) return one.settings;
        const empty = one.code === "repository_empty";
        return {
          next: empty ? `${owner}/${name} is empty. Push a first commit to it.` : `${owner}/${name}: ${one.code}.`,
        };
      },
    }));
  },
});

const LINEAR_SIGN_IN = "Run claude, enter /mcp and sign in to Linear.";

const linearEntry: Connector = {
  id: "linear-agent",
  name: "Linear",
  purpose: "holds the tickets",
  check: async (env) => {
    if (!installed(env, "claude") || !(env.FACTORY_LINEAR_PLUGIN ?? linearPlugin(env.HOME ?? homedir())))
      return {
        state: "not_installed",
        next: `Install a plugin with Linear's server in Claude Code. ${LINEAR_SIGN_IN}`,
      };
    // Only a model turn could ask for its login.
    return {
      state: "unclear",
      detail: "installed, login not checked",
      next: `If it isn't signed in: ${LINEAR_SIGN_IN}`,
    };
  },
  tickets: async (env) => {
    const needs = linearAgentRequirements(env);
    if (!needs.env) return [];
    const list = async () => {
      const agent = linearAgentSettings(needs.env);
      return agent && listLinearTeams({ agent });
    };
    const found = await list().catch(() => undefined);
    // It is installed, so its owner may want it. Leaving it out would quietly choose another place.
    if (!found?.ok || !found.teams.length)
      return [{ name: "Linear, which gave no teams", settings: async () => ({ next: LINEAR_SIGN_IN }) }];
    const { connectorInstanceId } = found;
    return found.teams.map(({ id, key, name }) => ({
      name: `Linear, team ${name} (${key})`,
      settings: async () => ({ connector: "connector-linear", connectorInstanceId, allowedTeamIds: [id] }),
    }));
  },
};

const folderEntry: Connector = {
  id: "tickets-folder",
  name: "A folder of Markdown files",
  purpose: "holds the tickets",
  // It needs no program and no login.
  check: async () => ({
    state: "ready",
    next: "In the project file, write connector: connector-tickets-folder, connectorInstanceId: folder:NOTES and allowedTeamIds: [NOTES]. Put the tickets into tickets/NOTES in the factory's data folder, the first as 1.md.",
  }),
  tickets: async (_env, data) => {
    const all = join(data, "tickets");
    const names = (existsSync(all) ? readdirSync(all) : []).filter((name) => /^[A-Z][A-Z0-9]{0,15}$/.test(name));
    return (names.length ? names : ["TASK"]).map((name) => ({
      name: `the folder ${join(all, name)}`,
      note: "Save each ticket there as a Markdown file with a heading, the first as 1.md.",
      forFactory: true,
      settings: async () => {
        mkdirSync(join(all, name), { recursive: true, mode: 0o700 });
        return { connector: "connector-tickets-folder", connectorInstanceId: `folder:${name}`, allowedTeamIds: [name] };
      },
    }));
  },
};

export const CONNECTORS: readonly Connector[] = [
  ...PROVIDERS.map(providerEntry),
  githubEntry(),
  linearEntry,
  folderEntry,
];

export async function machineConnectors(home: string, report: (line: string) => void): Promise<readonly Connector[]> {
  const own = await loadOwnProviders(join(home, "own"), report);
  return [
    ...CONNECTORS,
    ...own.map((provider) => {
      const entry = providerEntry(provider);
      return { ...entry, check: (env: NodeJS.ProcessEnv) => entry.check(providerSearchEnv(env)) };
    }),
  ];
}

/** The folders in `packages/connectors` that nobody chooses: the factory uses them by itself. */
export const INTERNAL: readonly string[] = [
  "artifacts-fs",
  "attach-tmux",
  "client-auth-file",
  "container-docker",
  // The other way to Linear, with an app and a key. The local factory doesn't offer it.
  "linear",
  "machine-seatbelt",
  "providers",
  "secrets-file",
  "stepup-local",
  "workspace-clone",
];

const WORDS: Readonly<Record<Found["state"], string>> = {
  ready: "ready",
  not_installed: "not installed",
  signed_out: "not signed in",
  used_up: "nothing left of its plan",
  unclear: "not known to be ready",
};

/** `connector list [--json]`: what it prints. */
export async function connectorCommand(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  connectors: readonly Connector[] = CONNECTORS,
): Promise<string> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { json: { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals.length !== 1 || positionals[0] !== "list") throw new Error("Use factory.ts connector list [--json].");
  // An error's own text can hold a path, and one broken check must not hide the others.
  const failed = (): Found => ({ state: "unclear", detail: "its check failed" });
  const list = await Promise.all(
    connectors.map(async ({ id, name, purpose, check }) => ({
      id,
      name,
      purpose,
      ...(await check(env).catch(failed)),
    })),
  );
  if (values.json) return JSON.stringify({ connectors: list }, null, 2);
  return list
    .map(({ name, purpose, state, detail, next }) => {
      const seen = detail ? `${WORDS[state]} (${detail})` : WORDS[state];
      return `${name}, ${purpose}: ${seen}.${next ? ` ${next}` : ""}`;
    })
    .join("\n");
}
