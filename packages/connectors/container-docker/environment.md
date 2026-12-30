# Building a project environment

The host asks for a local sandbox image from one immutable export.
The following traces replay with `statechart simulate environment.machine.json`.

```mermaid
stateDiagram-v2
  [*] --> cached
  cached --> ready: reuse
  cached --> building: miss
  cached --> failed: fail
  building --> checking: built
  building --> failed: fail
  checking --> ready: verified
  checking --> failed: fail
  ready --> [*]
  failed --> [*]
```

1. For `reuse`, the host selects nothing or repeats a build and gets a digest.
   The builder returns the given base or checks the stored digest against Docker.
2. For `miss built verified`, the host selects an environment and waits for a new digest and any lifecycle notes.
   The builder hashes the selected files, builds through the caller's isolated network, checks the result and stores its reference.
   A missing local image follows this same path.
3. For `fail`, the host corrects a refused selection, path or network.
   The builder checks the export and Docker settings before sending a build.
4. For `miss fail`, the host sees the last build lines and can fix the Dockerfile or proxy policy.
   Docker runs the project and factory steps and the builder discards failed results.
5. For `miss built fail`, the host fixes an incompatible image or enables the containerd store.
   The builder inspects Docker metadata before publishing a cache entry.

Cancellation and timeout count as failure at the current step.
Only the outstanding operation can complete, so all other events are rejected, including `verified` in `cached` and every event after a result.
Discovery is separate and never starts a build.
Fast tests call the builder with a substitute Docker CLI to check selection, cache, requests and diagnostics.
The images test checks real Docker isolation, history and offline commands, without starting a runner.
