import { hash } from "node:crypto";
import { PROGRAM, projectText } from "@acharapakha/factory-contracts/words";
import type { InstanceProjects } from "./commands.ts";

type Row = InstanceProjects["projects"][number];
type Problem = NonNullable<Row["problem"]>;
type NetworkReach = NonNullable<Row["network"]>["current"];

function describeNetworkReach({ internet, allowedHosts }: NetworkReach): string {
  if (internet === "open") return "open (any public internet address)";
  if (internet === "listed") {
    if (allowedHosts === undefined) return "listed (named hosts)";
    return allowedHosts.length ? `listed (${allowedHosts.join(", ")})` : "listed (no hosts)";
  }
  return JSON.stringify(internet);
}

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
  if (row.network) {
    now.push(`Internet: ${describeNetworkReach(row.network.current)}.`);
    if (row.network.next) now.push(`Internet in the project file: ${describeNetworkReach(row.network.next)}.`);
  }
  if (row.settings) {
    const { allowedTeamIds, teams, workType } = row.settings;
    const names = (ids: string[], choices: NonNullable<typeof teams>["current"] | undefined) => {
      const byId = new Map(choices?.map(({ id, name }) => [id, name]));
      return ids.map((id) => byId.get(id) ?? id);
    };
    const source = (value: string) =>
      value === "file" ? "project file" : value === "change" ? "project change" : JSON.stringify(value);
    now.push(
      `Teams: ${JSON.stringify(names(allowedTeamIds.current.value, teams?.current))} (${source(allowedTeamIds.current.source)}).`,
      `Work type: ${JSON.stringify(workType.current.value)} (${source(workType.current.source)}).`,
    );
    if (allowedTeamIds.next)
      now.push(`Teams after setup: ${JSON.stringify(names(allowedTeamIds.next, teams?.next))} (project file).`);
    if (workType.next) now.push(`Work type after setup: ${JSON.stringify(workType.next)} (project file).`);
  }
  const { environment, environmentBuild, proposedDevcontainer: path } = row;
  if (environmentBuild) {
    const { state, since, untrustedOutput } = environmentBuild;
    now.push(`Environment build: ${state === "not_built" ? "not built yet" : state} since ${since}.`);
    if (state === "failed") {
      now.push(
        "New tickets cannot start on this revision. Check the build output and repair the environment or target branch, or restart the project to retry.",
      );
      if (untrustedOutput)
        now.push("Build output (untrusted)", ...untrustedOutput.split("\n").map((line) => `  ${JSON.stringify(line)}`));
    }
  }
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
