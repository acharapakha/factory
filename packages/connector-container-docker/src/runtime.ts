import type { ContainerRuntime } from "@acharapakha/factory-ports/container-runtime";
import { type ContainerOptions, containers } from "./containers.ts";
import { dockerEngine } from "./engine.ts";
import { inventory } from "./inventory.ts";
import { type NetworkOptions, networks } from "./networks.ts";
import { isEngineId } from "./ownership.ts";
import { invalid } from "./profile.ts";
import { dockerProfile } from "./translate.ts";
import { connect, io, type Outcome, ok, record } from "./transport.ts";

export interface DockerRuntimeOptions extends ContainerOptions, NetworkOptions {}

/** The container runtime on a local Docker Engine. Fails if the profile or an option is invalid. */
export function dockerRuntime(input: DockerRuntimeOptions): Outcome<ContainerRuntime> {
  const options = { ...input };
  const translator = dockerProfile(options);
  if (!translator.ok) return translator;
  const { proxyContainerId, keeperReadyTimeoutMs = 5000 } = options;
  if (proxyContainerId !== undefined && !isEngineId(proxyContainerId)) return invalid("proxyContainerId");
  if (!Number.isSafeInteger(keeperReadyTimeoutMs) || keeperReadyTimeoutMs <= 0) return invalid("keeperReadyTimeoutMs");
  const { reapNetwork, ...network } = networks(options);
  const container = containers(options, translator.value);
  return ok({
    capabilities: () => ({
      port: "container-runtime",
      connector: "container-docker",
      isolation: "oci_container",
      isolatedGateway: true,
      selectivePathUnmask: true,
      seccomp: true,
      appArmor: true,
      exec: true,
      resourceContainers: true,
    }),
    health: dockerEngine(options).health,
    async inspectImage(ref) {
      if (typeof ref !== "string" || !/^[\w][\w./:@-]*$/.test(ref)) return invalid("image");
      const connection = await connect(options);
      if (!connection.ok) return connection;
      const result = await connection.value.call("inspectImage", ref, "GET", `/images/${encodeURIComponent(ref)}/json`);
      if (!result.ok) return result;
      const image = result.value;
      if (
        !record(image) ||
        typeof image.Id !== "string" ||
        typeof image.Os !== "string" ||
        typeof image.Architecture !== "string"
      )
        return io("invalid image inspection");
      const digests: unknown[] = Array.isArray(image.RepoDigests) ? image.RepoDigests : [];
      const repoDigests = digests.filter((digest) => typeof digest === "string");
      return ok({ id: image.Id, repoDigests, os: image.Os, architecture: image.Architecture });
    },
    ...network,
    ...container,
    ...inventory(options, {
      container: (id, scope) => container.remove(id, scope, { force: true }),
      network: reapNetwork,
    }),
  });
}
