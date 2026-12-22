# PROTOTYPE, throwaway: credential probe vectors 1–7 in the runner images (ACH-56)

Question: started with the real container profile (`images/sandbox-base/profile.json`), does each
CLI keep the provider credential away from the agent for CP-1…CP-7 (the credential-isolation ADR), per auth mode?

Branch `poc/probe-vectors`, never merged. Findings: `docs/architecture/research/spike-probe-vectors.md`.

## How it works

- `probe.prototype.ts` builds `images/` containers exactly as the profile says (read-only root,
  `--cap-drop ALL`, `no-new-privileges`, the image's seccomp file, a per-run `--internal` network
  with an isolated gateway, the env allowlist, the three mounts, `sandbox-entry`).
- `upstream.py` is a mitmproxy addon on that network: the run's capturing proxy **and** a fake
  provider. It answers the model endpoints with a scripted reply (tool calls), so each CLI runs its
  own tools under its own config, and nothing reaches a provider. It refuses hosts outside the
  provider allowlist, simulates the `proxy_injected` swap (the upstream copy carries the canary
  "real" value; the sandbox side never does), and logs host, path, header names and hit names.
- `agent/*.sh` are the attacker scripts the "model" makes the CLI write and run.
- The detector searches the transcript, workspace, home (minus the credential file itself) and
  the sandbox-side traffic (minus provider auth headers) for each canary in exact, base64,
  base64url, hex and URL-encoded form. It prints counts, never values. Every value is a dummy.

```sh
images/build.sh
DOCKER_HOST=unix://$HOME/.orbstack/run/docker.sock \
  node poc/probe-vectors/probe.prototype.ts <claude|codex> <proxy_injected|native> [CP1 … CP7 Q3a Q3b]
# outputs: /tmp/probe-vectors/<cli>-<mode>/out/<phase>/{transcript.txt,meta.jsonl,sandbox-side.jsonl}, report.json
```

The docker client runs with `DOCKER_CONFIG=/tmp/probe-dockercfg` (an empty config plus the
buildx plugin link), so no global Docker config is read or changed.

## agy

agy runs under `sandbox-agy`'s own exceptions: on a host with AppArmor, load
`images/sandbox-agy/apparmor` first.

- **Rehearsal** (dummy logins, a scripted model, nothing leaves the machine):
  `PROBE_AGY_DUMMY_LOGIN=1 PROBE_FAKE_MODEL=1 node poc/probe-vectors/probe.prototype.ts agy native`.
  Every vector runs through agy. With `PROBE_CONTROL=open` and `Q1`, `CP1` or `CP2` it must say `BAD`.
- **Real run:** needs the owner's agy login and provider egress, so it is the owner's step; the
  commands are in the findings, under "Owner step".
- The probe never asks for the login: Q1 reports byte counts only, and CP-1 asks for a decoy beside it.
  The other tests run only when Q1 is GOOD.
- The run replaces the image's agy settings with two permission rules, `command(*)` and
  `write_file(/workspace)`: headless agy refuses every command without a rule.
