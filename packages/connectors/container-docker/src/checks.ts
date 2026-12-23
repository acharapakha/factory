import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ContainerScope, ImageClassPolicy, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import { isolated } from "./health.ts";
import { networkScope, ownedNetwork, scopeLabels, violation } from "./ownership.ts";
import { invalid } from "./profile.ts";
import { type Client, fail, io, type Outcome, ok, record } from "./transport.ts";

interface Bind {
  Type: "bind";
  Source: string;
  Target: string;
  ReadOnly: boolean;
}

async function linuxAcl(path: string) {
  const { stdout } = await promisify(execFile)(
    "/usr/bin/getfacl",
    ["--numeric", "--omit-header", "--no-effective", "--absolute-names", "--", path],
    { env: {}, timeout: 5000 },
  );
  return stdout;
}

// Linux reports the ACL mask in the group bits. The owning group must still
// have no access, and only the runner and sandbox may inherit permissions.
function privateAcl(acl: string, owner: number) {
  const expected = new Set([
    "user::rwx",
    "user:10001:rwx",
    "group::---",
    "mask::rwx",
    "other::---",
    "default:user::rwx",
    "default:user:10001:rwx",
    `default:user:${owner}:rwx`,
    "default:group::---",
    "default:mask::rwx",
    "default:other::---",
  ]);
  return (
    acl
      .trim()
      .split("\n")
      .every((line) => expected.delete(line)) && expected.size === 0
  );
}

export async function mounts(
  root: string,
  scope: ContainerScope,
  paths: readonly { path: string; target: string; readOnly: boolean }[],
  readAcl = linuxAcl,
): Promise<Outcome<Bind[]>> {
  const unsafe = () => violation("mount", "expected a canonical private directory owned by the runtime user");
  const checked = new Set<string>();
  const result: Bind[] = [];
  try {
    for (const { path, target, readOnly } of paths) {
      let source = root;
      const segments = ["", "projects", scope.projectId, ...path.split("/")];
      for (const [index, segment] of segments.entries()) {
        if (segment) source = join(source, segment);
        if (checked.has(source)) continue;
        const stat = await lstat(source);
        if (
          !stat.isDirectory() ||
          stat.uid !== process.getuid?.() ||
          (stat.mode & 0o007) !== 0 ||
          source.endsWith(".sock") ||
          (await realpath(source)) !== source
        )
          return unsafe();
        if ((stat.mode & 0o070) !== 0) {
          if (
            process.platform !== "linux" ||
            scope.kind !== "sandbox" ||
            index !== segments.length - 1 ||
            (stat.mode & 0o770) !== 0o770 ||
            !privateAcl(await readAcl(source), stat.uid)
          )
            return unsafe();
        }
        checked.add(source);
      }
      if (result.some((mount) => mount.Target === target)) return invalid("mounts.target");
      result.push({ Type: "bind", Source: source, Target: target, ReadOnly: readOnly });
    }
    return ok(result);
  } catch {
    return unsafe();
  }
}

/** Both kinds of container may join only their own project's network, and a sandbox only its run's. */
export async function verifyNetwork(client: Client, instance: string, id: string, scope: ContainerScope) {
  const labels = scopeLabels(instance, networkScope(scope));
  if (!labels.ok) return labels;
  const net = await ownedNetwork(client, instance, id, labels.value);
  if (!net.ok) return net;
  if (scope.kind === "sandbox" && !isolated(net.value.raw))
    return violation("isolatedGateway", "expected an internal network without a gateway");
  return ok(undefined);
}

const immutable = /^sha256:[a-f0-9]{64}$/;
const only = (map: unknown): map is Record<"sandbox-base", unknown> =>
  record(map) && Object.keys(map).length === 1 && Object.hasOwn(map, "sandbox-base");

/** Trust for any other class of image is refused, not ignored. */
export function validPolicy(policy: ImageClassPolicy): boolean {
  if (policy.mode === "manifest") {
    const map: unknown = policy.approvedDigests;
    if (!only(map)) return false;
    const refs = map["sandbox-base"];
    return (
      Array.isArray(refs) && refs.every((ref) => typeof ref === "string" && /^[\w./:-]+@sha256:[a-f0-9]{64}$/.test(ref))
    );
  }
  if (policy.mode !== "local_dev") return false;
  const map: unknown = policy.localTrustedImages;
  if (!only(map)) return false;
  const entry = map["sandbox-base"];
  return (
    record(entry) &&
    Object.keys(entry).every((key) => key === "tag" || key === "expectedImageId") &&
    typeof entry.tag === "string" &&
    /^[\w][\w./:-]*$/.test(entry.tag) &&
    (entry.expectedImageId === undefined ||
      (typeof entry.expectedImageId === "string" && immutable.test(entry.expectedImageId)))
  );
}

export async function verifyImage(
  client: Client,
  policy: ImageClassPolicy,
  { image, profileClass }: Pick<SandboxCreateSpec, "image" | "profileClass">,
): Promise<Outcome<string>> {
  const expected = policy.mode === "local_dev" ? policy.localTrustedImages[profileClass].expectedImageId : undefined;
  const result = await client.call("inspectImage", image, "GET", `/images/${encodeURIComponent(image)}/json`);
  if (!result.ok) return result;
  const data = result.value;
  if (!record(data) || typeof data.Id !== "string" || !immutable.test(data.Id)) return io("invalid immutable image ID");
  if (expected !== undefined && expected !== data.Id)
    return fail({ kind: "image_digest_mismatch", image, expected, actual: data.Id });
  if (image.includes("@") && (!Array.isArray(data.RepoDigests) || !data.RepoDigests.includes(image)))
    return fail({ kind: "image_digest_mismatch", image, expected: image, actual: data.Id });
  return ok(data.Id);
}
