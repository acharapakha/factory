import type { InstanceProjects } from "./commands.ts";

type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;

const TEAMS = 10;

/** What came of a request, or why it was refused, as one or two sentences that say who has to act. */
function problemText(
  { name, repository, linearTeam, changeOf }: Row,
  { code, step, subject, ticket, matches = [] }: Problem,
): string {
  // A change names no team in its answer, because it can ask for several.
  const team = linearTeam === undefined ? "that was asked for" : JSON.stringify(linearTeam);
  const teams = matches.slice(0, TEAMS).map((match) => `${match.key} (${JSON.stringify(match.name)})`);
  if (matches.length > TEAMS) teams.push(`and ${matches.length - TEAMS} more`);
  // Without a name it is a project that this login may not see.
  const other = subject === undefined ? "another project" : `the project ${subject}`;
  switch (code) {
    case "repository_not_found":
      return `GitHub shows no repository ${repository} to the factory's login. Check the address. If it is right, the login has no access to it.`;
    case "repository_empty":
      return `The repository ${repository} has no commit yet. Add a first commit, then ask again.`;
    case "no_push_access":
      return `The factory's GitHub login may not push to ${repository}. The owner has to give it write access.`;
    case "github_login":
      return "GitHub could not be asked. The owner has to check the login of the gh program on the factory's computer.";
    case "linear_login":
      return "Linear could not be asked. The owner has to check that Claude's Linear plugin is signed in on the factory's computer.";
    case "team_not_found":
      return `No Linear team has the key or the full name ${team}.${teams.length ? ` Similar teams: ${teams.join(", ")}.` : ""}`;
    case "team_ambiguous":
      return `${linearTeam === undefined ? "One of the names" : team} does not name exactly one Linear team. Ask again with the key of the right one: ${teams.join(", ")}.`;
    case "team_in_use":
      return `The Linear team ${team} already belongs to ${other}. A team can have one project only.`;
    case "repository_in_use":
      return `The repository ${repository} already belongs to ${other}.`;
    case "name_in_use":
      return `The name ${name} is already taken. Ask again with another name.`;
    case "too_many_projects":
      return "The factory already serves as many projects as it can.";
    case "passthrough_on":
      return "A project of this factory runs without approvals. Such a project can only be served alone.";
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
    case "custom_profiles":
      return "The project's roles use several models or another program, so one new model or effort doesn't fit. The owner has to edit its file.";
    case "setup_failed":
      return `Setup failed at the step "${step}". The factory's log says why.${changeOf !== undefined ? " The earlier settings stay." : ""}`;
  }
}

function projectText(row: Row, closedBecause?: InstanceProjects["closedBecause"]): string {
  if (row.problem) return problemText(row, row.problem);
  const change = row.changeOf !== undefined;
  switch (row.state) {
    case "checking":
      if (change) return "The factory checks the change. The project takes no new ticket meanwhile.";
      return "The factory checks the repository and the team.";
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
  }
}

/** A row as it is given out: without private paths, and without the name of a project that `rows` doesn't open. */
export function shownProject(
  { found, problem, ...row }: Row,
  rows: readonly Row[],
  closedBecause?: InstanceProjects["closedBecause"],
) {
  const { skippedPaths: _, ...facts } = found ?? {};
  const { subject, ...reason } = problem ?? {};
  const named = rows.some(({ projectId, name }) => projectId !== undefined && name === subject);
  const shown = {
    ...row,
    ...(problem && { problem: { ...reason, ...(named && { subject }) } as Problem }),
  };
  return { ...shown, ...(found && { found: facts }), now: projectText(shown, closedBecause) };
}

export const CLOSED = {
  maintenance: "The factory is being updated or backed up, so it takes no new projects now. Ask again later.",
  restart_needed: "New projects can't be added right now. The owner has to update or restart the factory.",
  launcher_gone: "The factory's launcher does not run, so nobody would set the project up. The owner has to start it.",
} as const;
