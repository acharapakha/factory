import type { ProjectId } from "@acharapakha/factory-contracts";
import { type Document, isMap, isScalar, isSeq } from "yaml";
import { isAllowedHost, npmRegistryOf } from "../../switches.ts";

const invalidRegistry = new Error("Cannot read the npm registry grant. Check npmRegistry in the owner file.");
const invalid = new Error(
  "Cannot read the project's internet (open or listed) or allowedHosts. Check the owner file and its permissions.",
);

function hostsOf(doc: Document, fallback: readonly string[] | undefined): readonly string[] | "any" {
  if (doc.has("internet")) {
    const internet = doc.get("internet", true);
    if (!isScalar(internet) || internet.tag || internet.anchor) throw invalid;
    if (internet.value === "open") return "any";
    if (internet.value !== "listed") throw invalid;
  }
  if (!doc.has("allowedHosts")) {
    if (!fallback) throw invalid;
    return fallback;
  }
  const list = doc.get("allowedHosts", true);
  if (!isSeq(list) || list.tag || list.anchor) throw invalid;
  return list.items.map((item) => {
    if (!isScalar(item) || item.tag || item.anchor || typeof item.value !== "string" || !isAllowedHost(item.value))
      throw invalid;
    return item.value;
  });
}

export function sandboxNetworkOfDocument(doc: Document, projectId: ProjectId, fallback: readonly string[] | undefined) {
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents) || doc.get("projectId") !== projectId)
    throw invalid;
  const hosts = hostsOf(doc, fallback);
  if (!doc.has("npmRegistry")) return { hosts };
  const registry = doc.get("npmRegistry", true);
  if (!isMap(registry) || registry.tag || registry.anchor) throw invalidRegistry;
  const entries = registry.items.map(({ key, value }) => {
    if (
      !isScalar(key) ||
      key.tag ||
      key.anchor ||
      typeof key.value !== "string" ||
      !isScalar(value) ||
      value.tag ||
      value.anchor
    )
      throw invalidRegistry;
    return [key.value, value.value];
  });
  const npmRegistry = npmRegistryOf(Object.fromEntries(entries));
  if (!npmRegistry || doc.getIn(["environment", "run"]) === "machine") throw invalidRegistry;
  return { hosts, npmRegistry };
}
