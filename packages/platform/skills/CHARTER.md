---
kind: platform
name: skills
purpose: Ship the factory's skills and read skill folders, with one digest per skill.
imports: [contracts]
external: []
---

# platform-skills (platform)

One way to read skill folders, so that a skill has one digest wherever it is read.

## Boundary

- **Owns:** which skills ship (`shipped/<name>/`, each with a `SKILL.md`), reading skill folders, finding a skill by name and digest.
- **Does not own:** the digest calculation (`skillDigest` in `contracts`), which skills a release lists or a run gets.
- **May import:** `contracts`. It only reads files.

## Interface

- `listSkills(roots?)` returns each skill's `name`, `files` (`path`, `bytes`, `executable`) and `digest`, in name order. A root is a folder URL with one folder per skill; the default is the shipped one. A name that stands in two roots is refused.
- `readSkill(name, digest, roots?)` returns the files of that skill. An unknown name or digest is an error that names the skill.

## Sources

The text of `least-change` is adapted from `skills/least-change` in the public repository `acharapakha/skills`, commit `c2e917d3be5c460e96e5a58d0644981515707e7cfced46f387fc25088cfddeec`, MIT License, Copyright (c) 2026 acharapakha.

The text of `tdd` is adapted from `skills/tdd` in the public repository `acharapakha/skills`, commit `7aab90321036bf1f2e43e7cfaa5d6f9847a51d975bf150491a218c745fc8bf90`, MIT License, Copyright (c) 2026 acharapakha. That skill is adapted from `skills/engineering/tdd` in `mattpocock/skills`, commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb`, MIT License, Copyright (c) 2026 Matt Pocock.

## State

none
