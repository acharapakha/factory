import assert from "node:assert/strict";
import { test } from "node:test";
import * as contracts from "../src/index.ts";

const grantToken = "example_grant_token_0123456789abcd";

// Why: the arguments passed to a child process must come from the closed target and fixed options.
test("builds local and SSH argument lists without using display text", () => {
  const local = { grantToken, target: { variant: "local" } } as const;
  const withDisplay = { ...local, displayCommand: "ignored" };
  assert.deepEqual(contracts.buildAttachCommand(withDisplay), ["factory-attach-broker", "--grant", grantToken]);
  assert.deepEqual(
    contracts.buildAttachCommand({
      grantToken,
      target: { variant: "ssh_tailscale", sshUser: "viewer", tailscaleHost: "fd7a:115c:a1e0::1" },
    }),
    [
      "ssh",
      "-t",
      "-o",
      "ForwardAgent=no",
      "-o",
      "ForwardX11=no",
      "-o",
      "ClearAllForwardings=yes",
      "-o",
      "PermitLocalCommand=no",
      "-o",
      "ProxyCommand=none",
      "-o",
      "ProxyJump=none",
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "--",
      "viewer@fd7a:115c:a1e0::1",
      grantToken,
    ],
  );
});

// Why: callers can invoke the builder directly without validating a wire response first.
test("refuses an unsafe grant or destination before returning argv", () => {
  const remote = { variant: "ssh_tailscale", sshUser: "viewer", tailscaleHost: "worker.example.ts.net" } as const;
  for (const input of [
    { grantToken: `${"x".repeat(32)}\n`, target: remote },
    { grantToken, target: { ...remote, tailscaleHost: "192.0.2.1" } },
    { grantToken, target: { ...remote, sshUser: "-viewer" } },
    { grantToken, target: { ...remote, ProxyCommand: "none" } },
  ]) {
    assert.throws(() => contracts.buildAttachCommand(input), {
      name: "TypeError",
      message: "Invalid attach command input",
    });
  }
});
