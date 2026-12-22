---
kind: platform
name: agents-layout
purpose: Read-only check that .agents holds the single real copy of shared skills and agent files and .claude only links to them.
imports: []
external:
  - { name: yaml, verdict: direct, reason: "parses the YAML frontmatter of SKILL.md" }
---

# platform-agents-layout (platform)

One deterministic answer to "does this repo keep its shared agent files in one place". `.agents/` holds the single real copy of skills and shared agent files; `.claude/` holds only relative links to them, plus the files that are Claude's own. Codex and other CLIs read `.agents/skills/` directly, so a second real copy under `.claude/` would drift from it. Findings say where and what to change.

## Boundary

- **Owns:** the layout rules, the finding and report shapes, the check's command line.
- **Does not own:** what a caller does with a finding (CI fails the build; provisioning refuses to start a session); the content of skills beyond their frontmatter; digests of skill folders, which need the caller's recorded values.
- **May import:** `yaml`; Node's built-in modules. No other unit. It is a pure file-system reader: it never writes, never follows a link before checking it, and never uses the network.

## Interface

- `verifyAgentsLayout(root, { scope, requireClaudeLinks }): Report`, synchronous. `scope` is `repo` or `user` (a home folder, which may also hold Claude state: `synced`, `projects`, `statsig`, `cache`). It throws when the check cannot run: a missing or non-folder root, or `.agents` or `.claude` that is neither a folder nor a link. A root with neither folder is clean.
  - `Report` is `{ findings, skills, sharedFiles, agentsPresent, claudePresent }`: the findings ordered by path then rule, the skill folders and the shared real files found under `.agents`, and which of the two folders exist.
  - `Finding` is `{ rule, path, what, fix }`, with `path` relative to the root.
  - Rules (`RULES`):
    - `duplicate-real-copy`: a real file or folder directly under `.claude/skills` (but `synced` for the user scope), a real file elsewhere in `.claude` whose path also exists under `.agents`, or a real folder in `.claude` where `.agents` holds a non-folder. Claude's own files are exempt: `settings.json`, `settings.local.json`, `hooks/`, `CLAUDE.md`, and for the user scope `synced`, `projects`, `statsig`, `cache`.
    - `absolute-symlink`: a link under `.claude` with an absolute target inside `.agents`.
    - `symlink-escape`: a link under `.agents` or `.claude` whose target, or any hop along its link chain, leaves the root.
    - `broken-symlink`: a link whose target is missing or loops; a link at `.agents`, `.agents/skills`, `.claude`, or `.claude/skills` (which must be real folders); a link directly under `.claude/skills` that does not resolve to `.agents/skills/<name>` as a folder; or a link elsewhere in `.claude` with a counterpart in `.agents` that does not resolve to that entry of the same kind.
    - `missing-symlink`: a skill folder in `.agents/skills` with no entry of that name in `.claude/skills`, when `requireClaudeLinks` is true.
    - `missing-skill-md`: a skill folder without a regular `SKILL.md`.
    - `invalid-frontmatter`: a `SKILL.md` without YAML frontmatter, without `name` or `description`, or whose `name` is not its folder's name.
- `formatFinding(finding): string`: `agents-layout <rule> <path>: <what>. <fix>.`
- `src/cli.ts` (run by the root `agents-layout` script, not an export): `[--root <dir>] [--scope repo|user]`, root defaulting to the current folder and the links required. It prints one line per finding and exits 1, or `agents-layout ok (<n> skills, <m> shared files verified)` and exits 0, with `no .agents folder` or `no .claude folder` added when one is absent. Bad arguments or an unusable root exit 2 with a message on stderr and no `ok` line.

## State

none
