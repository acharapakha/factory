import {
  type ContainerScope,
  type NetworkScope,
  type OwnershipScope,
  SAFE_ID,
} from "@acharapakha/factory-ports/container-runtime";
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

/** The network a container of this scope may join. */
export const networkScope = (scope: ContainerScope): NetworkScope =>
  scope.kind === "sandbox"
    ? { kind: "sandbox-network", projectId: scope.projectId, runId: scope.runId }
    : { kind: "resource-network", projectId: scope.projectId };

const known = [
  ...["managed", "instance", "kind", "operation_id", "spec_digest", "created_at_ms", "profile_class"].map(
    (name) => `factory.${name}`,
  ),
  ...Object.values(names),
];
/** This connector's own labels. Any other label may hold anything, so none is passed on. */
function readLabels(value: unknown): Labels {
  if (!record(value)) return {};
  return Object.fromEntries(
    known.flatMap((key) => (typeof value[key] === "string" ? [[key, value[key]] as const] : [])),
  );
}

export const carries = (labels: Labels, expected: Labels) =>
  Object.entries(expected).every(([key, item]) => labels[key] === item);

export interface Identity {
  readonly id: string;
  readonly name: string;
  readonly scope: OwnershipScope;
  readonly operationId: string;
  readonly labels: Labels;
}

/**
 * The one check for "this is exactly the object this connector made": an ID, every creation label and
 * the name derived from its owner. `expected` narrows it to one owner, or to one request.
 */
export function identify(instance: string, raw: unknown, expected: Labels): Identity | undefined {
  if (!record(raw)) return undefined;
  const labels = readLabels(record(raw.Config) ? raw.Config.Labels : raw.Labels);
  const scope = labelScope(labels);
  const { "factory.operation_id": operationId, "factory.spec_digest": specDigest } = labels;
  if (!scope || !isEngineId(raw.Id) || !isSafeId(operationId) || !isEngineId(specDigest)) return undefined;
  const owner = scopeLabels(instance, scope);
  if (!owner.ok || !carries(labels, owner.value) || !carries(labels, expected)) return undefined;
  const name = objectName(owner.value);
  // Containers are reported with a leading slash, and lists give an array of names.
  const actual = Array.isArray(raw.Names) ? raw.Names[0] : raw.Name;
  return actual === name || actual === `/${name}` ? { id: raw.Id, name, scope, operationId, labels } : undefined;
}

/** Inspect a container or network by ID and refuse it unless it is the expected one. */
async function owned(client: Client, instance: string, type: "container" | "network", id: string, expected: Labels) {
  if (!isEngineId(id)) return invalid(type === "container" ? "id" : "networkId");
  const result =
    type === "container"
      ? await client.call("inspectContainer", id, "GET", `/containers/${id}/json`)
      : await client.call("inspectNetwork", id, "GET", `/networks/${id}`);
  if (!result.ok) return result;
  const raw = result.value;
  const identity = identify(instance, raw, expected);
  return record(raw) && identity?.id === id
    ? ok({ ...identity, raw })
    : violation("ownership_mismatch", "expected an object this connector created for this scope");
}
export const ownedContainer = (client: Client, instance: string, id: string, expected: Labels) =>
  owned(client, instance, "container", id, expected);
export const ownedNetwork = (client: Client, instance: string, id: string, expected: Labels) =>
  owned(client, instance, "network", id, expected);
