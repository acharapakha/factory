import type { BindingFacts, SetupGuide } from "@acharapakha/factory-contracts";
import { type GhLogin, ghBase } from "./gh.ts";
import { type HttpTransport, isTimeout } from "./http.ts";
import type { githubCodeHost } from "./index.ts";

/** This guide runs only on the machine with the configured CLI login. */
export function readGuide(
  open: typeof githubCodeHost,
  {
    hostname,
    account,
    repo: { owner, name },
  }: {
    hostname: string;
    account: string;
    repo: { owner: string; name: string };
  },
  test?: { exec: GhLogin["exec"]; transport: HttpTransport },
) {
  const repo = { owner, name };
  const gh = { hostname, account, allowedRepos: [repo], ...(test?.exec && { exec: test.exec }) };
  if (hostname !== "github.com" || !ghBase(gh).ok) return undefined;
  const fullName = `${owner}/${name}`;
  const binding: BindingFacts = {
    bindingRef: "github_read",
    connector: "github",
    status: "failing",
    previousValue: "unknown",
    owner,
    repository: name,
  };
  const guide: SetupGuide = {
    recheckAfter: ["2s", "5s", "30s"],
    describe() {
      return {
        goal: `Restore read access to ${fullName} for ${account}.`,
        whyHuman: "Only you can complete the browser login. Never paste a token or browser code into the factory.",
        removal: "Keep the configured account signed in with read access to the repository.",
        environment: { kind: "both", workingDirectory: "Open Terminal on this Mac in any directory." },
        actions: [
          { variant: "command", text: "gh auth login --hostname github.com --web" },
          { variant: "command", text: "gh api --hostname github.com user --jq .login" },
          {
            variant: "command",
            text: `gh api --hostname github.com repos/${fullName} --jq '.full_name, .permissions.pull'`,
          },
        ],
        success: [`Expect ${account}, ${fullName} and true. If the repository was renamed, check the configured name.`],
        failureModes: [
          { symptom: "Different account", meaning: "Another login is active.", next: `Select ${account}.` },
          {
            symptom: "404",
            meaning: "The repository is missing or inaccessible.",
            next: "Check its name and your invitations.",
          },
        ],
        reportBack: "No reply is needed. I will check access again automatically.",
      };
    },
    async observe() {
      const host = open({ gh, diagnoseAccess: true, ...(test && { transport: test.transport }) });
      try {
        const result = await host.checkAccess(repo, "read");
        if (result.ok) return { variant: "met", checks: [{ name: "repository_read", passed: true }] };
        const { error } = result;
        if (error.kind === "auth_failed") return { variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] };
        if (error.kind === "permission_denied")
          return { variant: "unmet", diagnosis: [{ code: "missing_permission", target: "contents:read" }] };
        if (error.kind === "unavailable" && error.statusCode === 404)
          return { variant: "unmet", diagnosis: [{ code: "repository_not_accessible" }] };
        return { variant: "unavailable", cause: isTimeout(error) ? "timeout" : "upstream_error" };
      } finally {
        await host.dispose();
      }
    },
  };
  return { binding, account, guide };
}
