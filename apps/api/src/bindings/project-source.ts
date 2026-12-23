import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { type ProjectContext, readProjectSetup } from "@acharapakha/factory-platform-db";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { StartError } from "./database.ts";
import type { IntakeSource } from "./intake.ts";

/** The owner's workspace: `linear:agent:<organization ID>:<name in Linear's addresses>`. */
const LINEAR = /^linear:agent:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64})$/;

export interface Tracker {
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}
/** Reads a project's tickets and says whether its login can. */
export type TicketReader = IntakeSource["reader"] & Pick<WorkSource, "health" | "listQueue">;
/** The reader of a project's tickets, or undefined when nothing on this machine can read them. */
export type OpenTracker = (tracker: Tracker) => TicketReader | undefined;
/** Whether this names an organization of Linear in the form that the reader needs. */
export const namesLinear = (connectorInstanceId: string) => LINEAR.test(connectorInstanceId);

/** The name of the plugin's Linear server, or undefined for a plugin without one. */
function linearServer(folder: string) {
  const file = join(folder, ".mcp.json");
  const { mcpServers = {} } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  return Object.entries<{ url?: string }>(mcpServers).find(([, { url }]) => url === "https://mcp.linear.app/mcp")?.[0];
}

/**
 * Linear through the installed Claude program and the plugin that carries the owner's integration. A project with
 * another tracker has no reader.
 */
export function linearTracker(env: NodeJS.ProcessEnv): OpenTracker {
  const { FACTORY_CLAUDE_PROGRAM: executable, FACTORY_LINEAR_PLUGIN: pluginDir } = env;
  if (!executable || !pluginDir) return () => undefined;
  const server = linearServer(pluginDir);
  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  if (!server || typeof plugin !== "string")
    throw new StartError("FACTORY_LINEAR_PLUGIN must be the folder of a Claude plugin with Linear's server");
  return ({ connectorInstanceId, allowedTeamIds }) => {
    const [, id, slug] = LINEAR.exec(connectorInstanceId) ?? [];
    if (!id || !slug) return undefined;
    const agent = { executable, pluginDir, plugin, server };
    return linearAgentWorkSource({
      instanceId: connectorInstanceId,
      organization: { id, slug },
      allowedTeamIds,
      agent,
    });
  };
}

/** Finds what a start needs to know of its project in what the setup stored. */
export async function projectSource(tracker: OpenTracker) {
  const { workTypes } = await loadPacks();
  const readers = new Map<string, { digest: string; reader: TicketReader }>();
  return async (context: ProjectContext): Promise<(IntakeSource & { reader: TicketReader }) | undefined> => {
    const stored = await readProjectSetup(context);
    if (!stored?.snapshot) return undefined;
    const { provider, profileId, workType: typeId, allowedTeamIds, configuration } = stored.setup;
    const workType = workTypes.find(({ definition }) => definition.typeId === typeId);
    const connector = configuration.connectors.find(({ port }) => port === "work-source");
    if (!workType || !connector) return undefined;
    const { connectorInstanceId } = connector;
    // One reader for each project, because it waits for its own processes. Another file can allow other teams.
    const { digest } = stored;
    const known = readers.get(context.projectId);
    const reader = known?.digest === digest ? known.reader : tracker({ connectorInstanceId, allowedTeamIds });
    if (!reader) return undefined;
    readers.set(context.projectId, { digest, reader });
    return {
      reader,
      workType,
      setupDigest: digest,
      project: {
        projectId: context.projectId,
        connectorInstanceId,
        allowedTeamIds,
        provider,
        profileId,
        workType: typeId,
        values: { "item.history_soft_limit": stored.snapshot.values["item.history_soft_limit"] },
        // The project has one work type and its owner starts each ticket, so there is nothing to guess or to wait for.
        riskRef: "not-assessed",
        observeWindowMs: 0,
        confidenceThreshold: 1,
      },
    };
  };
}
