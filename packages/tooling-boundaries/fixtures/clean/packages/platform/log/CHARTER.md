---
kind: platform
name: log
purpose: The one unit of the platform package that needs kernel and third-party packages.
imports: [kernel]
external:
  - { name: tiny-format, verdict: direct, reason: formats a line }
  - { name: tiny-print, verdict: direct, dev: true, reason: prints a line in tests }
---

# platform-log (platform)

A fixture unit that shares its package with others.

## Boundary

none

## Interface

none

## State

none
