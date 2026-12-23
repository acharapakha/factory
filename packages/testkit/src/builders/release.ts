import { type ComponentRef, checkRules, validateRuntimeManifest } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";

function component(kind: string, family: string, bytes = family): ComponentRef {
  return {
    kind,
    family,
    version: "1.0.0",
    digest: digest([kind, bytes]),
    sourceRevision: "source",
    provenanceRef: "build",
    contractRefs: [],
  };
}

/** A skill of one file, SKILL.md, under the digest a session host computes for its folder. */
function skill(name: string, text: string): ComponentRef {
  const file = digestBytes(Buffer.from(text)).slice("sha256:".length);
  return { ...component("skill", name), digest: digestBytes(Buffer.from(`${file} - SKILL.md\n`)) };
}

/** A stable release with one or more Claude profiles. `skills` maps each skill to the text of its SKILL.md. */
export function aRelease({
  releaseId = "first",
  image = "image",
  profiles = ["main"],
  skills = {},
  tools = [],
}: {
  releaseId?: string;
  image?: string;
  profiles?: readonly string[];
  skills?: Readonly<Record<string, string>>;
  tools?: readonly string[];
} = {}) {
  const sandboxImage = component("sandbox_image", "sandbox-base", image);
  const adapter = component("adapter", "runtime-claude");
  const cli = component("cli", "claude");
  const skillRefs = Object.entries(skills).map(([name, content]) => skill(name, content));
  const toolRefs = tools.map((name) => component("tool", name));
  const packs = ["core", "ticket"].map((name) => component("work_type_pack", name));
  const manifest: unknown = {
    manifestId: `runtime-${releaseId}`,
    digest: digest([releaseId, image, ...profiles, ...tools, ...Object.entries(skills).flat()]),
    cohort: { variant: "stable" },
    components: [
      component("workflow_build", "worker"),
      ...packs,
      sandboxImage,
      adapter,
      cli,
      ...skillRefs,
      ...toolRefs,
    ],
    skills: skillRefs,
    tools: toolRefs,
    sandboxImage,
    profiles: profiles.map((profileId) => ({
      profileId,
      provider: "claude",
      adapter,
      cli,
      capabilityRef: "capabilities",
      credentialProbeRef: "probe",
    })),
    providerAlternatives: [],
    compatibilityRef: "compatible",
    compatibilityEvidenceRefs: ["proof"],
  };
  if (!validateRuntimeManifest(manifest) || checkRules(manifest).length) throw new Error("Invalid test release");
  return { releaseId, manifest, compatibilityEvidenceRef: "proof", createdAt: "2026-01-01T00:00:00.000Z" };
}
