---
kind: connector
name: artifacts-fs
purpose: Stores content-addressed project artifacts on the local file system.
owner: core
implements_port: artifact-store
imports: [ports/artifact-store]
external: []
---

# connector-artifacts-fs (connector)

Stores content-addressed project artifacts under `<root>/projects/<uuid>/artifacts/sha256/<hex>` with private staging and digest verification on both write and read.

## Boundary

- **Owns:** the local directory layout, permission and containment checks, private staging, atomic publish, and digest verification on write and read.
- **Does not own:** artifact retention or deletion, metadata tables, or sandbox mount orchestration.
- **May import:** `ports/artifact-store` and Node's built-in modules.

## Interface

- `fsArtifactStore({ root, forbiddenRoots?, fs? }): ArtifactStore`.
  - `root` must be an absolute, canonical path (no links) to an existing `0700` directory owned by the effective service user, outside any `forbiddenRoots` and below no directory that other users can write (unless it is sticky). A relative `root` throws.
  - `forbiddenRoots` lists absolute directory roots that may never contain or equal `root` (such as sandbox-writable folders). One that can't be resolved, other than an absent one, makes the store unavailable.
  - `fs` is a test seam (`ArtifactFileSystem`, default `nodeArtifactFileSystem`) for fault injection.
- `put(projectId, bytes, expectedDigest?)` writes to a private `0600` staging file, syncs it, reads it back against the digest, publishes it with `rename`, and syncs every folder from the file up to the root. It succeeds only after all of that; a failed sync is an `io` error, and the caller puts again.
- `get(projectId, digest)` opens without following links, checks the open file (regular, `0600`, own user, one link) and returns bytes only when they match the digest.
- `has(projectId, digest)` checks the folders and the file, not the digest.
- Refuses traversal, absolute segments, sibling-prefix paths, symlinks, hard links, tampered bytes, and non-POSIX platforms.

## Limit

The folder is private to the service user and is never mounted into a sandbox. A process that runs as that user can replace folders and files between two steps of a call: Node has no calls that work relative to an open folder, so the store does not claim to stop it. Even then `get` returns only bytes that match the digest.

A crash can leave a `.tmp.*` staging file behind. It is never returned, and nothing removes it.

## State

none (artifacts live on the file system)
