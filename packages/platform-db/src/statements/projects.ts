import {
  type Digest,
  type ProjectConfiguration,
  type SettingsSnapshotResult,
  type SettingsValues,
  validateDigest,
  validateId,
  validateProjectConfiguration,
  validateProjectId,
  validateSettingsPatchForUser,
  validateSettingsSnapshotResult,
} from "@acharapakha/factory-contracts";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import { grantKind, instanceProject, lifecycle, live, projectKind, setupLock } from "../directory.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { OPEN_WORK } from "./releases.ts";
import { deliveries, shipments } from "./work.ts";

export { effects } from "./work.ts";
export { deliveries, OPEN_WORK };

/** The choices of the project file that services read later. */
export interface ProjectSetup {
  readonly provider: string;
  readonly profileId: string;
  readonly workType: string;
  readonly allowedTeamIds: readonly string[];
  readonly configuration: ProjectConfiguration;
  readonly run?: "machine";
}

/** The owner's settings as they were read for this project. Services can't open the reserved project they live in. */
export interface OwnerLayer {
  readonly layer: "user";
  readonly subjectId: string;
  readonly values: Partial<SettingsValues>;
  readonly revision: number;
  readonly hash: Digest;
}

const mapping = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function validOwnerLayer(value: unknown): value is OwnerLayer {
  return (
    mapping(value) &&
    value.layer === "user" &&
    validateId(value.subjectId) &&
    Number.isSafeInteger(value.revision) &&
    validateDigest(value.hash) &&
    validateSettingsPatchForUser(value.values)
  );
}

export function validSetup(value: unknown): value is ProjectSetup {
  if (!mapping(value) || Object.keys(value).length !== ("run" in value ? 6 : 5)) return false;
  const { provider, profileId, workType, allowedTeamIds, configuration, run } = value;
  return (
    (!("run" in value) || run === "machine") &&
    validateId(provider) &&
    validateId(profileId) &&
    validateId(workType) &&
    Array.isArray(allowedTeamIds) &&
    allowedTeamIds.length > 0 &&
    allowedTeamIds.every((team) => validateId(team)) &&
    validateProjectConfiguration(configuration)
  );
}

export interface StoredSetup {
  readonly setup: ProjectSetup;
  readonly digest: string;
  readonly failedStep: string | undefined;
  readonly snapshot: SettingsSnapshotResult | undefined;
  readonly ownerLayer: OwnerLayer | undefined;
}

const read =
  "select setup,encode(setup_digest,'hex') as digest,failed_step,snapshot,owner_layer from public.project_setups";
function stored(row: Readonly<Record<string, unknown>>): StoredSetup {
  const { setup, digest, failed_step: failedStep, snapshot, owner_layer: ownerLayer } = row;
  if (
    !validSetup(setup) ||
    typeof digest !== "string" ||
    (failedStep !== null && !validateId(failedStep)) ||
    (snapshot !== null && !validateSettingsSnapshotResult(snapshot)) ||
    (ownerLayer !== null && !validOwnerLayer(ownerLayer))
  )
    throw new Error("Invalid project setup");
  return {
    setup,
    digest: `sha256:${digest}`,
    failedStep: failedStep ?? undefined,
    snapshot: snapshot ?? undefined,
    ownerLayer: ownerLayer ?? undefined,
  };
}

export const readSetup = declare<[], StoredSetup>("callback", read, stored);

// Both inventories start with the whole directory, even when setup never finished.
export const projectEntries = declare<[], ProjectId>(
  "private",
  `select id,kind,lifecycle,version from public.projects where kind<>${projectKind.instance} order by id`,
  ({ id }) => {
    if (!validateProjectId(id)) throw new Error("Invalid project");
    return id;
  },
);

