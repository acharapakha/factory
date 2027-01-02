---
kind: connector
name: client-auth-file
purpose: Verify per-device logins for one owner using a private local file.
owner: core
implements_port: client-auth
imports: [ports/client-auth, contracts]
external: []
---

# connector-client-auth-file (module)

One installation, one owner, one credential per device.

## Boundary

Owns issuance, rotation, revocation and verification behind client-auth. The server supplies a private atomic file store. It owns command parsing, output and the HTTP deadline. Features decide access.

## Interface

- `bindClientAuth(read, now?)` binds a request to a fresh read of login records and an epoch millisecond clock. It preserves the stored principal, including delegation.
- `deviceLogins(root, files, now?)` exposes that binding as `clientAuth` and local `create`, `list` and `revoke` operations.
  `stands(principal)` tells whether the login that once authenticated as this principal still counts, for a request that had to wait.
  `create(device, via?, channel?, chats?, takeover?, mcp?)` reveals the credential once after commit.
  A direct login uses `api` by default or an explicit `api`, `web`, `macos` or `ios`.
  A delegated program login takes only `via`.
  A chat, takeover or local MCP login uses its own scope and names the device as the intermediary for the installation owner.
  Choose one login kind when creating a device.
  Reusing the device rotates its session and credential and preserves its channel or delegation.
  Creating, renewing and revoking a takeover or local MCP login requires its original grant.
  `list()` includes `channel` for direct logins, `via` for delegated ones, and `chats`, `takeover` or the `mcp` grant when applicable.

## State

One checksummed snapshot named `logins` (0600, at most 1 MiB) in a dedicated service-owned directory (0700), replaced atomically. The checksum detects accidental damage. Only the trusted owner can access the directory, so readers check the link count once before reading. The snapshot holds the device name, principal, issue time, expiry, revoked mark and SHA-256 digest of a random 32-byte credential. The first creation generates the installation ID. Direct devices share the owner account, actor and scope. Each delegated device has its own scope and names the owner and intermediary separately.

A login moves between these states:

| State     | `create` again                    | `revoke`  | 30 days pass | A request                       |
| --------- | --------------------------------- | --------- | ------------ | ------------------------------- |
| none      | valid                             | refused   | —            | unauthenticated                 |
| valid     | valid, the old credential is gone | withdrawn | expired      | authenticated, nothing is noted |
| withdrawn | valid, with a new credential      | withdrawn | withdrawn    | unauthenticated                 |
| expired   | valid, with a new credential      | withdrawn | —            | unauthenticated                 |

A version that predates a stored login's origin reports the snapshot as unavailable, including for withdrawn logins.
On rollback, restore a compatible snapshot and reconcile subsequent revocations and rotations before starting the older service.

Each login expires 30 days after `issuedAt`. A nonpositive clock or a time before the matched login was issued makes authentication unavailable. Creation requires a positive time at least as late as every stored issue time. A clock set back inside a login's 30 days is accepted, even after a previous request saw it expire.

An exclusive directory named `.writer` prevents overlapping updates. After a crash, confirm that no login command is running, remove the empty `.writer` directory from the login root and retry the command. Readers check the whole snapshot on each request. Failed reads and corrupt snapshots report unavailable. An intact store with no matching active login reports unauthenticated.
