---
kind: feature
name: projects
purpose: Validate project setup input and report settings requiring owner proof.
owner: core
imports: []
entries: ["./api"]
external:
  - name: yaml
    verdict: direct
    reason: Strict YAML parsing with source locations
api:
  imports: [contracts, kernel, domain-settings]
---

# Projects

Check project files before provisioning begins.

## Boundary

The caller supplies host and pack defaults and verifies owner proof before applying changes. No files are opened here. The app chooses the implementation of the work-source port.

## Interface

`parseProjectFile(text, defaults)` accepts one YAML mapping with projectId, provider (claude), profileId, workType, allowedTeamIds, configuration (ProjectConfiguration with at least one repository) and optional settings (project patch). The configuration ID binds the resolved settings. Success includes ownerProof requirements with source lines. Failure gives a code and line without echoing file values.

## State

None.
