# factory

A self-hosted software development factory: coding agents orchestrated on a durable backbone, taking work from issue to reviewed pull request.

> **Status: early design.** No runnable code yet. We are scoping requirements and architecture.

## What it will include

- **Orchestration.** Durable workflows that turn tickets into reviewed pull requests, with retries, timers and approvals that can wait for days.
- **Worker harnesses.** Existing coding-agent harnesses (such as the Claude Agent SDK, Codex and opencode), each running in an isolated, sandboxed git worktree.
- **Skills and tools.** Portable `SKILL.md` skills and MCP tools behind a single gateway.
- **Permissions.** Layered identity, policy, sandbox and human approval. Agents never hold raw credentials.
- **State and events.** Postgres as the system of record, an event bus for live updates, and git for code state.
- **Self-improvement.** Lessons from past runs proposed as reviewed, eval-gated changes to skills and playbooks.
- **Interfaces.** A web console, plus an iPhone app for approvals and review.

## Repository layout

A pnpm + Turborepo monorepo: deployable apps in `apps/`, shared packages in `packages/`. The parts themselves are decided as the architecture settles.

Develop with Node 26 (`.nvmrc`) and pnpm: `pnpm install`, then `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build`.

Skills and the tools they call live in [acharapakha/skills](https://github.com/acharapakha/skills).

## Contributing

The project is not ready for outside contributions yet. Issues with ideas or questions are welcome.

## License

Source-available under [PolyForm Noncommercial 1.0.0](LICENSE); commercial use by grant, see [COMMERCIAL.md](COMMERCIAL.md).
