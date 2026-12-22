import { type ContainerScope, type OwnershipScope, SAFE_ID } from "@acharapakha/factory-ports/container-runtime";
import { digest, invalid } from "./profile.ts";
import { type Client, fail, type Outcome, ok, record } from "./transport.ts";

export type Labels = Readonly<Record<string, string>>;
export type Raw = Record<string, unknown>;
export const violation = (rule: string, reason: string) => fail({ kind: "policy_violation", rule, reason });
export const isSafeId = (value: unknown): value is string => typeof value === "string" && SAFE_ID.test(value);
export const isEngineId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

const names: Labels = {
  projectId: "factory.project_id",
  runId: "factory.run_id",
  assignmentId: "factory.assignment_id",
  resourceId: "factory.resource_id",
};
const fields = {
  sandbox: ["projectId", "runId", "assignmentId"],
  resource: ["projectId", "resourceId"],
  "sandbox-network": ["projectId", "runId"],
  "resource-network": ["projectId"],
} satisfies Record<OwnershipScope["kind"], string[]>;
type Kind = keyof typeof fields;
const isKind = (value: unknown): value is Kind => typeof value === "string" && Object.hasOwn(fields, value);

/** The labels that prove ownership. A scope with a missing, extra or unsafe field proves nothing. */
export function scopeLabels(instance: string, input: OwnershipScope): Outcome<Labels> {
  try {
    const scope: unknown = structuredClone(input);
    if (!record(scope) || !isKind(scope.kind)) return invalid("scope");
    const expected: readonly string[] = fields[scope.kind];
    const labels: Record<string, string> = {
      "factory.managed": "true",
      "factory.instance": instance,
      "factory.kind": scope.kind,
    };
    for (const field of expected) {
      const value = scope[field];
      const name = names[field];
      if (!name || !isSafeId(value)) return invalid("scope");
      labels[name] = value;
    }
    return Object.keys(scope).length === expected.length + 1 ? ok(labels) : invalid("scope");
  } catch {
    return invalid("scope");
  }
}

/** Read a complete scope back from labels, or nothing if they do not name exactly one owner. */
export function labelScope(labels: Labels): OwnershipScope | undefined {
  const { "factory.kind": kind, "factory.project_id": projectId, "factory.run_id": runId } = labels;
  const { "factory.assignment_id": assignmentId, "factory.resource_id": resourceId } = labels;
  if (!isSafeId(projectId)) return undefined;
  if (kind === "resource-network") return { kind, projectId };
  if (kind === "resource") return isSafeId(resourceId) ? { kind, projectId, resourceId } : undefined;
  if (!isSafeId(runId)) return undefined;
  if (kind === "sandbox-network") return { kind, projectId, runId };
  if (kind === "sandbox" && isSafeId(assignmentId)) return { kind, projectId, runId, assignmentId };
  return undefined;
}

/** One name per owner, so a second create conflicts. Hashing keeps `a-b`/`c` and `a`/`b-c` apart. */
export const objectName = (labels: Labels) => `factory-${labels["factory.kind"]}-${digest(labels).slice(0, 40)}`;

export function readLabels(value: unknown): Labels {
  if (!record(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export const carries = (value: unknown, expected: Labels) => {
  const labels = readLabels(value);
  return Object.entries(expected).every(([key, item]) => labels[key] === item);
};

const mismatch = () => violation("ownership_mismatch", "expected an object this connector created for this scope");

/** Inspect a container and refuse it unless every ownership label matches. */
export async function ownedContainer(client: Client, instance: string, id: string, scope: ContainerScope) {
  const labels = scopeLabels(instance, scope);
  if (!labels.ok) return labels;
  if (!isEngineId(id)) return invalid("id");
  const result = await client.call("inspectContainer", id, "GET", `/containers/${id}/json`);
  if (!result.ok) return result;
  const raw = result.value;
  return record(raw) && raw.Id === id && record(raw.Config) && carries(raw.Config.Labels, labels.value)
    ? ok(raw)
    : mismatch();
}

/** Inspect a network and refuse it unless every ownership label matches. */
export async function ownedNetwork(
  client: Client,
  instance: string,
  id: string,
  scope: Extract<OwnershipScope, { kind: `${string}-network` }>,
) {
  const labels = scopeLabels(instance, scope);
  if (!labels.ok) return labels;
  if (!isEngineId(id)) return invalid("networkId");
  const result = await client.call("inspectNetwork", id, "GET", `/networks/${id}`);
  if (!result.ok) return result;
  const raw = result.value;
  return record(raw) && raw.Id === id && raw.Driver === "bridge" && carries(raw.Labels, labels.value)
    ? ok(raw)
    : mismatch();
}
