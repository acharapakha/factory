import type { InstanceProjects } from "../../generated/index.ts";

type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;
type Closed = InstanceProjects["closedBecause"];

const TEAMS = 10;
const UNKNOWN_REFUSAL =
  "The factory refused this for a reason that this app doesn't know. Update the app, or look in the factory's log.";

const UNKNOWN_PROBLEM =
  "The factory reports a problem that this app doesn't know. Update the app, or look in the factory's log.";

/** What came of a request, or why it was refused, as one or two sentences that say who has to act. */
function problemText(
  { name, repository, linearTeam, changeOf, state }: Row,
  { code, step, subject, ticket, matches = [], missingHosts = [], missingRoles = [] }: Problem,
): string {
  // A change names no team in its answer, because it can ask for several.
  const team = linearTeam === undefined ? "that was asked for" : JSON.stringify(linearTeam);
  // A change is about the repository that the project has.
  const place = repository ?? "of this project";
  const teams = matches.slice(0, TEAMS).map((match) => `${match.key} (${JSON.stringify(match.name)})`);
  if (matches.length > TEAMS) teams.push(`and ${matches.length - TEAMS} more`);
  // Without a name it is a project that this login may not see.
  const other = subject === undefined ? "another project" : `the project ${subject}`;
  switch (code) {
    case "repository_not_found":
      return `GitHub shows no repository ${place} to the factory's login. Check the address. If it is right, the login has no access to it.`;
    case "repository_empty":
      return `The repository ${place} has no commit yet. Add a first commit, then ask again.`;
    case "package_hosts_missing":
      return missingHosts.length
        ? `Package setup needs ${missingHosts.join(", ")}. The owner can add the project with ${missingHosts.map((host) => `--allowed-host ${host}`).join(" ")}.`
        : "The factory could not confirm the package hosts. The owner should check the project list and the repository's package files before asking again.";
    case "no_push_access":
      return `The factory's GitHub login may not push to ${repository ?? "the repository of this project"}. The owner has to give it write access.`;
    case "github_login":
      return "GitHub could not be asked. The owner has to check the login of the gh program on the factory's computer.";
    case "linear_login":
      return "Linear could not be asked. The owner has to check that Claude's Linear plugin is signed in on the factory's computer.";
    case "team_not_found":
      return `No Linear team has the key or the full name ${team}.${teams.length ? ` Similar teams: ${teams.join(", ")}.` : ""}`;
    case "team_ambiguous":
      if (step === "ticket_tracker") {
        const qualified = matches.slice(0, TEAMS).map(({ name }) => JSON.stringify(name));
        if (matches.length > TEAMS) qualified.push(`and ${matches.length - TEAMS} more`);
        return `${linearTeam === undefined ? "One of the names" : team} does not name exactly one team. Ask again with a tracker title and a team key or full name: ${qualified.join(", ")}.`;
      }
      return `${linearTeam === undefined ? "One of the names" : team} does not name exactly one Linear team. Ask again with the key of the right one: ${teams.join(", ")}.`;
    case "tracker_unreadable":
      return `The factory cannot read the ticket source ${team}.`;
    case "provider_unavailable":
      return "At least one requested provider has no usable models on this factory.";
    case "team_in_use":
      if (linearTeam?.includes(": ")) return `The ticket source ${team} already belongs to ${other}.`;
      return `The Linear team ${team} already belongs to ${other}. A team can have one project only.`;
    case "repository_in_use":
      return `The repository ${place} already belongs to ${other}.`;
    case "name_in_use":
      return `The name ${name} is already taken. Ask again with another name.`;
    case "too_many_projects":
      return "The factory already serves as many projects as it can.";
    case "passthrough_on":
      return "At most one project of this factory may have passthrough: true in its file, and this would be a second one.";
    case "project_files_invalid":
      return changeOf !== undefined
        ? "The project's file was edited meanwhile, or a project file on the factory's computer is not valid. Nothing was changed. Start the factory again: it takes the edited file, or says what is wrong."
        : "A project file on the factory's computer is not valid. The next start of the factory says which one.";
    case "factory_outdated":
      return "The factory's code or settings changed since it started. The owner has to start it again first.";
    case "database_unavailable":
      return "The factory's database does not answer. The factory tries again by itself.";
    case "ticket_open":
      return `${ticket ? `The ticket ${ticket} is` : "A ticket is"} still open. Ask again when it has ended.`;
    case "project_stopped":
      return "The project is stopped. Start it, then ask again.";
    case "model_selection_replaced":
      return "A later model selection replaced this request.";
    case "model_choice_unavailable":
      return missingRoles.length
        ? `The selection needs a usable model for ${missingRoles.join(", ")}. Choose one from the project's model list and try again.`
        : "Choose available models and efforts from the project's model list and try again.";
    case "custom_profiles":
      return "The project's roles use several models or another program, so one new model or effort doesn't fit. The owner has to edit its file.";
    case "setup_failed":
      return `Setup failed at the step ${JSON.stringify(step)}. The factory's log says why.${changeOf !== undefined ? " The earlier settings stay." : ""}`;
    default:
      return state === "refused" ? UNKNOWN_REFUSAL : UNKNOWN_PROBLEM;
  }
}

