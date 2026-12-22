---
kind: connector
name: runtime-claude
purpose: Runs the installed Claude program on the host with its own tools off, after a check has proven that they are.
owner: core
implements_port: worker-runtime
imports: [contracts, ports/worker-runtime]
external: []
machines: [claude_session]
---
