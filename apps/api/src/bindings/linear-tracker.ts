import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  findLinearTeam,
  linearAgentCalls,
  linearAgentRequirements,
  linearAgentWorkSource,
  listLinearTeams,
} from "@acharapakha/factory-connectors/linear-agent";
import { StartError } from "./database.ts";
import type { OpenTracker, TrackerEntry } from "./trackers.ts";

/** The owner's workspace: `linear:agent:<organization ID>:<name in Linear's addresses>`. */
const LINEAR = /^linear:agent:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64})$/;

/** The name of the plugin's Linear server, or undefined for a plugin without one. */
function linearServer(folder: string) {
  const file = join(folder, ".mcp.json");
  const { mcpServers = {} } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  return Object.entries<{ url?: string }>(mcpServers).find(([, { url }]) => url === "https://mcp.linear.app/mcp")?.[0];
}

/** The installed Claude program and the plugin that carries the owner's integration. */
export function linearAgentSettings(env: NodeJS.ProcessEnv) {
  const { FACTORY_CLAUDE_PROGRAM: executable, FACTORY_LINEAR_PLUGIN: pluginDir } = env;
  if (!executable || !pluginDir) return;
  const server = linearServer(pluginDir);
  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  if (!server || typeof plugin !== "string")
    throw new StartError("FACTORY_LINEAR_PLUGIN must be the folder of a Claude plugin with Linear's server");
  return { executable, pluginDir, plugin, server };
}

const reasons: Record<string, string> = {
  scope_violation: "The login of the Linear plugin and connectorInstanceId don't name the same organization.",
  forbidden: "The login of the Linear plugin can't read every team in allowedTeamIds. Teams are named by their IDs.",
  not_found: "Linear doesn't know every team in allowedTeamIds. Teams are named by their IDs.",
};

/** Linear through the installed Claude program. The plugin is read only when a project uses it. */
export function linearTracker(env: NodeJS.ProcessEnv, listTeams = listLinearTeams): TrackerEntry {
  // One installed plugin has one login. Share the in-flight and completed list across all its projects.
  let names: { result: ReturnType<typeof listLinearTeams>; expiresAt: number } | undefined;
  return {
    id: "connector-linear",
    title: "Linear",
    async find(query) {
      try {
        const agent = linearAgentSettings(env);
        if (agent) return await findLinearTeam(query, { agent });
      } catch {
        // The local plugin may be absent or unreadable.
      }
      return { ok: false, code: "linear_login" };
    },
    requirements: linearAgentRequirements,
    connect(quota) {
      const agent = linearAgentSettings(env);
      const calls = quota && linearAgentCalls(quota);
      const open: OpenTracker = ({ connectorInstanceId, allowedTeamIds }) => {
        if (!agent) return;
        const [, id, slug] = LINEAR.exec(connectorInstanceId) ?? [];
        if (!id || !slug) return undefined;
        return linearAgentWorkSource({
          instanceId: connectorInstanceId,
          organization: { id, slug },
          allowedTeamIds,
          agent,
          ...(calls && { calls }),
        });
      };
      open.readTeams = async ({ connectorInstanceId, allowedTeamIds }, signal) => {
        if (!agent || !calls || signal.aborted) return;
        if (!names || names.expiresAt <= Date.now()) {
          const lookup = {
            expiresAt: Infinity,
            result: listTeams({ agent, calls, signal }),
          };
          names = lookup;
          void lookup.result.then(
            ({ ok }) => {
              lookup.expiresAt = Date.now() + (ok ? 300_000 : 30_000);
            },
            () => {
              lookup.expiresAt = Date.now() + 30_000;
            },
          );
        }
        const found = await names.result;
        if (found.ok && found.connectorInstanceId === connectorInstanceId)
          return found.teams.filter(({ id }) => allowedTeamIds.includes(id));
      };
      return open;
    },
    refuseId: (connectorInstanceId) =>
      LINEAR.test(connectorInstanceId)
        ? undefined
        : "The work-source connector needs connectorInstanceId linear:agent:<organization ID>:<organization name>, " +
          "with the name as it stands in Linear's addresses.",
    advice(reason) {
      if (reason === undefined) return "Set FACTORY_LINEAR_PLUGIN to the folder of the Claude plugin with Linear.";
      // The connector lets only letters, digits, dashes and underscores through.
      const [, found] = /^other_organization:([\w-]+:[\w-]+)$/.exec(reason) ?? [];
      if (found)
        return `The login of the Linear plugin belongs to another organization. If that is the right one, set connectorInstanceId to linear:agent:${found}.`;
      return reasons[reason];
    },
  };
}
