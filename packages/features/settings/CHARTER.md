---
kind: feature
name: settings
owner: core
purpose: Resolve and record project settings for a placed activity.
entries: ["./activities"]
activities:
  imports: [contracts, domain-settings, platform-db]
tables:
  owns: [settings_layers, machine_layers, machines, policy_revisions, settings_snapshots]
---

# Settings

Workflows record the settings they used so a retry can recover the same values.

## Boundary

The activity supplies the selected defaults and scoped layers to the settings domain. The caller authorizes the scope and selects the host and pack. The database allocates revisions and checks the machine pointer.

## Interface

`settingsSnapshot(context, placement)` binds `settings.snapshot.v1` to an activity identity. Supply shared revisions from an authorized instance read before calling it. Missing placement and unsupported pins fail closed.

## State

Layer history, machine pointers, policy versions and immutable snapshots live in PostgreSQL.
