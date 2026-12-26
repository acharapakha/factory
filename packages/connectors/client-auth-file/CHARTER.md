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
- `deviceLogins(root, files, now?)` exposes that binding as `clientAuth` and local `create`, `list` and `revoke` operations. `create(device, via?, channel?)` reveals the credential once after commit. A direct login uses `api` by default or an explicit `api`, `web`, `macos` or `ios`. A delegated login takes only `via`. Reusing the device rotates its session and credential and preserves its channel or delegation. `list()` includes `channel` for direct logins and `via` for delegated ones.

## State

One checksummed snapshot named `logins` (0600, at most 1 MiB) in a dedicated service-owned directory (0700), replaced atomically. The checksum detects accidental damage. Only the trusted owner can access the directory, so readers check the link count once before reading. The snapshot holds the device name, principal, issue time, expiry, revoked mark and SHA-256 digest of a random 32-byte credential. The first creation generates the installation ID. Direct devices share the owner account, actor and scope. Each delegated device has its own scope and names the owner and intermediary separately.

Each login expires 30 days after `issuedAt`. A nonpositive clock or a time before the matched login was issued makes authentication unavailable. Creation requires a positive time at least as late as every stored issue time. A clock set back inside a login's 30 days is accepted, even after a previous request saw it expire.

An exclusive directory named `.writer` prevents overlapping updates. After a crash, confirm that no login command is running, remove the empty `.writer` directory from the login root and retry the command. Readers check the whole snapshot on each request. Failed reads and corrupt snapshots report unavailable. An intact store with no matching active login reports unauthenticated.
