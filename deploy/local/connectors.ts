// The catalogue of what a person can connect, and whether each is ready. It works without a project and while the
// factory doesn't run. No line holds an address, a path or a login.

import { existsSync, globSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import { findGitHubRepositories } from "../../packages/connectors/github/src/index.ts";
import { PROVIDERS } from "../../packages/connectors/providers/src/index.ts";
import { type ProviderConnector, RuntimeFault } from "../../packages/ports/src/worker-runtime/index.ts";

interface Found {
  /** `unclear`: it is there, but nobody can say that it is ready. */
  readonly state: "ready" | "not_installed" | "signed_out" | "used_up" | "unclear";
  /** What was seen, if the state alone doesn't say it. */
  readonly detail?: string;
  /** What its user does next. */
  readonly next?: string;
}

export interface Connector {
  /** The name of its folder in `packages/connectors`. */
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  check(env: NodeJS.ProcessEnv): Promise<Found>;
}

const LONGEST_MS = 120_000;

export const providerEntry = (provider: ProviderConnector): Connector => ({
  id: `runtime-${provider.id}`,
  name: provider.title,
  purpose: "does the work of a ticket",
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
      return { state: plan.windows.some(({ limitReached }) => limitReached) ? "used_up" : "ready" };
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

export const githubEntry = (find: () => Promise<{ readonly ok: boolean }> = findGitHubRepositories): Connector => ({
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
});

export const installed = (env: NodeJS.ProcessEnv, name: string) =>
  (env.PATH ?? "")
    .split(":")
    .map((folder) => join(folder, name))
    .find((path) => isAbsolute(path) && existsSync(path));

/** Claude keeps plugins in these folders. One of them brings the owner's Linear integration. */
export function linearPlugin(home: string): string | undefined {
  const plugins = join(home, ".claude/plugins");
  const found = ["synced/*/*/.mcp.json", "cache/*/*/*/.mcp.json"].flatMap((glob) => globSync(glob, { cwd: plugins }));
  return found
    .map((file) => join(plugins, file))
    .filter((file) => readFileSync(file, "utf8").includes('"https://mcp.linear.app/mcp"'))
    .map((file) => dirname(file))
    .find((folder) => existsSync(join(folder, ".claude-plugin/plugin.json")));
}

const linearEntry: Connector = {
  id: "linear-agent",
  name: "Linear",
  purpose: "holds the tickets",
  check: async (env) => {
    const signIn = "Run claude, enter /mcp and sign in to Linear.";
    if (!installed(env, "claude") || !(env.FACTORY_LINEAR_PLUGIN ?? linearPlugin(env.HOME ?? homedir())))
      return { state: "not_installed", next: `Install a plugin with Linear's server in Claude Code. ${signIn}` };
    // Only a model turn could ask for its login.
    return { state: "unclear", detail: "installed, login not checked", next: `If it isn't signed in: ${signIn}` };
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
};

export const CONNECTORS: readonly Connector[] = [
  ...PROVIDERS.map(providerEntry),
  githubEntry(),
  linearEntry,
  folderEntry,
];

/** The folders in `packages/connectors` that nobody chooses: the factory uses them by itself. */
export const INTERNAL: readonly string[] = [
  "artifacts-fs",
  "attach-tmux",
  "client-auth-file",
  "container-docker",
  // The other way to Linear, with an app and a key. The local factory doesn't offer it.
  "linear",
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
