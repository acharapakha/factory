---
kind: connector
name: github
purpose: Authenticates a GitHub App installation, checks repository access and verifies webhook deliveries.
owner: core
implements_port: code-host
imports: [contracts, ports/code-host]
external:
  - { name: yaml, verdict: direct, reason: "YAML 1.2 parser for GitHub Actions workflow trigger analysis" }
  - {
      name: marked,
      dev: true,
      verdict: direct,
      reason: "GFM parser for verifying untrusted-and-sensitive plain-text render output in tests",
    }
---

# connector-github (module)

Provides GitHub App authentication, branch pushes, pull requests, merges, remote checks and inbound webhook verification for the code-host port.

## Boundary

- **Owns** GitHub REST requests, installation token scope and lifetime, Git transport and verification and normalization of GitHub deliveries.
- The application selects the binding and supplies credentials. The connector never reads personal credentials, logs secrets or decides what a delivery should trigger.
- May import contracts, its own port and Node built-ins. Pushes and probes use the host's Git executable in a fresh bare repository.

## Interface

- `githubCodeHost(options)` exposes `capabilities()`, `health(repo?)`, `pushBranch(input)`, `probeRef(input)`, `verifyWebhook(input)`, `checkAccess(repo, permissionSet)` and `dispose()`. The application provides the App and installation IDs and callbacks for the private key and optional webhook secret.
- Health checks the live installation and its permissions. With a repository it also checks read access. The connector's `checkAccess(repo, permissionSet)` checks the token's repository scope and returns only its grants or a typed error.
- `pushBranch` atomically updates a SHA-1 or SHA-256 branch with a lease. It rejects linked or alternate object stores before requesting write access. For both `pushBranch` and `headIncludesBase`, the host owns the mirror, fills it by fetch and keeps it stable during a call.
- `probeRef` compares the remote branch with an expected commit using read access. Callers can reconcile an uncertain push without retrying it.
- `openPr` and `updatePr` write only a rendered text whose digest matches the approval. `openPr` adds a hidden marker with a hash of the operation ID, so a lost reply can be found again.
- `mergePr` reads the PR, base, ancestry and checks twice before sending the merge with the expected head. A required check must succeed. Other checks can be skipped, but none can fail or be pending. An unclear reply is `ambiguous`, never a success.
- `probePr` and `probeMerge` compare the PR or merged commit with the approval. They never report absence as final.
- `getPr`, `getChecks`, `listPrReviews` and `listPrComments` return numeric account IDs. Who made a later edit stays unknown.
- `verifyPocBranchProtection` reports `enforced` only for a required check without bypass and the exact guard workflow on the default branch.
- Tests can supply `gitExec` of type `GitExec`. The executor receives the scoped environment, arguments, working directory, timeout and abort signal. It must stop on cancellation and resolve only after Git exits.
- REST uses HTTPS except for local tests. Tests can inject the HTTP transport and clock. Errors omit upstream text and credentials.
- `liveFacts(target)` reads fresh repository state. A known fact requires evidence for the requested repository and commit. Absence requires access proof with the same installation token.
- `headIncludesBase` uses GitHub compare for pushed commits and checks the trusted mirror with the isolated Git runner when the commit is unpushed.
- Webhooks require a valid signature over the original bytes. Unknown events are ignored only after verification.

## State

One in-memory installation token per repository and permission set, private to the instance. Concurrent callers share a mint. Expiry or a rejected token invalidates that entry. Disposal cancels active Git commands, waits for exit and temporary directory cleanup, drops the cache and attempts revocation. Cleanup errors leave the Git outcome unchanged.

The host handles signals and calls `await host.dispose()` during shutdown. The connector installs no SIGTERM, SIGINT or SIGHUP handlers. While Git runs, the default runner registers a Node `exit` hook that synchronously kills all live Git process groups.

SIGKILL bypasses the exit hook. If the host is killed this way, Git can keep running until its own deadline or the network connection ends. The host's timeout no longer applies. Any token the host did not revoke expires on its own.
