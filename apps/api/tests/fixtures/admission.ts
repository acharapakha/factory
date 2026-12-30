import { profileCheck } from "@acharapakha/factory-features/session/api";
import { aRelease } from "@acharapakha/factory-testkit";
import type { AutomaticStorage } from "../../src/bindings/intake.ts";
import { itemSource } from "./items-service.ts";
export async function admission(
  active = true,
  refusals: Record<string, string> = {},
  failed: string[] = [],
  missing: string[] = [],
) {
  const source = await itemSource("demo");
  const { project, shippedPacks } = source;
  const { projectId } = project;
  const profiles = ["profile-1", "writer", "backup", "other", "split"];
  const provider = (id: string) => (id === "profile-1" ? "claude" : "codex");
  const release = aRelease({ profiles: profiles.filter((id) => !missing.includes(id)) });
  for (const pack of shippedPacks) {
    const component = release.manifest.components.find((c) => c.family === pack.packId);
    if (!component) throw new Error(pack.packId);
    component.digest = pack.digest;
  }
  const checks = new Set(
    release.manifest.profiles.flatMap((pin) => {
      pin.provider = provider(pin.profileId);
      return failed.includes(pin.profileId)
        ? []
        : [
            profileCheck(pin.profileId, {
              provider: pin.provider,
              adapterVersion: pin.adapter.version,
              configDigest: pin.adapter.digest,
              cliVersion: pin.cli.version,
              cliDigest: pin.cli.digest,
            }),
          ];
    }),
  );
  const tried: string[] = [];
  const submitted: string[] = [];
  let accepted: unknown;
  const storage: AutomaticStorage = {
    isProjectActive: async () => active,
    readRuntimeRelease: async () => ({ ...release, revoked: false }),
    readTrackerVersion: async () => 7,
    readCapacityPools: async (_, id) => {
      const pool = {
        provider: provider(id),
        providerAccountRef: id === "profile-1" ? "host-login" : id === "other" ? "other-login" : "shared-login",
      };
      return id === "unknown" ? [] : id === "split" ? [pool, pool] : [pool];
    },
    submit: async (_, { account, build, source }) => {
      submitted.push(source.ticket.identifier);
      const name = `${account.provider}:${account.providerAccountRef}`;
      tried.push(name);
      const reason = refusals[name];
      if (reason) return { variant: "refused", reason };
      const start = build(1);
      if (!start.ok) return { variant: "refused", reason: start.error };
      accepted = source.workType === "retro" ? { ...account, objective: source.ticket.objective.text } : account;
      return {
        variant: "applied",
        resultingRef: {
          projectId,
          id: "item",
          kind: "item",
          schemaId: "item",
          labels: source.ticket.objective.labels,
          provenanceRef: "source",
        },
      };
    },
  };
  return { source, checks, release, storage, tried, submitted, profiles, provider, accepted: () => accepted };
}
