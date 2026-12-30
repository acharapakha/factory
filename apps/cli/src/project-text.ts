import { PROGRAM, projectText } from "@acharapakha/factory-contracts/words";
import type { InstanceProjects } from "./commands.ts";

type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;

/** A row as it is given out: without private paths, without the always empty `allowedHosts`, and without the name of a project that `rows` doesn't open. */
export function shownProject(
  { found, problem, ...row }: Row,
  rows: readonly Row[],
  closedBecause?: InstanceProjects["closedBecause"],
) {
  const { skippedPaths: _, allowedHosts: _empty, ...facts } = found ?? {};
  const { subject, ...reason } = problem ?? {};
  const named = rows.some(({ projectId, name }) => projectId !== undefined && name === subject);
  const shown = {
    ...row,
    ...(problem && { problem: { ...reason, ...(named && { subject }) } as Problem }),
  };
  const now = [projectText({ ...shown, ...(found && { found }) }, closedBecause)];
  const { environment, proposedDevcontainer: path } = row;
  if (environment === "null") {
    now.push("Environment unset.");
    if (path === ".devcontainer/devcontainer.json" || path === ".devcontainer.json")
      now.push(`Found ${path}. To use it, run ${PROGRAM} project change ${row.name} --devcontainer ${path}`);
  } else if (environment !== undefined) now.push(`Environment in the project file: ${environment}`);
  return {
    ...shown,
    ...(found && { found: facts }),
    now: now.join("\n"),
  };
}
