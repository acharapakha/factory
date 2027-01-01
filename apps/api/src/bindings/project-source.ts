import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { type ProjectContext, readProjectSetup, readTogether } from "@acharapakha/factory-platform-db";
import type { WorkSource, WorkSourceResult } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway } from "./database.ts";
import type { IntakeSource } from "./intake.ts";
import { takeoverTracker } from "./takeover-tracker.ts";
import { trackerQuota } from "./tracker-quota.ts";
import { loadTrackers, type OpenTracker, type TicketReader, type TrackerEntry, trackerNamed } from "./trackers.ts";

type PlanCapable = TicketReader &
  Pick<
    WorkSource,
    | "capabilities"
    | "render"
    | "liveFacts"
    | "getIssue"
    | "listIssues"
    | "listWorkflowStates"
    | "createIssue"
    | "createComment"
    | "createBlockingRelation"
    | "updateIssueStatus"
    | "probe"
  >;

function isPlanCapable(reader: TicketReader): reader is PlanCapable {
  const candidate = reader as Partial<WorkSource>;
  return (
    typeof candidate.capabilities === "function" &&
    typeof candidate.render === "function" &&
    typeof candidate.liveFacts === "function" &&
    typeof candidate.getIssue === "function" &&
    typeof candidate.listIssues === "function" &&
    typeof candidate.listWorkflowStates === "function" &&
    typeof candidate.createIssue === "function" &&
    typeof candidate.updateIssueStatus === "function" &&
    typeof candidate.createBlockingRelation === "function"
  );
}

const teamDenied = (): WorkSourceResult<never> => ({
  ok: false,
  error: { kind: "scope_violation", rule: "allowed_teams", reason: "the team is not allowed" },
});

const unsupported = (capability: string) => async (): Promise<WorkSourceResult<never>> => ({
  ok: false,
  error: { kind: "unsupported", capability, reason: "not available on a plan publisher" },
});