export const endedPhases = "('completed','failed','superseded','cancelled')";
// A run has a fence before it has an assembly linking it to an item.
export const runs = `select f.run_id,r.item_id,f.revision,f.run_state->>'tag' as phase
    from public.run_fences f left join public.runs r using(project_id,run_id)
    where coalesce(f.run_state->>'tag','') not in ${endedPhases}`;
export const turns = `select run_id,assignment_id,logical_turn_seq,t.generation,t.attempt_id,
    f.run_state->>'tag' as phase
    from public.turns t join public.run_fences f using(project_id,run_id)
    where reserved`;
export const humanSteps = "select step_id,outcome is not null as ended from public.human_steps";
export const approvals = `select approval_id,item_id,run_id,state from public.approvals
    where state not in ('denied','expired','voided','consumed')`;
// A send-back can leave a plan with no pending step or invocation. Such a plan holds no claim.
export const openKinds = declare<[], string>(
  "private",
  `with tickets as (${OPEN_WORK})
   select 'intakes' as kind where exists(select from tickets where intake_id is not null)
   union all select 'items' where exists(select from tickets where intake_id is null)
   union all select 'runs' where exists(${runs})
   union all select 'deliveries' where exists(${deliveries})
   union all select 'turns' where exists(${turns})
   union all select 'approvals' where exists(${approvals})
   union all select 'effects' where exists(${shipments})`,
  ({ kind }) => {
    if (typeof kind !== "string") throw new Error("Invalid work kind");
    return kind;
  },
);

export const installationClaimed = declare<[], boolean>(
  "private",
  `select from public.project_grants where target_project_id='${instanceProject}' and grant_kind=${grantKind.owner} limit 1`,
  () => true,
);

// Only the operator's entry runs the following statements.
export const lockSetup = declare<[], void>("private", `select pg_advisory_xact_lock(${setupLock})`, () => {});
export const lockDirectory = declare<[], void>(
  "private",
  "select pg_advisory_xact_lock(hashtextextended('project-directory', 1))",
  () => {},
);
const names = Object.keys(lifecycle) as (keyof typeof lifecycle)[];
export const projectRow = declare<[string], { standard: boolean; tag: keyof typeof lifecycle; version: number }>(
  "private",
  "select kind,lifecycle,version from public.projects where id=$1 for update",
  (row) => {
    const tag = names.find((name) => lifecycle[name] === row.lifecycle);
    const { version } = row;
    if (!tag || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)
      throw new Error("Invalid project");
    return { standard: row.kind === projectKind.standard, tag, version };
  },
);
export const insertProject = declare<[string], void>(
  "private",
  `insert into public.projects values ($1,${projectKind.standard},${lifecycle.provisioning},1)`,
  () => {},
);
export const moveProject = declare<[string, number], boolean>(
  "private",
  "update public.projects set lifecycle=$2,version=version+1 where id=$1 returning true",
  () => true,
);
// A closed row stays closed: a conflict changes nothing, and the check after it refuses.
export const addPrincipal = declare<[string], void>(
  "private",
  `insert into public.principals values (decode($1,'hex'),${live},1) on conflict do nothing`,
  () => {},
);
export const addGrant = declare<[string, string, number], void>(
  "private",
  `insert into public.project_grants values (decode($1,'hex'),$2,$3,${live},1) on conflict do nothing`,
  () => {},
);
export const liveGrant = declare<[string, string, number], boolean>(
  "private",
  `select 1 from public.project_grants g join public.principals p on p.id=g.principal_id
   where g.principal_id=decode($1,'hex') and g.target_project_id=$2 and g.grant_kind=$3
     and g.state=${live} and p.state=${live} for share`,
  () => true,
);
/** Whether an existing principal or grant would keep this member out. Setup never changes such a row. */
export const closedMember = declare<[string, string], boolean>(
  "private",
  `select 1 from public.principals where id=decode($1,'hex') and state<>${live}
   union all
   select 1 from public.project_grants where principal_id=decode($1,'hex') and target_project_id=$2
     and (state<>${live} or grant_kind<>${grantKind.member})`,
  () => true,
);
/** Whether another identity already owns this installation or this project. A closed owner still counts. */
export const foreignOwner = declare<[string, string], boolean>(
  "private",
  `select 1 from public.project_grants where target_project_id in ('${instanceProject}',$2)
     and grant_kind=${grantKind.owner} and principal_id<>decode($1,'hex') limit 1`,
  () => true,
);
export const storedSetup = declare<[], StoredSetup>("private", `${read} for update`, stored);
export const everStarted = declare<[], boolean>(
  "private",
  "select from (select from public.intakes union all select from public.items_projection) as started limit 1",
  () => true,
);
/** The services get their access when a project first becomes active, and the row stays when it is closed. */
export const everActive = declare<[string], boolean>(
  "private",
  `select from public.project_grants where target_project_id=$1 and grant_kind=${grantKind.member} limit 1`,
  () => true,
);
export const saveSetup = declare<[string, string, string], void>(
  "private",
  `insert into public.project_setups values ($1,$2,decode($3,'hex'),null,null,null,clock_timestamp())
   on conflict (project_id) do update set setup=excluded.setup,setup_digest=excluded.setup_digest,
     snapshot=null,owner_layer=null,updated_at=excluded.updated_at`,
  () => {},
);
export const finishStep = declare<[string | null, string | null, string | null], boolean>(
  "private",
  `update public.project_setups set failed_step=$1,snapshot=coalesce($2::jsonb,snapshot),
     owner_layer=coalesce($3::jsonb,owner_layer),updated_at=clock_timestamp()
   returning true`,
  () => true,
);

