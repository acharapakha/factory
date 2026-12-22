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

- `fileSecretStore({ root, owner? }): SecretStore`, nothing else. It passes the port's conformance suite.
  - `root` is an absolute, canonical path (no link anywhere on it) to an existing folder; a relative path throws.
  - `owner` is the uid that must own everything; the default is the process's effective uid (the service user).
- Every call checks what it touches and refuses, as `insecure`, rather than repair:
  - the root and every folder below it must be mode 0700 and every secret file 0600, owned by `owner`;
  - a link anywhere on the path, or a file where a folder belongs (or the reverse), is refused;
  - every folder above the root must be owned by `owner` or the superuser and not writable by others, unless sticky (as `/tmp` is): otherwise another user could swap the root for a link between two checks.
- `put` creates missing folders 0700, writes a temporary file 0600 (opened exclusively, never through a link) beside the target, syncs it, and renames it over the target, so concurrent calls end with one complete file. Temporary names start with a dot and are never listed; a crash can leave one behind (0600, never read), for the operator to remove. A folder is created one call at a time per store and made exactly 0700 before any call of the store uses it.
- Only mode bits and owners are checked: access control lists are out of scope; the operator provisions the root without them.
- `get` opens without following links and checks the opened file, so the checks hold for what is read.
- Errors are the port's error union and carry names, relative paths and system error codes, never a value. The connector writes no logs.
- Platforms without POSIX modes and owners fail every call as `unsupported`.

## State

none (the secrets live in the files)
