import type { AttachViewResponse } from "../generated/types/attach/AttachViewResponse.ts";
import { validateAttachGrantToken, validateAttachTarget } from "../generated/validators/attach.js";

/** Build the arguments for a read-only attach from its credential and structured target. */
export function buildAttachCommand({
  grantToken,
  target,
}: Pick<AttachViewResponse, "grantToken" | "target">): readonly [string, ...string[]] {
  const destination = { ...target };
  if (!validateAttachGrantToken(grantToken) || !validateAttachTarget(destination))
    throw new TypeError("Invalid attach command input");
  if (destination.variant === "local") return ["factory-attach-broker", "--grant", grantToken];
  return [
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
    `${destination.sshUser}@${destination.tailscaleHost}`,
    grantToken,
  ];
}
