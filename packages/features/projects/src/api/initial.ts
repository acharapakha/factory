import type { ProjectConfiguration } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { stringify } from "yaml";

/** What was found of a project's repository and of its organization in Linear. */
export interface FoundSources {
  repository: { hostname: string; account: string; repo: { owner: string; name: string }; baseBranch: string };
  organization: { id: string; slug: string };
}

/** A program that is signed in: what its connector recommends, and what somebody chose instead. */
export interface ProgramChoice {
  recommended: { readonly model: string; readonly effort: string };
  model?: string;
  effort?: string;
}

export interface InitialProject extends FoundSources {
  projectId: string;
  team: { id: string };
  /** A project's first program is always Claude. A second one reviews what it writes. */
  programs: { claude: ProgramChoice; codex?: ProgramChoice };
}

/** The configuration of a project with one repository on GitHub and its tickets in Linear. */
export function projectConfiguration({ repository, organization }: FoundSources): ProjectConfiguration {
  const { hostname, account, repo, baseBranch } = repository;
  const codeHostInstanceId = `github:gh:${hostname}:${account}`;
  const tracker = `linear:agent:${organization.id}:${organization.slug}`;
  const connector = (connectorInstanceId: string) => ({
    connectorInstanceId,
    slot: "main",
    requiredCapabilities: [],
    enrollmentGeneration: 1,
    configDigest: digest({ connectorInstanceId }),
  });
  return {
    configId: "main",
    repos: [{ repoId: "main", codeHostInstanceId, externalRepoId: `${repo.owner}:${repo.name}`, baseRef: baseBranch }],
    connectors: [
      { port: "code-host", connector: "connector-github", ...connector(codeHostInstanceId) },
      { port: "work-source", connector: "connector-linear", ...connector(tracker) },
    ],
    profileImports: [],
  };
}

const profile = ({ recommended, model = recommended.model, effort = recommended.effort }: ProgramChoice) => ({
  model,
  effort,
});

/** The text of a first project's file, once `check` accepts it like a file that somebody wrote. */
export function initialFile<E>(
  check: (text: string) => Result<unknown, E>,
  { projectId, team, programs: { claude, codex }, ...found }: InitialProject,
): Result<string, E> {
  const text = stringify({
    projectId,
    provider: "claude",
    profileId: "main",
    ...profile(claude),
    // Without a second program, a fresh session of the first one reviews. That review can't approve.
    ...(codex && { profiles: { reviewer: { provider: "codex", ...profile(codex), modelClass: "review" } } }),
    workType: "ticket_with_review",
    // No line `reviewApproval`: without a code a passed review approves by default.
    approvalCode: false,
    criticalPaths: [],
    allowedHosts: [],
    passthrough: false,
    helpers: false,
    allowedTeamIds: [team.id],
    configuration: projectConfiguration(found),
    settings: {
      "project.parallelism.max_sessions": 1,
      ...(codex && {
        "project.bindings.{role}": {
          lead: { chain: ["main"] },
          validator: { chain: ["reviewer"], distinct_provider_from: "lead" },
        },
      }),
    },
  });
  const checked = check(text);
  return checked.ok ? ok(text) : checked;
}
