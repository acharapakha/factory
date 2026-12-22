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

Provides GitHub App authentication and inbound webhook verification for the code-host port.

## Boundary

- **Owns** GitHub REST requests, installation token scope and lifetime, and verification and normalization of GitHub deliveries.
- The application selects the binding and supplies credentials. The connector never reads personal credentials, logs secrets or decides what a delivery should trigger.
- May import contracts, its own port and Node built-ins. Branch pushes will use the host's git executable.

## Interface

- `githubCodeHost(options)` exposes `capabilities()`, `health(repo?)` and `verifyWebhook(input)`. The application provides the App and installation IDs and callbacks for the private key and optional webhook secret.
- Health checks the live installation and its permissions. With a repository it also checks read access. The connector's `checkAccess(repo, permissionSet)` checks the token's repository scope and returns only its grants or a typed error.
- REST uses HTTPS except for local tests. Tests can inject the HTTP transport and clock. Errors omit upstream text and credentials.
- `liveFacts(target)` reads fresh repository state. A known fact requires evidence for the requested repository and commit. Absence requires access proof with the same installation token.
- `headIncludesBase` uses GitHub compare. Ancestry of unpushed commits stays unknown until the isolated Git runner in a separate PR can check the trusted mirror.
- Webhooks require a valid signature over the original bytes. Unknown events are ignored only after verification.

## State

One in-memory installation token per repository and permission set, private to the instance. Concurrent callers share a mint. Expiry or a rejected token invalidates that entry. Disposal drops the cache and attempts revocation.
