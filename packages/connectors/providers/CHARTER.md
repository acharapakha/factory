---
kind: connector
name: providers
purpose: Joins the connectors of all providers in one list and asks the installed programs for their models.
owner: core
implements_port: worker-runtime
imports: [connector-runtime-agy, connector-runtime-claude, connector-runtime-codex, ports/worker-runtime]
external: []
---

# connector-providers (module)

The one list of providers. It is the only unit that may import provider connectors, so that none of them depends on another one.

## Boundary

- **Owns:** which providers there are, and the question to all of them.
- **Does not own:** how a program is found, signed in, asked or started (each provider's connector), which model does a step (scheduling), the list of a project's profiles (projects).
- **May import:** the provider connectors and their port.

## Interface

- `PROVIDERS`: every provider as a `ProviderConnector`. A new provider needs its own package and one entry here. No other list of names has to change for the pool. `connector list` of the local launcher shows each with its own words for installing and signing in.
- `findModels({ env, signal, report, providers? })` asks every installed program once, side by side and without a model turn. It gives each provider that answered, with its program and its models. A program that is signed out, silent or offers no known model is left out, and `report` gets one line about it. One that isn't installed is left out silently. A model with `beyondPlan` costs money beyond the user's plan: a caller may show it, but never chooses it. `providers` lets a caller add connectors that aren't in this repository.

## State

none

## Proof

Each provider passes `providerConformance` of the port, with a stand-in for its program.
