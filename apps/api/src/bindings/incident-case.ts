// Only opaque references cross the terminal boundary. Never ask for a sample, a log line or free text.
import { formats, validateDigest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";

type Detection = {
  detectionId: string;
  projectId: string;
  entryIds: string[];
  reason: "suspected_secret";
  tag: "quarantined" | "rotated_verified" | "cleared_false_positive";
  revision: string;
  detectedAt: string;
  rotationEvidenceDigest?: string;
  clearedAt?: string;
};

export type Register = {
  installation: string;
  generation: number;
  incident: "open" | "clear";
  cases?: Detection[];
};

const id = (value: unknown): value is string => typeof value === "string" && formats.uuid(value);

export function detection(args: string[], revision: string): Detection {
  const [projectId, detectionId, ...refs] = args;
  const entryIds = refs.length === 1 && refs[0] === "empty" ? [] : refs;
  if (!id(projectId) || !id(detectionId) || !refs.length || !entryIds.every(id)) throw new Error();
  return {
    projectId,
    detectionId,
    entryIds,
    reason: "suspected_secret",
    tag: "quarantined",
    revision,
    detectedAt: new Date().toISOString(),
  };
}

export function checkRegister(record: Register) {
  const cases = record.cases ?? [];
  if (
    !id(record.installation) ||
    !Number.isSafeInteger(record.generation) ||
    record.generation < 0 ||
    !Array.isArray(cases) ||
    new Set(cases.map((c) => c.detectionId)).size !== cases.length ||
    record.incident !== (cases.some((c) => !c.clearedAt) ? "open" : "clear")
  )
    throw new Error();
  for (const c of cases) {
    if (
      !id(c.detectionId) ||
      !id(c.revision) ||
      !id(c.projectId) ||
      c.reason !== "suspected_secret" ||
      c.tag !==
        (c.clearedAt ? "cleared_false_positive" : c.rotationEvidenceDigest ? "rotated_verified" : "quarantined") ||
      !formats["date-time"](c.detectedAt) ||
      !Array.isArray(c.entryIds) ||
      !c.entryIds.every(id) ||
      (c.rotationEvidenceDigest !== undefined && !validateDigest(c.rotationEvidenceDigest)) ||
      (c.clearedAt !== undefined && (!formats["date-time"](c.clearedAt) || c.rotationEvidenceDigest))
    )
      throw new Error();
  }
  return cases;
}

export function question(record: Register, words: string[]) {
  const yes = words.at(-1) === "--yes";
  const args = yes ? words.slice(0, -1) : words;
  const [action, detectionId, target, reference] = args;
  const current = checkRegister(record).find((c) => c.detectionId === detectionId && !c.clearedAt);
  if (!current) throw new Error();
  const { entryIds, rotationEvidenceDigest } = current;
  let description: string;
  let rotation: string | undefined;
  if (action === "false-positive" && args.length === 2 && !rotationEvidenceDigest) {
    description = "Clear this false positive";
  } else if (
    action === "rotation" &&
    args.length === 4 &&
    !rotationEvidenceDigest &&
    target &&
    formats["date-time"](target) &&
    Date.parse(target) <= Date.now() &&
    id(reference)
  ) {
    rotation = digest([target, reference]);
    description = `Confirm revocation at the issuer on ${target} (reference ${reference})`;
  } else if (
    action === "confirm" &&
    args.length === 3 &&
    rotationEvidenceDigest &&
    target &&
    (entryIds.length ? entryIds.includes(target) : target === "empty")
  ) {
    description = `Confirm ${target === "empty" ? "no affected entries" : `removal of entry ${target}`} for rotation ${rotationEvidenceDigest}`;
  } else throw new Error();
  const scope = digest(["incident", record.installation, record.generation, current, words]);
  return { current, scope, description, rotation, yes, removal: action === "confirm" };
}
