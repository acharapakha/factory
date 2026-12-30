# GitHub code host

Use `githubCodeHost` with a GitHub App installation or an existing GitHub CLI login. Both use the same REST, pagination, Git and pull request code. The connector never starts an interactive login.

## Use the owner's GitHub CLI login

Install GitHub CLI on the trusted host and sign in to the intended account with `gh auth login`. Use the default CLI configuration under the host user's home directory. Supply the login name and an explicit, nonempty list of repositories.

```ts
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const repo = { owner: "octo", name: "widget" };
const host = githubCodeHost({
  gh: {
    hostname: "github.com",
    account: "example-owner",
    allowedRepos: [repo],
  },
});

try {
  const access = await host.checkAccess(repo, "push");
  if (!access.ok) throw new Error(access.error.kind);
  // Supply an approved branch and a stable mirror to host.pushBranch.
} finally {
  await host.dispose();
}
```

The connector takes a case-insensitive snapshot of owner and repository names. Changing the list requires a new instance. The hostname selects the CLI login, HTTPS Git remote, PR URLs and REST endpoint. Use a lowercase DNS hostname without a scheme, port or path. GitHub.com uses `https://api.github.com`. Enterprise hosts use `https://<hostname>/api/v3`.

**The owner is the actor.** Commits, PRs and merges made under this login appear under the owner's account. Pushing existing commits preserves their author and committer metadata. Keep the mirror's commit identity consistent with the intended author. Plan for independent review when branch rules require another reviewer. Never use a matching owner ID as proof of manual approval.

## Access and failure handling

- `checkAccess` reports only observed repository roles, with `pull` mapped to `read` and `push` to `write`. A repository role cannot prove every endpoint scope. Facts without sufficient evidence stay unknown.
- The connector requires `pull` for reads and both `pull` and `push` for `push`, `pr_write`, `merge` and `rerun`. Only `rerun` requests Actions write permission (`actions: write`) to run failed jobs once more on the approved commit. It checks the repository again before a REST write. Token permissions and branch rules can still prevent a write.
- For `auth_failed`, install GitHub CLI if missing and sign in to the configured host and account. For `permission_denied`, check the allowlist and grant the account and token the required access. For `invalid_spec`, correct the named configuration field.
- A definitive HTTP 401 triggers one fresh token lookup and repeats the access checks. Reconcile an ambiguous push or PR write with the corresponding probe before taking further action.

The connector runs `gh auth token --hostname <hostname> --user <account>` without a shell. Only a fixed executable search path, the home directory and the prompt-disable flag reach the process. The default runner limits output to 4 KiB per stream and runtime to five seconds or the shorter configured timeout. The connector keeps the token in memory for up to 60 seconds. It sends REST authorization headers directly. For each authenticated Git command it writes the header to a private temporary config file, passes only the path in `GIT_CONFIG_GLOBAL` and removes the file when Git exits. Git ignores user configuration and credential helpers.

## App installations

Existing App callers keep passing `appId`, `installationId` and `auth.getPrivateKey`. App grants remain scoped to one repository and permission set. Disposal attempts to revoke installation tokens and leaves the CLI login intact.

## Identity compatibility

Revision provenance uses `github:gh:<hostname>:<account>` for a CLI login and `github:installation:<id>` for an App. With either binding, `listReviewThreads` can verify revision authorship for an unedited review comment or one whose complete edit history shows only the original author as editor.

## Tests

Run `pnpm run test` in this package. The suite supplies a fake `gh.exec`, HTTP transport and Git fixtures. Both bindings run the code-host conformance suite. An injected `GhExec` is trusted with credential material and must respect cancellation, timeout and output limits.
