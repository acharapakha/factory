import { type Digest, type InstanceProjects, validateDigest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ticketSettingsOfFile } from "@acharapakha/factory-features/projects/api";
import { readPrivateText } from "./project-requests.ts";

type Values = NonNullable<ReturnType<typeof ticketSettingsOfFile>>;
type Origins = { allowedTeamIds?: Digest; workType?: Digest };
type Settings = NonNullable<InstanceProjects["projects"][number]["settings"]>;

export type Connection = { connector: string; connectorInstanceId: string };

export const sameTracker = (a: Connection | undefined, b: Connection | undefined) =>
  a?.connector === b?.connector && a?.connectorInstanceId === b?.connectorInstanceId;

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