/** Locks a plan publisher to the plan's own team and checks both ends of every blocking link before it is made. */
export function teamPublisher(raw: PlanCapable, teamId: string): WorkSource {
  async function checkRelation(issueId: string, relatedIssueId: string): Promise<WorkSourceResult<true>> {
    if (typeof raw.getIssueFacts === "function") {
      const facts = await raw.getIssueFacts([issueId, relatedIssueId]);
      if (!facts.ok) return facts;
      const from = facts.value.find((item) => item.id === issueId);
      const to = facts.value.find((item) => item.id === relatedIssueId);
      return from?.teamId === teamId && to?.teamId === teamId ? { ok: true, value: true } : teamDenied();
    }
    const [from, to] = await Promise.all([
      raw.getIssue({ kind: "id", id: issueId }),
      raw.getIssue({ kind: "id", id: relatedIssueId }),
    ]);
    if (!from.ok) return from;
    if (!to.ok) return to;
    return from.value.id === issueId &&
      from.value.teamId === teamId &&
      to.value.id === relatedIssueId &&
      to.value.teamId === teamId
      ? { ok: true, value: true }
      : teamDenied();
  }

  return {
    capabilities: () => {
      const { connector, clientSuppliedIds } = raw.capabilities();
      return {
        port: "work-source",
        connector,
        webhooks: false,
        polling: false,
        clientSuppliedIds: clientSuppliedIds === true,
        perRevisionAuthor: false,
        blockingRelations: true,
        milestones: false,
      };
    },
    effectDeclarations: () => [],
    health: () => raw.health(),
    render(destination, payload, labels) {
      if (payload.kind === "comment" && destination.targetRef === payload.issueId)
        return raw.render(destination, payload, labels);
      if (payload.kind !== "create_issue" || payload.teamId !== teamId || destination.targetRef !== teamId) {
        return teamDenied();
      }
      return raw.render(destination, payload, labels);
    },
    async liveFacts(target) {
      if (target.kind !== "team" || target.teamId !== teamId) return teamDenied();
      return raw.liveFacts(target);
    },
    async getIssue(ref) {
      const result = await raw.getIssue(ref);
      if (result.ok && result.value.teamId !== teamId) {
        return {
          ok: false,
          error: { kind: "not_found", resource: "issue", id: ref.kind === "id" ? ref.id : ref.identifier },
        };
      }
      return result;
    },
    async listIssues(query) {
      if (query.teamIds?.some((id) => id !== teamId)) return teamDenied();
      const result = await raw.listIssues({ ...query, teamIds: [teamId] });
      if (!result.ok) return result;
      return {
        ok: true,
        value: {
          ...result.value,
          issues: result.value.issues.filter((issue) => issue.teamId === teamId),
        },
      };
    },
    listQueue: unsupported("queue"),
    async listWorkflowStates(requestedTeamId) {
      if (requestedTeamId !== teamId) return teamDenied();
      return raw.listWorkflowStates(teamId);
    },
    authenticateWebhook: unsupported("webhooks"),
    resolveWebhookScope: unsupported("webhooks"),
    pollChanges: unsupported("polling"),
    async createIssue(input) {
      const fields = input.rendered.renderedFields;
      if (input.rendered.targetRef !== teamId || fields.kind !== "create_issue" || fields.teamId !== teamId) {
        return teamDenied();
      }
      return raw.createIssue(input);
    },
    updateIssue: async () => teamDenied(),
    async updateIssueStatus(input) {
      const issue = await raw.getIssue({ kind: "id", id: input.issueId });
      if (!issue.ok) return issue;
      if (issue.value.teamId !== teamId || issue.value.id !== input.issueId) return teamDenied();
      return raw.updateIssueStatus(input);
    },
    ...(typeof raw.createComment === "function" && {
      async createComment(input) {
        const fields = input.rendered.renderedFields;
        if (fields.kind !== "comment" || input.rendered.targetRef !== fields.issueId) return teamDenied();
        const issue = await raw.getIssue({ kind: "id", id: fields.issueId });
        if (!issue.ok) return issue;
        if (issue.value.teamId !== teamId || issue.value.id !== fields.issueId) return teamDenied();
        return raw.createComment?.(input) ?? teamDenied();
      },
    }),
    async createBlockingRelation({ issueId, relatedIssueId, clientRelationId }) {
      if (issueId === relatedIssueId) {
        return { ok: false, error: { kind: "invalid_input", field: "relatedIssueId", reason: "is the same ticket" } };
      }
      const allowed = await checkRelation(issueId, relatedIssueId);
      if (!allowed.ok) return allowed;
      return raw.createBlockingRelation({
        issueId,
        relatedIssueId,
        ...(clientRelationId === undefined ? {} : { clientRelationId }),
      });
    },
    async probe(query) {
      if (!raw.probe) return unsupported("probe")();
      if (query.kind === "issue" && query.teamId === teamId && query.markerKey && !query.mappedExternalId)
        return raw.probe(query);
      if (query.kind === "comment") {
        const issue = await raw.getIssue({ kind: "id", id: query.issueId });
        if (!issue.ok) return issue;
        return issue.value.id === query.issueId && issue.value.teamId === teamId ? raw.probe(query) : teamDenied();
      }
      if (query.kind === "blocking_relation") {
        const allowed = await checkRelation(query.issueId, query.relatedIssueId);
        return allowed.ok ? raw.probe(query) : allowed;
      }
      return teamDenied();
    },
  };
}

export type ProjectSourceItem = IntakeSource & {
  readonly reader: TicketReader;
  readonly queueReader: Pick<TicketReader, "listQueue">;
  publisher(teamId: string): WorkSource | undefined;
};

interface ActiveReaders {
  readonly digest: string;
  readonly reader: TicketReader;
  readonly takeover: ReturnType<typeof takeoverTracker>;
  readonly publishers: Map<string, TicketReader>;
}

type ConnectedTracker = { entry: TrackerEntry; open: OpenTracker; current?: ActiveReaders };

function allReaders(current: ActiveReaders | undefined): TicketReader[] {
  return current ? [current.reader, ...current.publishers.values()] : [];
}

