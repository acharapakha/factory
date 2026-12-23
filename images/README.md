# Sandbox image

The container in which an agent's commands run, and the profile it must meet. `images/` is not a pnpm workspace.

**No provider login gets into a container.** An agent's CLI runs on the host with its own login and works in the container through the factory's tools (ADR-0015 v3). So there is no image with a provider's CLI, and the profile has no mount, file or variable for a login. Its schema refuses one.

- `sandbox-base` is the only image: Node 26 slim, git, pnpm, the non-root user `sandbox` (uid 10001), no setuid or setgid file, and the entrypoint `sandbox-entry`.
- `sandbox-base/profile.json` is the container profile: read-only root, `/tmp` tmpfs, all capabilities dropped, `no-new-privileges`, our seccomp policy, limits, one internal network per run with an isolated gateway (no host address on it) and no resolver for outside names (Docker's embedded resolver still answers names on that network), the environment allowlist and the mount rule. It has no exceptions, and `sandbox-base/profile.schema.json` pins it.
- On a host with AppArmor the daemon's `docker-default` profile applies.
- The home and the workspace are mounted per run. The home starts empty.
- `sandbox-entry` starts every process. It restores each file under `/etc/factory/harness` at the same path in `$HOME`, over an edited file or a planted symlink. The image has no such file now.

```sh
node --test --test-name-pattern='profile schema' images/test/sandbox.test.ts # no Docker needed
images/build.sh                         # builds sandbox-base:local; pushes nothing
node --test images/test/sandbox.test.ts # starts it with the profile and checks it from inside, against a host-side observer
```

`sandbox-base/seccomp.json` is Docker's default profile (moby/profiles `seccomp/v0.3.0`, `seccomp/default.json`) plus one marker rule: `remap_file_pages` fails with EOPNOTSUPP. The runtime always loads this file, never a daemon default, and the test checks the marker. To bump it, take the new upstream file and apply the same `jq` edit (drop `remap_file_pages` from the first allow rule, append the marker rule).
