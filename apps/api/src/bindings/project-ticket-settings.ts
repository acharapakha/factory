import { setTimeout as pause } from "node:timers/promises";
import {
  type Digest,
  type InstanceProjects,
  validateDigest,
  validateProjectTeamName,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ticketSettingsOfFile } from "@acharapakha/factory-features/projects/api";
import { searchTeam } from "./project-find.ts";
import { readPrivateText } from "./project-requests.ts";
import { type TrackerEntry, trackerNamed } from "./trackers.ts";

type Values = NonNullable<ReturnType<typeof ticketSettingsOfFile>>;
type Origins = { allowedTeamIds?: Digest; workType?: Digest };
type Settings = NonNullable<InstanceProjects["projects"][number]["settings"]>;

type TeamReference = NonNullable<Settings["teams"]>["current"][number];
type Connection = { connector: string; connectorInstanceId: string };

export const sameTracker = (a: Connection | undefined, b: Connection | undefined) =>
  a?.connector === b?.connector && a?.connectorInstanceId === b?.connectorInstanceId;

export async function describeProjectTeams(
  entries: readonly TrackerEntry[],
  connection: Connection | undefined,
  ids: readonly string[],
  clean: (name: string) => Promise<boolean | undefined>,
  teamReader?: (entry: TrackerEntry) => TrackerEntry["readTeams"],
): Promise<TeamReference[]> {
  const entry = connection && trackerNamed(entries, connection.connector);
  if (!entry || !connection) return ids.map((id) => ({ id }));
  const { connectorInstanceId } = connection;
  const wanted = new Set(ids);
  const names = new Map<string, string>();
  const record = (team: { id: string; name: string }) => {
    if (team && wanted.has(team.id) && validateProjectTeamName(team.name)) names.set(team.id, team.name);
  };
  const timer = new AbortController();
  const read = async () => {
    const readTeams = teamReader?.(entry) ?? entry.readTeams;
    if (readTeams) {
      const found = await readTeams.call(entry, { connectorInstanceId, allowedTeamIds: [...wanted] }, timer.signal);
      if (Array.isArray(found)) found.forEach(record);
      return;
    }
    // Older connectors can answer with find if their search accepts IDs.
    await Promise.all(
      [...wanted].map(async (id) => {
        const match = await searchTeam(entry, id);
        if (match.ok && match.team.id === id && sameTracker(match.settings, connection)) record(match.team);
      }),
    );
  };
  // Linear needs time for both the login check and the first team page.
  const waitMs = entry.id === "connector-linear" ? 24_000 : 5_000;
  try {
    await Promise.race([read(), pause(waitMs, undefined, { signal: timer.signal, ref: false })]);
  } catch {
    // The tracker can fail without making the installed settings unavailable.
  } finally {
    timer.abort();
  }
  return Promise.all(
    ids.map(async (id) => {
      const name = names.get(id);
      return name && (await clean(name).catch(() => false)) ? { id, name } : { id };
    }),
  );
}

const teamsDigest = (ids: readonly string[]) => digest([...new Set(ids)].sort());

/** Record only the fields this change actually replaced. */
export function changedTicketSettings(
  before: Pick<Values, "allowedTeamIds" | "workType">,
  after: Pick<Values, "allowedTeamIds" | "workType">,
): Origins {
  const priorTeams = teamsDigest(before.allowedTeamIds);
  const teams = teamsDigest(after.allowedTeamIds);
  return {
    ...(priorTeams !== teams && { allowedTeamIds: teams }),
    ...(before.workType !== after.workType && { workType: digest(after.workType) }),
  };
}

export function readTicketSettingsChange(file: string, draftDigest: Digest): Origins | undefined {
  try {
    const text = readPrivateText(file, 512);
    if (!text) return;
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || !("draftDigest" in value) || value.draftDigest !== draftDigest) return;
    return {
      ...("allowedTeamIds" in value &&
        validateDigest(value.allowedTeamIds) && { allowedTeamIds: value.allowedTeamIds }),
      ...("workType" in value && validateDigest(value.workType) && { workType: value.workType }),
    };
  } catch {
    // Older changes and unreadable origin records leave the project file as the known source.
    return undefined;
  }
}

export function describeTicketSettings(
  current: { allowedTeamIds: readonly string[]; workType: string; tracker?: Connection | undefined },
  next: Values | undefined,
  origins: Origins,
): Settings {
  const teams = teamsDigest(current.allowedTeamIds);
  return {
    allowedTeamIds: {
      current: { value: [...current.allowedTeamIds], source: origins.allowedTeamIds === teams ? "change" : "file" },
      ...(next &&
        (teamsDigest(next.allowedTeamIds) !== teams || !sameTracker(current.tracker, next.tracker)) && {
          next: next.allowedTeamIds,
        }),
    },
    workType: {
      current: { value: current.workType, source: origins.workType === digest(current.workType) ? "change" : "file" },
      ...(next && next.workType !== current.workType && { next: next.workType }),
    },
  };
}
