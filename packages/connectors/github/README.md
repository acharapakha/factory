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

- `health()` checks the login. `health(repo)` also checks repository access. `checkAccess` reports only observed repository roles, with `pull` mapped to `read` and `push` to `write`. A repository role cannot prove every endpoint scope. Facts without sufficient evidence stay unknown.
- The connector requires `pull` for reads and both `pull` and `push` for `push`, `pr_write` and `merge`. It checks the repository again before a REST write. Token permissions and branch rules can still prevent a write.
- For `auth_failed`, install GitHub CLI if missing and sign in to the configured host and account. For `permission_denied`, check the allowlist and grant the account and token the required access. For `invalid_spec`, correct the named configuration field.
- A definitive HTTP 401 triggers one fresh token lookup and repeats the access checks. Reconcile an ambiguous push or PR write with the corresponding probe before taking further action.

The connector runs `gh auth token --hostname <hostname> --user <account>` without a shell. Only a fixed executable search path, the home directory and the prompt-disable flag reach the process. The default runner limits output to 4 KiB per stream and runtime to five seconds or the shorter configured timeout. The connector keeps the token in memory for up to 60 seconds. It sends credentials through REST authorization headers and Git's isolated environment. Git ignores user configuration and credential helpers.

## App installations and webhooks

Existing App callers keep passing `appId`, `installationId` and `auth.getPrivateKey`. App grants remain scoped to one repository and permission set. Either binding can provide `auth.getWebhookSecret` for signed deliveries. Disposal attempts to revoke installation tokens and leaves the CLI login intact.

## Identity compatibility

The code-host port's charter, `CodeHostAuthKind` comment and conformance test describe non-human authentication. The CLI binding uses the existing `service_account` label for compatibility. Health omits App fields and revision provenance uses `github:gh:<hostname>:<account>`. The App keeps `github:installation:<id>`. Revision authorship remains unknown for both.

The conformance fixture calls its bypass flag `appCanBypass`. The real guard checks the current actor's bypass rights for either binding. App installations in audience and integration facts describe other readers of the repository. App setup examples in handover and contract fixtures still apply to the App binding.

## Tests

Run `pnpm run test` in this package. The suite supplies a fake `gh.exec`, HTTP transport and Git fixtures. Both bindings run the code-host conformance suite. An injected `GhExec` is trusted with credential material and must respect cancellation, timeout and output limits.
