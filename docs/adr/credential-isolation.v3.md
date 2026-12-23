---
id: ADR-0015
feature: credential-isolation
version: 3
status: proposed
date: 2026-12-23
repos: [factory]
supersedes: credential-isolation.v2.md
superseded_by: null
related: [ADR-0007, ADR-0008, ADR-0012, ADR-0017, ADR-0026, ADR-0039]
knowledge_links: []
---

# ADR-0015: No container holds a provider login, and nothing excuses one that an agent can read

## What changed from v2

- **The login stays on the host.** v2 ran each provider's CLI in a container with a login there. Now the CLI runs on the host with its own tools off, and the agent works in the container through the factory's tools (ADR-0008 v2).
- **No readable-token exception.** v2 allowed one per provider, with three compensations.
- **No profile exception for an image.** v2 loosened the container profile for the one CLI that brought its own sandbox.
- **No injecting proxy.** v2 kept it as a fallback. Without a CLI in the container there is no request to inject a login into.

## Decision

- **A container can't be given a login.** The port has no field for one: no mode of authentication, no variable, no mount and no image with a provider's CLI. The profile's schema refuses all of them.
- **One image, `sandbox-base`, with one profile and no exceptions.** Its protections are the ones it had.
- **The outgoing proxy needs no address of a provider.** Its list holds only what the work itself needs, such as a package registry. The proxy can't tell a provider's address from another, so this is a rule for the person who sets the list.
- **An adapter is schedulable only when it is healthy and its probe found the login isolated.** A login that the agent could read counts as a failed probe.
- **The probe vectors, the evidence rules and what binds evidence to a runtime stay** as in v2.

## Alternatives considered

- **Keep the modes switched off.** Rejected: code that can put a login in a container is one mistake away from doing it, and every change to the sandbox had to be tested in modes that nobody uses.
- **Keep the provider images for later.** Rejected: they need updates and a security review of their own. Git keeps them.

## Consequences

- The published contracts still have the old names, because a published version never changes. The setting `auth.allow_token_in_sandbox.<provider>` is still accepted and has no effect. `SessionAssembly:1` still has the optional `authException`. The factory never writes it, and a stored assembly that has it can be read but not resumed. Both go with the next major version of their schemas.
- The rules of ADR-0026 for that setting's compensations have no subject any more.
- The machines for the credential probe and for provider health have no readable result and no exception by the owner. Whoever reports a login that an agent can read reports a failed probe.
- A container made by an earlier version has other labels. The new version can stop and remove it, but not go on with it. So no run may be in progress during the update.

## Seam or foundational

Foundational. No setting puts a login into a container.

## How it's enforced and tested

- The port's tests refuse each provider's login variable on create and on exec, a mode of authentication, and any image but `sandbox-base`.
- The schema tests refuse a profile with a mount, a variable or a file for a login.
- The image test and `pnpm run sandbox` start a container from a process that has a made-up login, and look for it from inside. The image test also shows that the image has no provider's CLI.
- The policy tests refuse an adapter whose login was readable.