/** The network addresses of an addition. With a problem it may never be served, so that is all there is to say. */
function hostsText({ state, problem, found }: Row): string {
  const hosts = found?.approvedHosts;
  if (!hosts || problem) return "";
  const names = hosts.join(", ");
  switch (state) {
    case "setting_up":
      return names
        ? ` Network addresses that will be allowed once it is set up: ${names}.`
        : " No network address will be allowed once it is set up.";
    case "starting":
    case "ready":
    case "down":
    case "paused":
    case "archived":
      // The owner can edit the project's file later, so this says only what the addition allowed.
      return names
        ? ` Network addresses allowed when it was added: ${names}.`
        : " No network address was allowed when it was added.";
    default:
      return "";
  }
}

/** What a project or a request is doing, or why it was refused. An addition also names its network addresses. */
export function projectText(row: Row, closedBecause?: Closed): string {
  return `${row.problem ? problemText(row, row.problem) : stateText(row, closedBecause)}${hostsText(row)}`;
}

function stateText(row: Row, closedBecause?: Closed): string {
  const change = row.changeOf !== undefined;
  switch (row.state) {
    case "checking":
      if (row.modelPoolWaiting) return "The model change is saved and will apply after the open tickets finish.";
      if (change) return "The factory checks the change. The project takes no new ticket meanwhile.";
      return "The factory checks the repository and ticket source.";
    case "setting_up":
      if (change && closedBecause !== "restart_needed")
        return "The factory sets the project up with the new settings. If that fails, it goes back to the earlier ones.";
      return closedBecause === "restart_needed"
        ? "Setup is not finished. If nothing changes in some minutes, it goes on with the next start of the factory."
        : "The factory sets the project up. The first copy of the repository can take minutes.";
    case "starting":
      return "The project is set up, and its programs start.";
    case "ready":
      return "The project is ready. Its tickets can be started.";
    case "down":
      return "The project's programs don't run. The factory's log says why, and its next start tries again.";
    case "paused":
      return "The owner has stopped the project. It starts no tickets.";
    case "archived":
      return "The project is archived. It can only be read.";
    case "refused":
      return "The request was refused.";
    default:
      return "This factory reports a state that this app doesn't know. Update the app.";
  }
}

const LOOKS = new Map([
  ["checking", "Checking"],
  ["setting_up", "Setting up"],
  ["starting", "Starting"],
  ["ready", "Ready"],
  ["down", "Not running"],
  ["paused", "Stopped"],
  ["archived", "Archived"],
  ["refused", "Refused"],
]);
/** The state in a word or two, for a mark beside the name. */
export function projectLook(state: string): string {
  return LOOKS.get(state) ?? "Unknown";
}

/** Why the factory takes no request for a project now. */
export function projectClosed(because: NonNullable<Closed>): string {
  switch (because) {
    case "maintenance":
      return "The factory is being updated or backed up, so it takes no new projects now. Ask again later.";
    case "restart_needed":
      return "New projects can't be added right now. The owner has to update or restart the factory.";
    case "launcher_gone":
      return "The factory's launcher does not run, so nobody would set the project up. The owner has to start it.";
    default:
      return "The factory takes no new projects now. Ask again later.";
  }
}

export const projectStopQuestion = (name: string) =>
  `Stop ${name}? It starts no tickets until you start it again. You can still read it.`;
export const projectStartQuestion = (name: string) =>
  `Start ${name}? Its programs start, and its tickets can be started again.`;

/** Why a request was refused at once. `ticket` is the open one that holds up a stop. */
export function projectRefusal(action: "add" | "stop" | "start", code: string, ticket?: string): string {
  switch (code) {
    case "unroutable":
      if (action !== "stop") return UNKNOWN_REFUSAL;
      return `${ticket ?? "A ticket of this project"} is still open. Finish or cancel it, then stop the project.`;
    case "stale_revision":
    case "invalid_request":
      if (action === "add") return "The factory can't use this request. Check the repository, the team and the name.";
      return "The project has changed since you saw it. Nothing was done. Look at the list, then decide again.";
    case "POLICY_STORE_UNAVAILABLE":
      return "The factory can't do this now. Try again in some minutes.";
    case "IDEMPOTENCY_CONFLICT":
      return "This request was already sent with other details. Send it as a new one.";
    case "access_denied":
      return "Only the owner's login can do this. Nothing was done.";
    case "quarantined":
      return "The text contains something that looks like a secret. Nothing was sent on. Change the text, then try again.";
    case "scan_timeout":
      return "The check for secrets took too long. Nothing was done. Try again.";
    default:
      return UNKNOWN_REFUSAL;
  }
}

export const PROJECTS_FOR_OWNER = "Only the owner's login can see all projects.";
export const OLDER_FACTORY = "This factory is older and can't list or add projects. Update the factory.";
