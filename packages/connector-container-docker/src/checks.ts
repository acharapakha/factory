import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { ContainerScope, ImageClassPolicy, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import { isolated } from "./health.ts";
import { invalid } from "./profile.ts";
import { type Client, fail, io, type Outcome, ok, record } from "./transport.ts";

export const violation = (rule: string, reason: string) => fail({ kind: "policy_violation", rule, reason });

interface Bind {
  Type: "bind";
  Source: string;
  Target: string;
  ReadOnly: boolean;
}

export async function mounts(
  root: string,
  projectId: string,
  paths: readonly { path: string; target: string; readOnly: boolean }[],
): Promise<Outcome<Bind[]>> {
  const unsafe = () => violation("mount", "expected a canonical private directory owned by the runtime user");
  const checked = new Set<string>();
  const result: Bind[] = [];
  try {
    for (const { path, target, readOnly } of paths) {
      let source = root;
      for (const segment of ["", "projects", projectId, ...path.split("/")]) {
        if (segment) source = join(source, segment);
        if (checked.has(source)) continue;
        const stat = await lstat(source);
        if (
          !stat.isDirectory() ||
          stat.uid !== process.getuid?.() ||
          (stat.mode & (process.platform === "linux" ? 0o007 : 0o077)) !== 0 ||
          source.endsWith(".sock") ||
          (await realpath(source)) !== source
        )
          return unsafe();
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

export async function verifyNetwork(client: Client, instance: string, id: string, scope: ContainerScope) {
  const result = await client.call("inspectNetwork", id, "GET", `/networks/${id}`);
  if (!result.ok) return result;
  const net = result.value;
  if (
    !record(net) ||
    net.Id !== id ||
    net.Driver !== "bridge" ||
    !record(net.Labels) ||
    net.Labels["factory.managed"] !== "true" ||
    net.Labels["factory.instance"] !== instance ||
    net.Labels["factory.kind"] !== `${scope.kind}-network` ||
    net.Labels["factory.project_id"] !== scope.projectId ||
    (scope.kind === "sandbox" && net.Labels["factory.run_id"] !== scope.runId)
  )
    return violation("ownership_mismatch", "expected the managed network for this scope");
  if (scope.kind === "sandbox" && !isolated(net))
    return violation("isolatedGateway", "expected an internal network without a gateway");
  return ok(undefined);
}

const strictClasses = ["sandbox-base", "sandbox-claude", "sandbox-codex"] as const;
const immutable = /^sha256:[a-f0-9]{64}$/;
export function validPolicy(policy: ImageClassPolicy): boolean {
  const classes = [...strictClasses, "sandbox-agy"] as const;
  if (policy.mode === "manifest") {
    const map = policy.approvedDigests;
    if (
      !classes.every(
        (name) =>
          Array.isArray(map[name]) &&
          map[name].every((ref) => typeof ref === "string" && /^[\w./:-]+@sha256:[a-f0-9]{64}$/.test(ref)),
      )
    )
      return false;
    const strict = new Set(strictClasses.flatMap((name) => map[name].map((ref) => ref.slice(-64))));
    return !map["sandbox-agy"].some((ref) => strict.has(ref.slice(-64)));
  }
  if (policy.mode !== "local_dev") return false;
  const map = policy.localTrustedImages;
  return (
    classes.every((name) => {
      const entry = map[name];
      return (
        record(entry) &&
        Object.keys(entry).every((key) => key === "tag" || key === "expectedImageId") &&
        typeof entry.tag === "string" &&
        /^[\w][\w./:-]*$/.test(entry.tag) &&
        (entry.expectedImageId === undefined ||
          (typeof entry.expectedImageId === "string" && immutable.test(entry.expectedImageId)))
      );
    }) && strictClasses.every((name) => map[name].tag !== map["sandbox-agy"].tag)
  );
}

async function inspect(client: Client, image: string, expected?: string): Promise<Outcome<string>> {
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

export async function verifyImage(
  client: Client,
  policy: ImageClassPolicy,
  { image, profileClass }: Pick<SandboxCreateSpec, "image" | "profileClass">,
) {
  if (policy.mode === "manifest") return inspect(client, image);
  const map = policy.localTrustedImages;
  const selected = await inspect(client, image, map[profileClass].expectedImageId);
  if (!selected.ok || profileClass !== "sandbox-agy") return selected;
  for (const name of strictClasses) {
    const { tag, expectedImageId } = map[name];
    const strict = await inspect(client, tag, expectedImageId);
    if (!strict.ok) return strict;
    if (selected.value === strict.value)
      return violation("image_trust", "sandbox-agy must differ from every strict image");
  }
  return selected;
}
