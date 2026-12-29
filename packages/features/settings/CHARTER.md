---
kind: feature
name: settings
owner: core
purpose: Resolve and record project settings for a placed activity.
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: the identity of the calling activity and non-retryable refusals
  - name: yaml
    verdict: direct
    dev: true
    reason: Reads the shipped packs in tests
  - name: "@temporalio/testing"
    verdict: direct
    dev: true
    reason: Runs the activity under a workflow identity in tests
entries: ["./activities"]
activities:
  imports: [contracts, domain-settings, platform-db]
  implements: [settings.snapshot.v1]
tables:
  owns: [settings_layers, machine_layers, machines, policy_revisions, settings_snapshots]
---

# Settings

Workflows record the settings they used so a retry can recover the same values.

## Boundary

The activity supplies the selected defaults and scoped layers to the settings domain. The caller authorizes the scope and selects the host and pack. The database allocates revisions and checks the machine pointer.

## Interface

`settingsSnapshot(context, placement)` binds `settings.snapshot.v1` to an activity identity. Supply shared revisions from an authorized instance read before calling it. Missing placement and unsupported pins fail closed.

`settingsActivities(host)` registers the activity for one project and machine. It reads the machine layer from the reserved project's context, if the host has one, and the owner's layer from the copy that project setup stored. A change the owner makes after setup isn't in that copy. The identity comes from the calling activity, so a retry gets the stored snapshot. `expectedSnapshotRef` changes nothing in the answer: the caller compares the two references.

`takeSnapshot(host, identity, request)` does the same under an identity the caller gives, for activities that need a snapshot of their own.

Every layer below the project that applies is read as well: the item's work type, its stage, the stage's primary role and the session.
`workTypes` holds the loaded work types, which name the role and may say when the stage's agent checks in.
A value stored for the stage wins over that.
A request for an item that isn't in the named stage is refused, except to prepare the next stage.
A machine with stored settings is refused if the host has no access to the reserved project.

## State

Layer history, machine pointers, policy versions and immutable snapshots live in PostgreSQL.
