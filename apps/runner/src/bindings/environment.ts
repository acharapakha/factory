import { join } from "node:path";
import { buildEnvironment, type dockerRuntime } from "@acharapakha/factory-connectors/container-docker";
import type { contentReaders } from "@acharapakha/factory-features/messaging/activities/host";
import {
  type SessionHostOptions,
  serveEnvironments,
  ticketEnvironment,
} from "@acharapakha/factory-features/session/activities/host";
import { type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import type { HostSettings } from "./runner.ts";

export function projectImages(
  settings: Pick<HostSettings, "image" | "environment" | "dockerSocket">,
  root: string,
  readers: Pick<ReturnType<typeof contentReaders>, "readLaunch">,
  runtime: (image: string) => ReturnType<typeof dockerRuntime>,
  report: (line: string) => void,
) {
  const reported = new Set<string>();
  async function selected(itemId: string) {
    const pin = await ticketEnvironment(root, itemId);
    // Admission requires a pin for new work. Items already open when the project opted in have none.
    if (!pin && settings.environment && !reported.has(itemId)) {
      reported.add(itemId);
      report(`Item ${itemId} has no environment pin. Using the factory base image ${settings.image}.`);
    }
    return pin;
  }
  const readLaunch: SessionHostOptions["readLaunch"] = async (receipt) => {
    const launch = await readers.readLaunch(receipt);
    const pin = await selected(launch.itemId);
    if (!pin) return launch;
    const containers = runtime(pin.image);
    if (!containers.ok) throw new Error("Cannot approve the ticket image.");
    return { ...launch, environment: { image: pin.image, brief: pin.brief, containers: containers.value } };
  };
  return {
    readLaunch,
    async image(itemId: string) {
      return (await selected(itemId))?.image ?? settings.image;
    },
    async serve(host: SessionHostOptions, scanner: Scanner, key: string, opening: AsyncDisposableStack) {
      if (!settings.environment) return;
      const { commands, run: _, ...choice } = settings.environment;
      async function clean(text: string, ...tokens: string[]) {
        const bytes = Buffer.from(text);
        const exact = scanExact(bytes, [
          key,
          ...tokens,
          ...host.accountEmails.map((asciiCaseInsensitive) => ({ asciiCaseInsensitive })),
        ]);
        const scanned = await scanner.scan(bytes);
        return exact.ok && !exact.value.length && scanned.ok && !scanned.value.length;
      }
      const text = [choice.instructions, ...Object.values(commands ?? {})].filter(Boolean).join("\n");
      if (text && !(await clean(text).catch(() => false))) {
        report("Take the secret out of the environment block of the project file and restart the runner.");
        opening.use(await serveEnvironments(host, false));
        return;
      }
      const lines = Object.entries(commands ?? {}).map(([name, value]) => `${name}: ${value}`);
      const brief = lines.length ? ["The project file gives these commands.", ...lines].join("\n") : "";
      if (!Object.keys(choice).length) {
        opening.use(await serveEnvironments(host, brief));
        return;
      }
      if (!host.proxy || !("containerId" in host.proxy))
        throw new Error("Set up the sandbox proxy to build a project environment.");
      opening.use(
        await serveEnvironments(host, brief, async (input) => {
          const result = await buildEnvironment({
            ...input,
            choice,
            base: settings.image,
            cache: join(root, "images"),
            host: {
              DOCKER_HOST: `unix://${settings.dockerSocket}`,
              ...(process.env.PATH && { PATH: process.env.PATH }),
            },
          });
          // Even the builder's sentence can quote a project field. Keep the log bounded and single-line.
          async function log(messages: string[]) {
            if (!messages.length) return;
            const output = messages.map((line) => line.slice(-2048)).join("\n");
            host.progress(
              (await clean(output, new URL(input.network.env.HTTPS_PROXY).username))
                ? `Project build output ${JSON.stringify(output).replace(/[\p{Bidi_Control}\u2028\u2029]/gu, "")}`
                : "Project build output withheld by the secret check.",
            );
          }
          if ("image" in result) {
            await log(result.notes);
            return result.image;
          }
          await log([result.sentence]);
          await log(result.lines);
          return undefined;
        }),
      );
    },
  };
}
