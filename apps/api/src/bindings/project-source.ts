import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { linearAgentCalls, linearAgentWorkSource, type StatusSync } from "@acharapakha/factory-connectors/linear-agent";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { type ProjectContext, readProjectSetup } from "@acharapakha/factory-platform-db";
import type { QueueReader, WorkSource } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import type { IntakeSource } from "./intake.ts";
import { trackerQuota } from "./tracker-quota.ts";

/** The owner's workspace: `linear:agent:<organization ID>:<name in Linear's addresses>`. */
const LINEAR = /^linear:agent:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64})$/;

export interface Tracker {
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}
/** Reads a project's tickets and says whether its login can. */
export type TicketReader = IntakeSource["reader"] &
  Partial<StatusSync & Pick<WorkSource, "listWorkflowStates">> &
  Pick<WorkSource, "health" | "listQueue"> &
  Partial<Pick<QueueReader, "instanceId" | "getIssueFacts">> & {
    stopReads?(): void;
    dispose?(): Promise<void>;
  };
/** The reader of a project's tickets, or undefined when nothing on this machine can read them. */
export type OpenTracker = (tracker: Tracker, calls?: ReturnType<typeof linearAgentCalls>) => TicketReader | undefined;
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
export function linearAgentSettings(env: NodeJS.ProcessEnv) {
  const { FACTORY_CLAUDE_PROGRAM: executable, FACTORY_LINEAR_PLUGIN: pluginDir } = env;
  if (!executable || !pluginDir) return;
  const server = linearServer(pluginDir);
  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  if (!server || typeof plugin !== "string")
    throw new StartError("FACTORY_LINEAR_PLUGIN must be the folder of a Claude plugin with Linear's server");
  return { executable, pluginDir, plugin, server };
}

export function linearTracker(env: NodeJS.ProcessEnv): OpenTracker {
  const agent = linearAgentSettings(env);
  if (!agent) return () => undefined;
  return ({ connectorInstanceId, allowedTeamIds }, calls) => {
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
}

/** Finds what a start needs to know of its project in what the setup stored. */
export async function projectSource(tracker: OpenTracker, db: Repositories, env: NodeJS.ProcessEnv) {
  const principal = gateway(env);
  const { workTypes, shippedPacks } = await loadPacks();
  const readers = new Map<
    string,
    { calls: ReturnType<typeof linearAgentCalls>; current?: { digest: string; reader: TicketReader } }
  >();
  let stopping = false;
  const source = async (context: ProjectContext): Promise<(IntakeSource & { reader: TicketReader }) | undefined> => {
    const stored = await readProjectSetup(context);
    if (stopping) return;
    const { projectId } = context;
    const known = readers.get(projectId);
    // A changed file may remove the tracker or allow other teams. Keep the queue across replacements.
    if (known?.current && (!stored?.snapshot || known.current.digest !== stored.digest)) {
      void known.current.reader.dispose?.();
      delete known.current;
    }
    if (!stored?.snapshot) return undefined;
    const { values } = stored.snapshot;
    const bindings = values["project.bindings.{role}"];
    const { provider, profileId, workType: typeId, allowedTeamIds, configuration } = stored.setup;
    const connector = configuration.connectors.find(({ port }) => port === "work-source");
    if (!connector) return undefined;
    const { connectorInstanceId } = connector;
    const { digest } = stored;
    // The cached reader outlives the caller who first asked for tickets.
    const calls =
      known?.calls ??
      linearAgentCalls(
        trackerQuota(async () => {
          const scope = await db.resolveScope(principal, projectId);
          if (!scope.ok) throw new Error("Cannot open the tracker account");
          return scope.value;
        }),
      );
    const reader = known?.current?.reader ?? tracker({ connectorInstanceId, allowedTeamIds }, calls);
    if (!reader) return undefined;
    readers.set(projectId, { calls, current: { digest, reader } });
    return {
      reader,
      workTypes,
      shippedPacks,
      setupDigest: digest,
      project: {
        projectId: context.projectId,
        connectorInstanceId,
        allowedTeamIds,
        provider,
        profileId,
        workType: typeId,
        // Old projects can have empty chains and only one released Claude profile.
        ...(Object.values(bindings).some(({ chain }) => chain.length > 0) && {
          choices: {
            // The owner can add a review at start. That role had no choice in the project file.
            bindings:
              typeId === "ticket_without_validation" && !bindings.validator?.chain.length
                ? { ...bindings, validator: { chain: [profileId] } }
                : bindings,
            profiles: values["user.model_profiles.{id}"],
          },
        }),
        values: { "item.history_soft_limit": values["item.history_soft_limit"] },
        // The owner chooses the work type at the start, so there is nothing to guess or to wait for.
        riskRef: "not-assessed",
        observeWindowMs: 0,
        confidenceThreshold: 1,
      },
    };
  };
  return Object.assign(source, {
    stopReads() {
      stopping = true;
      for (const { current } of readers.values()) current?.reader.stopReads?.();
    },
    async dispose() {
      await Promise.allSettled(Array.from(readers.values(), ({ current }) => current?.reader.dispose?.()));
    },
  });
}
