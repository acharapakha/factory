import { hash } from "node:crypto";
import { PROGRAM, projectText } from "@acharapakha/factory-contracts/words";
import type { InstanceProjects } from "./commands.ts";

type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;

export function setupProposal(text: string | undefined) {
  if (!text) return;
  try {
    const value: unknown = JSON.parse(text);
    if (
      value &&
      typeof value === "object" &&
      "proposedInstructions" in value &&
      typeof value.proposedInstructions === "string"
    ) {
      const { proposedInstructions, ...environment } = value;
      const digest = hash("sha256", proposedInstructions).slice(0, 16);
      return { proposedInstructions, digest, environment: JSON.stringify(environment) };
    }
  } catch {
    // Older servers can supply plain text. It cannot authorize setup.
    return;
  }
}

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
  const now = [
    row.state === "down" && row.downReason
      ? `The project's programs don't run. ${row.downReason}`
      : projectText({ ...shown, ...(found && { found }) }, closedBecause),
  ];
  const { environment, proposedDevcontainer: path } = row;
  if (environment === "null") {
    now.push("Environment unset.");
    if (path === ".devcontainer/devcontainer.json" || path === ".devcontainer.json")
      now.push(`Found ${path}. To use it, run ${PROGRAM} project change ${row.name} --devcontainer ${path}`);
  } else if (environment !== undefined) {
    const setup = setupProposal(environment);
    now.push(`Environment in the project file: ${setup?.environment ?? environment}`);
    if (setup)
      now.push(
        "Proposed setup (untrusted)",
        ...setup.proposedInstructions.split("\n").map((line) => `  ${JSON.stringify(line)}`),
        `To approve, run ${PROGRAM} project change ${row.name} --approve-setup ${setup.digest}`,
      );
  }
  return {
    ...shown,
    ...(found && { found: facts }),
    now: now.join("\n"),
  };
}
