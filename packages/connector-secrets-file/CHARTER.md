---
kind: connector
name: secrets-file
purpose: Reads and writes secrets as permission-checked local files.
owner: core
implements_port: secret-store
imports: [ports/secret-store]
external: []
---

# connector-secrets-file (module)

Reads and writes secrets as permission-checked local files. It implements the `secret-store` port so the factory can keep provider credentials, its CA key and step-up seeds on the host without a secrets product.

## Boundary

- **Owns:** the file layout (the secret `a/b` is the file `<root>/a/b`), the permission checks, the atomic write.
- **Does not own:** when or why it is called (features), its own selection (the project's binding), creating or repairing the root (the operator provisions it), what the secrets are.
- **May import:** its own port; Node's built-in modules.

## Interface

- `fileSecretStore({ root, fs? }): SecretStore`, nothing else for callers. It passes the port's conformance suite.
  - `root` is an absolute, canonical path (no link anywhere on it) to an existing folder; a relative path throws.
  - The owner of everything is the service user: the process's effective uid. There is no option to name another.
  - `fs` is a test seam (`SecretFileSystem`, default `nodeFileSystem`) for injecting file-system faults; production code leaves it out.
- `capabilities()` is `{ port: "secret-store", connector: "connector-secrets-file", atomicPut: true }`. `health()` runs the root checks below and reports `unavailable` with the reason they give.
- Every call checks what it touches and refuses, as `insecure`, rather than repair:
  - the root and every folder below it must be exactly mode 0700 and every secret file exactly 0600 (special bits included), owned by the service user;
  - a link anywhere on the path, or a file where a folder belongs (or the reverse), is refused;
  - every folder above the root must be owned by the service user or the superuser and not writable by others, unless sticky (as `/tmp` is).
- `get` opens without following links, checks the opened file, then checks that it is still the file at the path and that every folder on the path is still the folder it checked (device, inode, mode, owner). A file replaced by a racing `put` is tried again, up to three times; any other change is refused.
- `put` creates missing folders with mode 0700 (set again after creation), one call at a time per store. It writes a temporary file created 0600 (exclusively, never through a link) beside the target, rechecks it and the folders as `get` does, syncs it, renames it over the target, then syncs every folder on the path up to the root, so concurrent calls end with one complete file and a folder whose earlier sync failed is synced again before the next put is acknowledged. A failure removes the temporary file only if this call created it.
- Temporary names start with a dot and are never listed; a crash can leave one behind (0600, never read), for the operator to remove.
- Errors are the port's error union and carry names, relative paths and system error codes, never a value. The connector writes no logs.
- Platforms without POSIX modes and owners fail every call as `unsupported`.

## Threat model

Node has no descriptor-relative calls (`openat`), so each call resolves paths again. Only the service user or the superuser can change anything inside the 0700 root, and either can already read every secret, so a swap inside the root gains them nothing. The checks above the root keep anyone else from swapping the root itself. The identity rechecks after opening are defence in depth on top: they refuse a swap that happens mid-call. Access control lists are out of scope: only mode bits and owners are checked, and the operator provisions the root without ACLs.

## State

none (the secrets live in the files)
