import { isDeepStrictEqual } from "node:util";
import {
  type CommandReceipt,
  type Labels,
  type ProblemCode,
  type ProjectId,
  type QuotaQuery,
  type RuntimeManifest,
  type SettingsValues,
  type TicketText,
  validateDigest,
  validateId,
  validateSubmitIntake,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import type { Digest } from "@acharapakha/factory-contracts/digest";
import {
  buildWorkItemStart,
  chooseWorkType,
  isReadOnlyTicketWork,
  type ReadyTicket,
  readTicket,
  selectTicketWorkType,
} from "@acharapakha/factory-features/intake/api";
import { checkActiveBindings } from "@acharapakha/factory-features/projects/api";
import { checkedProfile, profileCheck } from "@acharapakha/factory-features/session/api";
import {
  declineCommand,
  isProjectActive,
  type ProjectContext,
  REPAIR_SOURCE,
  RETRO_SOURCE,
  readCapacityPools,
  readItemIntake,
  readRuntimeRelease,
  readTogether,
  readTrackerVersion,
  replayCommand,
  SUGGESTION_SOURCE,
  submitIntake,
  TransactionError,
  WORK_TYPE_MISMATCH,
  WORK_TYPE_RELEASE_MISMATCH,
} from "@acharapakha/factory-platform-db";
import { isMcp } from "./chat-login.ts";
import { commandRequest, open, openForOwnerOrChat, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import type { ProjectReady } from "./readiness.ts";
import { trackerDeadlines } from "./tracker-quota.ts";

export interface IntakeSource {
  /** Reads this project's tracker, and no other. */
  readonly reader: Parameters<typeof readTicket>[0];
  readonly project: Parameters<typeof buildWorkItemStart>[0];
  /** The shipped work types and the usable own entries. */
  readonly workTypes: readonly WorkTypePackEntry[];
  readonly refusedWorkTypes?: ReadonlyMap<string, string>;
  readonly ownWorkTypes?: ReadonlySet<string>;
  readonly profiles?: SettingsValues["user.model_profiles.{id}"];
  /** Of the setup that all this comes from. A start is refused if the project got another one meanwhile. */
  readonly setupDigest?: string;
}
interface Options {
  readonly ready: ProjectReady;
  readonly researchAvailable?: boolean;
  readonly db: Repositories;
  readonly passed?: (projectId: ProjectId) => ReadonlySet<Digest> | undefined;
  readonly servingBuild: string;
  /** What was set up for this project, or undefined while nothing is. */
  readonly source: (context: ProjectContext) => Promise<IntakeSource | undefined>;
}

/** The tracker gave no answer about the ticket. Storing that would refuse this command for good. */
const NO_ANSWER = ["rate_limited", "timeout", "unavailable", "ambiguous_uncertain"];

/** A refusal's reason may carry words after its code. The receipt has room for the code, or for the open item's ID. */
function refusal(reason: string, code: ProblemCode = "invalid_request"): NonNullable<CommandReceipt["decline"]> {
  const [short] = reason.split(":");
  const recoveryRef = [reason, short].find(validateId);
  return { code, recovery: recoveryRef === undefined ? { variant: "none" } : { variant: "ref", recoveryRef } };
}

/** Only new work needs a pass. A duplicate still names its original item after a runner restart. */
function checkStart(
  start: ReturnType<typeof buildWorkItemStart>,
  choices: IntakeSource["project"]["choices"],
  workType: WorkTypePackEntry,
  manifest: RuntimeManifest,
  passed: ReadonlySet<Digest> | undefined,
  profiles?: IntakeSource["profiles"],
): ReturnType<typeof buildWorkItemStart> {
  if (!start.ok) return start;
  function refusalFor(profileId: string, provider: string | undefined) {
    const pinned = manifest.profiles.find((p) => p.profileId === profileId && p.provider === provider);
    if (!pinned) return `profile_missing:${profileId}`;
    const { adapter, cli } = pinned;
    const check = profileCheck(profileId, {
      provider: pinned.provider,
      adapterVersion: adapter.version,
      configDigest: adapter.digest,
      cliVersion: cli.version,
      cliDigest: cli.digest,
    });
    const profile = profiles?.[profileId];
    if (
      !passed?.has(check) &&
      !(
        profile &&
        profile.provider === provider &&
        passed?.has(checkedProfile(profileId, profile, { cliVersion: cli.version, cliDigest: cli.digest }))
      )
    )
      return `profile_not_checked:${profileId}`;
  }
  const roles = [];
  for (const { stageId, primaryRole } of workType.stageBindings) {
    // The optional review uses live eligibility when the report is ready.
    if (workType.definition.typeId === "research" && stageId === "review") continue;
    const tasks = start.value.stagePlans[stageId]?.tasks ?? [];
    if (choices && (primaryRole !== "researcher" || choices.bindings.researcher?.chain.length)) {
      if (tasks.length) roles.push(primaryRole);
      continue;
    }
    // Without a choice for the role, its tasks name the project's own profile.
    for (const task of tasks) {
      const error = "profileId" in task && refusalFor(task.profileId, task.provider);
      if (error) return { ok: false, error };
    }
  }
  const error = choices && checkActiveBindings(choices, roles, refusalFor);
  return error ? { ok: false, error } : start;
}

async function activeRelease(context: ProjectContext, read = readRuntimeRelease) {
  const release = await read(context);
  return release?.revoked ? undefined : release;
}

/** The same choices, with only these profiles for the role. */
function choicesOf(
  choices: IntakeSource["project"]["choices"],
  { role, profiles }: { role: string; profiles: string[] },
): IntakeSource["project"]["choices"] {
  const binding = choices?.bindings[role];
  if (!choices || !binding || (role === "researcher" && !binding.chain.length)) return choices;
  return { ...choices, bindings: { ...choices.bindings, [role]: { ...binding, chain: profiles } } };
}

function prepare(
  context: ProjectContext,
  project: IntakeSource["project"],
  chosen: WorkTypePackEntry,
  ticket: Extract<Awaited<ReturnType<typeof readTicket>>, { ok: true }>["value"],
  release: { releaseId: string; manifest: RuntimeManifest },
  passed: Options["passed"],
  ownWorkTypes: IntakeSource["ownWorkTypes"],
  profiles: IntakeSource["profiles"],
) {
  const { connectorInstanceId, id, identifier, title, url, teamId, stateId } = ticket;
  const objective = ticket.objective(chosen);
  const workType = chosen.definition.typeId;
  return {
    source: {
      connectorInstanceId,
      sourceObjectId: id,
      ticket: {
        identifier,
        objective,
        tracker: { teamId, stateId },
        ...(title !== undefined && { title }),
        ...(url !== undefined && { url }),
      },
      workType,
      releaseId: release.releaseId,
    },
    /** Check the account's profiles for the starting role while keeping the full chain in the start. */
    build(tryNumber: number, accountProfiles?: { role: string; profiles: string[] }) {
      const start = buildWorkItemStart(
        { ...project, workType },
        chosen,
        ticket,
        tryNumber,
        ownWorkTypes?.has(workType),
      );
      const choices = accountProfiles ? choicesOf(project.choices, accountProfiles) : project.choices;
      return choices || passed
        ? checkStart(start, choices, chosen, release.manifest, passed?.(context.projectId), profiles)
        : start;
    },
  };
}

/** These starts are the factory's own, and no tracker has a ticket for them. */
const WITHOUT_TICKET: readonly string[] = [RETRO_SOURCE, SUGGESTION_SOURCE, REPAIR_SOURCE];

/**
 * The task text of the item's ticket as its tracker has it now, or null for work without a ticket. It passes the same
 * checks as at a start. Throws when the ticket can't be read, so nobody takes the earlier text for the current one.
 */
export async function currentTicket(
  context: ProjectContext,
  itemId: string,
  source: Options["source"],
  read = readItemIntake,
) {
  const intake = await read(context, itemId);
  if (!intake) throw new Error("The item has no start");
  const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
  if (WITHOUT_TICKET.includes(connectorInstanceId)) return null;
  const setup = await source(context);
  if (setup?.project.connectorInstanceId !== connectorInstanceId)
    throw new Error("The project no longer uses the ticket's tracker");
  const workType = setup.workTypes.find(({ definition }) => definition.typeId === intake.workType);
  if (!workType) throw new Error("The kind of work of the item is not available");
  // A ticket that moves to another team gets a new key, so only its ID finds it for certain.
  const issue = await setup.reader.getIssue({ kind: "id", id: sourceObjectId });
  if (!issue.ok) throw new Error(`The ticket could not be read: ${issue.error.kind}`);
  if (issue.value.id !== sourceObjectId) throw new Error("The tracker answered with another ticket");
  const ticket = await readTicket({ getIssue: async () => issue }, setup.project, issue.value.identifier);
  if (!ticket.ok) throw new Error(`The ticket could not be read: ${ticket.error}`);
  return ticket.value.objective(workType);
}

interface RoleAccount {
  readonly account: QuotaQuery;
  /** The profiles of the starting role that use this account. */
  readonly profiles: string[];
}

/** The accounts of the starting role in chain order. Empty if a profile has no single pool. */
async function roleAccounts(
  context: ProjectContext,
  { choices, profileId, provider }: IntakeSource["project"],
  role: string,
  pools: (context: ProjectContext, id: string) => Promise<readonly QuotaQuery[]> = readCapacityPools,
) {
  const chain = choices?.bindings[role]?.chain;
  const usePrimary = !choices || (role === "researcher" && !chain?.length);
  const accounts: RoleAccount[] = [];
  for (const id of (usePrimary ? [profileId] : chain) ?? []) {
    const [pool, other] = await pools(context, id);
    const expected = usePrimary ? provider : choices.profiles[id]?.provider;
    if (!pool || other || pool.provider !== expected) return [];
    const account = { provider: pool.provider, providerAccountRef: pool.providerAccountRef };
    const known = accounts.find((one) => isDeepStrictEqual(one.account, account));
    if (known) known.profiles.push(id);
    else accounts.push({ account, profiles: [id] });
  }
  return accounts;
}

/** Only these can end differently with another account. */
const RETRY_WITH_NEXT_ACCOUNT: ReadonlySet<string> = new Set([
  "quota_limited",
  "provider_unavailable",
  "profile_missing",
  "profile_not_checked",
  "unsatisfiable_diversity",
]);

/** Admission checks one account under its lock. The session chooses again from the whole list. */
async function submitWith<T extends { variant: string; reason?: string }>(
  first: RoleAccount,
  others: readonly RoleAccount[],
  submit: (account: RoleAccount) => Promise<T>,
) {
  let result = await submit(first);
  for (const next of others) {
    if (result.variant !== "refused" || !RETRY_WITH_NEXT_ACCOUNT.has(result.reason?.split(":", 1)[0] ?? "")) break;
    result = await submit(next);
  }
  return result;
}

const startingRole = ({ definition, stageBindings }: WorkTypePackEntry) =>
  stageBindings.find(({ stageId }) => stageId === definition.initialStage)?.primaryRole;

/**
 * Admits an internal source through the ordinary start checks, without tracker state. A retro with nothing readable is
 * admitted without a usable profile, and `profileError` then says what the next start of an agent would be refused for.
 */
export async function admitWithoutTracker(
  context: ProjectContext,
  { project, setupDigest, profiles: configuredProfiles, ownWorkTypes }: IntakeSource,
  source: typeof RETRO_SOURCE | typeof SUGGESTION_SOURCE,
  chosen: WorkTypePackEntry,
  id: string,
  objective: { text: string; labels: Labels; nothingReadable?: boolean },
  ready: ProjectReady,
  passed: NonNullable<Options["passed"]>,
) {
  const refused = (reason: string) => ({ variant: "refused", reason }) as const;
  if (!setupDigest || context.projectId !== project.projectId || !ready(context.projectId))
    return refused("project_not_ready");
  const workType = chosen.definition.typeId;
  const release = await activeRelease(context);
  if (!release) return refused(WORK_TYPE_RELEASE_MISMATCH);
  const role = startingRole(chosen);
  if (!role) return refused("invalid_bindings");
  const [first, ...next] = await roleAccounts(context, project, role);
  if (!first) return refused("provider_unavailable");
  const scope = { ...project, workType, connectorInstanceId: source, allowedTeamIds: [source] };
  let profileError: string | undefined;
  const submit = ({ account, profiles }: RoleAccount) =>
    submitIntake(context, {
      source: {
        connectorInstanceId: source,
        sourceObjectId: id,
        ticket: { identifier: id, objective },
        workType,
        releaseId: release.releaseId,
        setupDigest,
        trackerVersion: 0,
      },
      build: (tryNumber) => {
        const start = buildWorkItemStart(
          scope,
          chosen,
          {
            projectId: context.projectId,
            connectorInstanceId: source,
            teamId: source,
            id,
          },
          tryNumber,
          ownWorkTypes?.has(workType),
        );
        const { nothingReadable } = objective;
        const checked = checkStart(
          start,
          // No other account is tried for a retro that only has to end, so all its profiles are looked at here.
          nothingReadable ? project.choices : choicesOf(project.choices, { role, profiles }),
          chosen,
          release.manifest,
          passed(context.projectId),
          configuredProfiles,
        );
        if (!nothingReadable || !start.ok || checked.ok) return checked;
        // Its admission ends it before any agent, so the error is only told.
        profileError = checked.error;
        return start;
      },
      ready: () => ready(context.projectId),
      blockerIds: [],
      account,
      deadlines: trackerDeadlines,
    });
  return { ...(await submitWith(first, next, submit)), profileError };
}

interface AutomaticRequest {
  source: ReturnType<typeof prepare>["source"] & { setupDigest: string; trackerVersion: number };
  build: (attempt: number) => ReturnType<typeof buildWorkItemStart>;
  ready: () => boolean;
  blockerIds: readonly string[];
  account: QuotaQuery;
  deadlines: typeof trackerDeadlines;
}
const automaticStorage = {
  isProjectActive,
  readRuntimeRelease,
  readTrackerVersion,
  readCapacityPools,
  submit: (context: ProjectContext, request: AutomaticRequest) => submitIntake(context, request),
};
export type AutomaticStorage = Omit<typeof automaticStorage, "readCapacityPools"> & {
  readCapacityPools: NonNullable<Parameters<typeof roleAccounts>[3]>;
};

/** Internal only. The gateway supplies the same setup used for selection and the current runner checks. */
export async function admitAuto(
  context: ProjectContext,
  { project, reader, workTypes, refusedWorkTypes, ownWorkTypes, setupDigest, profiles }: IntakeSource,
  selected: ReadyTicket,
  ready: ProjectReady,
  passed: NonNullable<Options["passed"]>,
  researchAvailable?: boolean,
  labeled?: WorkTypePackEntry,
  storage: AutomaticStorage = automaticStorage,
) {
  const refused = (reason: string) => ({ variant: "refused", reason }) as const;
  if (!setupDigest || context.projectId !== project.projectId || !ready(context.projectId))
    return refused("project_not_ready");
  if (!(await storage.isProjectActive(context))) return refused("project_suspended");
  const sentence = refusedWorkTypes?.get(selected.workType) ?? refusedWorkTypes?.get(project.workType);
  if (sentence) return { variant: "refused", reason: "unsupported_work_type", sentence } as const;
  let chosen = labeled;
  if (!chosen) {
    const fallback = chooseWorkType(project.workType, workTypes, selected.workType);
    if (!fallback.ok) return refused(fallback.error);
    chosen = fallback.value;
  }
  const readOnly = isReadOnlyTicketWork(chosen);
  if (readOnly && !researchAvailable) return refused("result_unavailable");
  const release = await activeRelease(context, storage.readRuntimeRelease);
  if (!release) return refused(WORK_TYPE_RELEASE_MISMATCH);
  const role = startingRole(chosen);
  if (!role) return refused("invalid_bindings");
  const [first, ...others] = await roleAccounts(context, project, role, storage.readCapacityPools);
  if (!first) return refused("provider_unavailable");
  const trackerVersion = await storage.readTrackerVersion(context);
  const ticket = await readTicket(reader, project, selected.identifier, selected);
  if (!ticket.ok) return refused(ticket.error);
  const prepared = prepare(context, project, chosen, ticket.value, release, passed, ownWorkTypes, profiles);
  const submit = ({ account, profiles }: RoleAccount) =>
    storage.submit(context, {
      source: { ...prepared.source, setupDigest, trackerVersion },
      build: (tryNumber) => prepared.build(tryNumber, { role, profiles }),
      ready: () => ready(context.projectId),
      blockerIds: selected.blockerIds,
      account,
      deadlines: trackerDeadlines,
    });
  return submitWith(first, others, submit);
}

/** Starts a ticket. The receipt is stored with the start, and the relay hands the start to the workflow. */
export function intakeBindings({
  db,
  servingBuild,
  source,
  ready,
  passed,
  researchAvailable,
}: Options): readonly Binding[] {
  return [
    [
      "GetTicket",
      async (caller, _input, { projectId, id: key = "" }): Promise<TicketText | undefined> => {
        const context = await (isMcp(caller) ? open : openForOwnerOrChat)(db, caller, projectId);
        if (!context) return undefined;
        const target = { projectId: context.projectId, key };
        const refuse = (reason: string): TicketText => ({ ...target, answer: { variant: "refusal", reason } });
        if (!(await isProjectActive(context)) || !ready(context.projectId)) return refuse("project_not_ready");
        const setup = await source(context);
        if (!setup) return refuse("project_not_set_up");
        const ticket = await readTicket(setup.reader, setup.project, key);
        if (!ticket.ok) return refuse(ticket.error);
        // The project may no longer allow this team by the time the tracker answers.
        if ((await source(context))?.reader !== setup.reader) return refuse("project_changed");
        const { text, objective, revision } = ticket.value;
        return { ...target, answer: { variant: "ticket", ...text, labels: objective().labels, revision } };
      },
    ],
    [
      "SubmitIntake",
      async (caller, input, { projectId }, _stepUp, check, _cleanResult, checkLogin) => {
        const context = await openForOwnerOrChat(db, caller, projectId);
        if (!context) return undefined;
        await check?.();
        const command = readCommand(input);
        const { payload, expectedRevision } = command;
        if (expectedRevision !== undefined && !validateDigest(expectedRevision))
          throw new OperationProblem("invalid_request");
        if (!validateSubmitIntake(payload)) throw new Error("Invalid command");
        const { ticketRef, workType } = payload;
        const request = commandRequest("SubmitIntake", ticketRef, command, { ...payload }, servingBuild);
        // The project can become read-only while the tracker is answering.
        const store = (work: Promise<CommandReceipt>) =>
          storeCommand(work).catch(async (error: unknown) => {
            if (error instanceof TransactionError && error.code === "rejected" && !(await isProjectActive(context)))
              throw new OperationProblem("unroutable");
            throw error;
          });
        const decline = (reason: string, code?: ProblemCode) =>
          store(declineCommand(context, request, refusal(reason, code)));

        // A repeat must not depend on the tracker, or on what the ticket says by now.
        const earlier = await storeCommand(replayCommand(context, request).then((receipt) => receipt ?? null));
        if (earlier) return earlier;
        // An archived project is read-only, even for a refusal.
        if (!(await isProjectActive(context))) throw new OperationProblem("unroutable");
        if (!ready(context.projectId)) return decline("project_not_ready", "unroutable");
        const setup = await source(context);
        if (!setup) return decline("project_not_set_up", "unroutable");
        const { reader, project, setupDigest, profiles, ownWorkTypes, refusedWorkTypes } = setup;
        const why = refusedWorkTypes?.get(workType ?? project.workType) ?? refusedWorkTypes?.get(project.workType);
        if (why) throw new OperationProblem("invalid_request", why);
        const initial = chooseWorkType(project.workType, setup.workTypes, workType);
        if (!initial.ok) {
          if (initial.error === "review_weakened") {
            const open = (await readTogether(context, (read) => read.openIntakes())).filter(
              (item) =>
                item.record.sourceObject.connectorInstanceId === project.connectorInstanceId &&
                item.workType !== workType,
            );
            const same = open.find((item) => item.ticket.identifier === ticketRef);
            if (same) return decline(`${WORK_TYPE_MISMATCH}:${same.itemId}`);
            if (open.length) {
              // A renamed ticket keeps its source ID.
              const ticket = await readTicket(reader, project, ticketRef);
              if (!ticket.ok && NO_ANSWER.includes(ticket.error))
                throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
              if (ticket.ok) {
                const renamed = open.find((item) => item.record.sourceObject.sourceObjectId === ticket.value.id);
                if (renamed) return decline(`${WORK_TYPE_MISMATCH}:${renamed.itemId}`);
              }
            }
          }
          return decline(initial.error);
        }
        if (isReadOnlyTicketWork(initial.value) && !researchAvailable) return decline("result_unavailable");
        const release = await activeRelease(context);
        if (!release) return decline(WORK_TYPE_RELEASE_MISMATCH);
        const trackerVersion = await readTrackerVersion(context);
        const ticket = await readTicket(reader, project, ticketRef);
        if (!ticket.ok) {
          if (NO_ANSWER.includes(ticket.error)) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
          return decline(ticket.error);
        }
        if (expectedRevision !== undefined && expectedRevision !== ticket.value.revision)
          return decline("ticket_changed", "stale_revision");
        const choice = selectTicketWorkType(
          { title: ticket.value.text.title, labels: ticket.value.labels },
          initial.value,
          setup.workTypes,
          workType,
          refusedWorkTypes,
        );
        if (!choice.ok) {
          if (typeof choice.error === "string") return decline(choice.error);
          throw new OperationProblem("invalid_request", choice.error.sentence);
        }
        const { workType: selected, labeled } = choice.value;
        let chosen = labeled ?? initial.value;
        if (selected !== chosen.definition.typeId) {
          const why = refusedWorkTypes?.get(selected);
          if (why) throw new OperationProblem("invalid_request", why);
          const inferred = chooseWorkType(project.workType, setup.workTypes, selected);
          if (!inferred.ok) return decline(inferred.error);
          chosen = inferred.value;
        }
        if (isReadOnlyTicketWork(chosen) && !researchAvailable) return decline("result_unavailable");
        const prepared = prepare(context, project, chosen, ticket.value, release, passed, ownWorkTypes, profiles);
        // The tracker can take a minute to answer. A login that ended meanwhile starts nothing.
        await checkLogin?.();
        return store(
          submitIntake(
            context,
            request,
            {
              ...prepared.source,
              trackerVersion,
              ...(setupDigest === undefined ? {} : { setupDigest }),
            },
            (tryNumber) => prepared.build(tryNumber),
            (reason) => refusal(reason, reason === "ticket_changed" ? "stale_revision" : "invalid_request"),
            () => ready(context.projectId),
          ),
        );
      },
    ],
  ];
}
