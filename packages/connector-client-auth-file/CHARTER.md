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
- `deviceLogins(root, files, now?)` exposes that binding as `clientAuth` and local `create`, `list` and `revoke` operations. Creation reveals the credential once after commit. Reusing the device rotates its session and credential.

## State

One checksummed snapshot named `logins` (0600, at most 1 MiB) in a dedicated service-owned directory (0700), replaced atomically. The checksum detects accidental damage. The file owner is trusted. The snapshot holds the device name, principal, expiry, revoked mark and SHA-256 digest of a random 32-byte credential. The first creation generates the installation ID. Direct devices share the owner account, actor and scope. Each delegated device has its own scope and names the owner and intermediary separately.

An exclusive directory named `.writer` prevents overlapping updates. A crashed writer can leave it behind. Remove it only after confirming that no operator command is running. Readers check the whole snapshot on each request. Failed reads and corrupt snapshots report unavailable. An intact store with no matching active login reports unauthenticated.
