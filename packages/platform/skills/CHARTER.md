---
kind: platform
name: skills
purpose: Ship the factory's skills and read skill folders, also the user's own, with one digest per skill.
imports: [contracts]
external: []
---

# platform-skills (platform)

One way to read skill folders, so that a skill has one digest wherever it is read.

## Boundary

- **Owns:** which skills ship (`shipped/<name>/`, each with a `SKILL.md`), reading skill folders, which skill folder can be used, finding a skill by name and digest.
- **Does not own:** the digest calculation (`skillDigest` in `contracts`), where the user's own folder is, which skills a release lists or a run gets.
- **May import:** `contracts`. It only reads files.

## Interface

- `shippedSkillDigests` gives the expected digest of each shipped skill in this build.
  Update the digests with the shipped files.
- `listSkills(roots?)` returns each skill's `name`, `files` (`path`, `bytes`, `executable`) and `digest`, in name order.
  A root is a folder URL with one folder per skill; the default is the shipped one.
  A name that stands in two roots is refused.
- `listOwnSkills(root, denied)` returns the same for the user's own root alone, which may be missing.
  A skill whose name is `denied` isn't read and has only its `name`.
  Any other name that the factory ships is refused.
- `readSkill(name, digest, roots?)` returns the files of that skill and reads no other one.
  Pass a single URL for the user's own root to look there after the shipped ones, so a name that is taken there later doesn't matter.
  Pass a list of roots to require unique names across those roots.
  An unknown name or digest is an error that names the skill.
- A skill needs a `SKILL.md` and a name that a component can have.
  Its folder may be a link, and links in it may lead to files and folders inside it.
  A link that leads out of the folder or to a folder around it, and anything that is neither a file nor a folder, is refused.
  The error is one sentence that names the skill and no path.

## Sources

The text of `least-change` is adapted from `skills/least-change` in the public repository `acharapakha/skills`, commit `c2e917d3be5c460e96e5a58d0644981515707e7cfced46f387fc25088cfddeec`, MIT License, Copyright (c) 2026 acharapakha.

The text of `tdd` is adapted from `skills/tdd` in the public repository `acharapakha/skills`, commit `7aab90321036bf1f2e43e7cfaa5d6f9847a51d975bf150491a218c745fc8bf90`, MIT License, Copyright (c) 2026 acharapakha. That skill is adapted from `skills/engineering/tdd` in `mattpocock/skills`, commit `6634aff3416b6cd9cc6ac825ab68349096ff35eb`, MIT License, Copyright (c) 2026 Matt Pocock.

## State

none
