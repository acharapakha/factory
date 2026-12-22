---
kind: pack
name: core
purpose: Core factory defaults, roles, policy presets, and built-in secret incident work type.
imports: []
external: []
---

# pack-core (pack)

Core factory defaults, built-in role definitions, visible-expansion policy presets, and the built-in secret incident remediation work type.

## Boundary

- **Owns:** `pack.yaml`, `defaults/common.yaml`, the five role templates under `roles/`, the four policy presets under `policy/presets/`, and `work-types/secret-incident.yaml`.
- **Does not own:** pack schema definitions or validation rules (`contracts`), work-type routing logic (`domain-work`), or project-level override composition.
- **May import:** nothing; pure data pack with zero runtime or development dependencies.

## Interface

- `pack.yaml`: core pack manifest referencing common defaults, roles, policy presets, and built-in work types.
- `defaults/common.yaml`: shared skills, shared run tools, mandatory hard-deny floor, default preset, default skills source, and default trust sources.
- `roles/{lead,researcher,architect,validator,communicator}.yaml`: built-in role templates with context, write-access, egress, skill, tool, and effect-class ceilings.
- `policy/presets/{observe,restricted,supervised,standard}.yaml`: visible-expansion policy presets separating policy settings, work settings, extra hard-deny entries, and tier overrides.
- `work-types/secret-incident.yaml`: built-in secret incident remediation work type covering quarantine, containment, rotation, verification, tombstoning with rebuild, and closure, plus owner false-positive clearance.

## State

none