/** What the owner confirmed: on this computer with the folders that commands may read and the project's commands. */
export type PlaceAccess =
  | { readonly place: "sandbox" }
  | {
      readonly place: "machine";
      readonly readable: readonly string[];
      readonly commands: Readonly<Partial<Record<"install" | "build" | "test", string>>>;
    };
export type PlaceChoice = PlaceAccess & { readonly choices: number };

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Stored data is checked again, because it decides what a command on this computer may read. */
function placeChoiceOf({ place, readable, commands, choice }: Readonly<Record<string, unknown>>): PlaceChoice {
  const choices = counter(choice);
  if (place === "sandbox") return { place, choices };
  if (
    place === "machine" &&
    Array.isArray(readable) &&
    readable.every(text) &&
    commands &&
    typeof commands === "object" &&
    Object.entries(commands).every(([name, value]) => ["install", "build", "test"].includes(name) && text(value))
  )
    return { place, readable, commands, choices };
  throw new Error("Invalid place choice");
}

/** The owner's last confirmed choice of where agents work, and how many choices there were. */
export const placeChoice = declare<[], PlaceChoice>(
  "callback",
  "select place,readable,commands,choice from public.place_choices order by choice desc limit 1",
  placeChoiceOf,
);

/** The choice that counts for one ticket: the one it began under, or else the last. None before the first choice. */
export const ticketPlace = declare<[string], PlaceChoice>(
  "callback",
  `select place,readable,commands,choice from public.place_choices where choice=coalesce(
     (select h.choice from public.place_holds h where h.item_id=$1),
     (select max(c.choice) from public.place_choices c))`,
  placeChoiceOf,
);

export const insertPlace = declare<[string, number, string, string, string], void>(
  "private",
  "insert into public.place_choices (project_id,choice,place,readable,commands) values ($1,$2,$3,$4,$5)",
  () => {},
);

export const insertChange = declare<
  [string, string, string, string, string, number, number, string | null, string | null, string, string],
  boolean
>(
  "private",
  `insert into public.project_changes
   (project_id,command_key,actor_id,changed_at,operation,old_revision,new_revision,
    old_snapshot_id,new_snapshot_id,challenge_id,subject_digest)
   values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,decode($11,'hex'))
   on conflict (project_id,challenge_id) do nothing returning true`,
  () => true,
);
