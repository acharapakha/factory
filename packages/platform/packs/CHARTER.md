---
kind: platform
name: packs
purpose: Read the packs and the tool catalogue that ship with the factory, with one digest per pack.
imports: [contracts]
external:
  - { name: yaml, verdict: direct, reason: Parse the shipped pack files }
---

# platform-packs (platform)

One way to read the shipped packs. Project setup writes each pack's digest into the runtime release, and the worker compares it with the packs it loaded. Two readers would give two digests.

## Boundary

- **Owns:** which packs ship, reading and validating their files, the digest of a pack.
- **Does not own:** the content of the packs (`packs`), their schemas (`contracts`), what a project denies or runs from them.
- **May import:** `contracts` and `yaml`. It only reads files.

## Interface

- `loadPacks(root?)` returns `common`, `presets`, `roles`, `workTypes`, the tool `catalogue` and `shippedPacks`: `packId`, `version` and `digest` of each pack. The digest covers the path and the bytes of `pack.yaml` and of every file it lists. `root` is the folder URL of the repository and is only for tests.
- `DamagedPacks` is thrown when a file is missing or invalid. It names no file.

## State

none