/** Finds what a start needs to know of its project in what the setup stored. */
export async function projectSource(
  trackers: readonly TrackerEntry[],
  db: Repositories,
  env: NodeJS.ProcessEnv,
  reload: typeof loadTrackers = loadTrackers,
) {
  const principal = gateway(env);
  const packs = await loadPacks();
  const { entries, refused: refusedWorkTypes } = await loadOwnWorkTypes(
    env.FACTORY_OWN_ROOT,
    packs,
    whyOwnWorkTypeCannotRun,
    console.error,
  );
  const workTypes = [...packs.workTypes, ...entries];
  const ownWorkTypes = new Set(entries.map(({ definition }) => definition.typeId));
  const readers = new Map<string, ConnectedTracker>();
  let stopping = false;
  const teamReads = new AbortController();
  const connect = (projectId: string, entry: TrackerEntry): ConnectedTracker => {
    const known = readers.get(projectId);
    if (known?.entry === entry) return known;
    const open = entry.connect(
      // The cached reader outlives the caller who first asked for tickets.
      trackerQuota(async () => {
        const scope = await db.resolveScope(principal, projectId);
        if (!scope.ok) throw new Error("Cannot open the tracker account");
        return scope.value;
      }),
    );
    const connected = { entry, open };
    readers.set(projectId, connected);
    return connected;
  };
  let loading: Promise<readonly TrackerEntry[]> | undefined;
  const source = async (context: ProjectContext): Promise<ProjectSourceItem | undefined> => {
    const stored = await readProjectSetup(context);
    if (stopping) return;
    const connector = stored?.setup.configuration.connectors.find(({ port }) => port === "work-source");
    let entry = connector && trackerNamed(trackers, connector.connector);
    if (stored?.snapshot && connector && !entry && env.FACTORY_OWN_ROOT !== undefined) {
      loading ??= reload(env, trackers)
        .then((list) => (trackers = list))
        .finally(() => {
          loading = undefined;
        });
      entry = trackerNamed(await loading, connector.connector);
      if (stopping) return;
    }
    const { projectId } = context;
    const known = readers.get(projectId);
    // A changed file may remove the tracker or allow other teams. Keep the queue across replacements.
    if (known?.current && (!stored?.snapshot || known.current.digest !== stored.digest)) {
      for (const active of allReaders(known.current)) void active.dispose?.();
      delete known.current;
    }
    if (!stored?.snapshot) return undefined;
    const { values } = stored.snapshot;
    const bindings = values["project.bindings.{role}"];
    const { provider, profileId, workType: typeId, allowedTeamIds } = stored.setup;
    if (!connector || !entry) return undefined;
    const { connectorInstanceId } = connector;
    const { digest } = stored;
    // What the tracker shares between its readers stays when the file changes, but not when it names another tracker.
    const connected = connect(projectId, entry);
    const { open } = connected;
    const reader = connected.current?.reader ?? open({ connectorInstanceId, allowedTeamIds });
    if (!reader) return undefined;
    const current: ActiveReaders = connected.current ?? {
      digest,
      reader,
      takeover: takeoverTracker(reader, async () => {
        const scope = await db.resolveScope(principal, projectId);
        if (!scope.ok) return [];
        const { takenOver } = await readTogether(scope.value, (read) => read.ticketsAtWork(connectorInstanceId));
        return [...takenOver.keys()];
      }),
      publishers: new Map(),
    };
    connected.current = current;
    return {
      reader,
      queueReader: current.takeover,
      publisher(teamId: string) {
        if (stopping || !allowedTeamIds.includes(teamId) || readers.get(projectId)?.current !== current) {
          return undefined;
        }
        const existing = current.publishers.get(teamId);
        if (existing) return isPlanCapable(existing) ? teamPublisher(existing, teamId) : undefined;
        const opened = open({ connectorInstanceId, allowedTeamIds: [teamId] });
        if (!opened) return undefined;
        if (!isPlanCapable(opened)) {
          void opened.dispose?.();
          return undefined;
        }
        current.publishers.set(teamId, opened);
        return teamPublisher(opened, teamId);
      },
      workTypes,
      refusedWorkTypes,
      ownWorkTypes,
      profiles: values["user.model_profiles.{id}"],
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
            bindings: bindings.validator?.chain.length ? bindings : { ...bindings, validator: { chain: [profileId] } },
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
    teamReader(projectId: string, entry: TrackerEntry): TrackerEntry["readTeams"] {
      if (stopping) return async () => undefined;
      // Trackers with their own name reader do not need a ticket reader or its quota.
      if (entry.readTeams || entry.id !== "connector-linear") return entry.readTeams;
      const read = connect(projectId, entry).open.readTeams;
      return read && ((tracker, signal) => read(tracker, AbortSignal.any([signal, teamReads.signal])));
    },
    async takeoverStatus(context: ProjectContext) {
      const current = readers.get(context.projectId)?.current;
      if (stopping || !current) return undefined;
      const stored = await readProjectSetup(context);
      if (!stored?.snapshot || stored.digest !== current.digest) return undefined;
      const tracker = stored.setup.configuration.connectors.find(({ port }) => port === "work-source");
      if (!tracker) return undefined;
      return (instance: string, id: string) =>
        !stopping && instance === tracker.connectorInstanceId && readers.get(context.projectId)?.current === current
          ? current.takeover.read(id)
          : undefined;
    },
    stopReads() {
      stopping = true;
      teamReads.abort();
      for (const { current } of readers.values()) {
        for (const active of allReaders(current)) active.stopReads?.();
      }
    },
    async dispose() {
      await Promise.allSettled(
        Array.from(readers.values()).flatMap(({ current }) => allReaders(current).map((active) => active.dispose?.())),
      );
    },
  });
}
