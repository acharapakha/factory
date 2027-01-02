import { join } from "node:path";
import {
  buildEnvironment,
  type DockerCommand,
  type dockerRuntime,
} from "@acharapakha/factory-connectors/container-docker";
import { branchRevision } from "@acharapakha/factory-connectors/workspace-clone";
import type { contentReaders } from "@acharapakha/factory-features/messaging/activities/host";
import { environmentRevision } from "@acharapakha/factory-features/projects/activities/host";
import {
  Refusal,
  type SessionHostOptions,
  serveEnvironments,
  ticketEnvironment,
} from "@acharapakha/factory-features/session/activities/host";
import { type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { isHostName, savedEnvironment } from "./network.ts";
import type { Places } from "./places.ts";
import type { HostSettings } from "./runner.ts";
import { projectSetup } from "./setup.ts";

// The proxy logs refusals across projects without the run. Only use this build's own URLs and grant.
function hostAdvice(lines: string[], allowed: readonly string[]) {
  const missing = new Set<string>();
  for (const line of lines.toReversed()) {
    for (const [address] of line.matchAll(/\bhttps:\/\/[^\s"'<>]+/gi)) {
      const url = URL.parse(address);
      if (!url || url.port || url.username || url.password || !isHostName(url.hostname)) continue;
      if (!allowed.includes(url.hostname)) missing.add(url.hostname);
      if (missing.size === 3) break;
    }
    if (missing.size === 3) break;
  }
  return Array.from(
    missing,
    (name) =>
      `${name} is not allowed. If trusted, the owner can use this line in the project file: allowedHosts: [${[...allowed, name].join(", ")}]`,
  );
}

// Keep room for twenty lines, the instruction and owner guidance in a single HTTP header.
function bounded(line: string) {
  const bytes = Buffer.from(line.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ""));
  if (bytes.length <= 384) return bytes.toString();
  return line.startsWith("Failed step") ? `${bytes.subarray(0, 380)}…` : `…${bytes.subarray(-380)}`;
}

function commandBrief(heading: string, commands: Readonly<Record<string, string>>) {
  const lines = Object.entries(commands).map(([name, value]) => `${name}: ${value}`);
  return lines.length ? [heading, ...lines].join("\n") : "";
}

export function projectImages(
  settings: Pick<HostSettings, "image" | "environment" | "dockerSocket" | "proxy">,
  root: string,
  readers: Pick<ReturnType<typeof contentReaders>, "readLaunch">,
  runtime: (image: string) => ReturnType<typeof dockerRuntime>,
  report: (line: string) => void,
  placeOf: Places["of"],
  docker?: DockerCommand,
) {
  const reported = new Set<string>();
  /** Work on this computer runs in no image, so no ticket of such a project has one. */
  const onMachine = settings.environment?.run === "machine";
  /** Its commands, once the project's text has passed the secret check. A container gets them with its pin. */
  let advice = "";
  /** What the host runs on a finished commit. It always comes from the settings. */
  const { build, test } = settings.environment?.commands ?? {};
  const checkCommands = [build, test].filter((command) => command !== undefined);
  let commandsChecked = !checkCommands.length;
  /** The secret check, once the host is there. */
  let clean: ((text: string, ...tokens: string[]) => Promise<boolean>) | undefined;
  async function selected(itemId: string) {
    if (onMachine) return;
    const pin = await ticketEnvironment(root, itemId);
    // Admission requires a pin for new work. Items already open when the project opted in have none.
    if (!pin && settings.environment && !reported.has(itemId)) {
      reported.add(itemId);
      report(`Item ${itemId} has no environment pin. Using the factory base image ${settings.image}.`);
    }
    return pin;
  }
  const readLaunch: SessionHostOptions["readLaunch"] = async (receipt) => {
    // Without them a finished change would look like one of a project that has no such commands.
    const unchecked = () => new Refusal("project_commands_unchecked");
    const launch = await readers.readLaunch(receipt);
    const { place, chosen } = await placeOf(launch.itemId);
    if (chosen?.place === "machine") {
      // The owner confirmed these commands. Those of the file may be others by now.
      const { commands } = chosen;
      const text = Object.values(commands).join("\n");
      if (text && !(await clean?.(text).catch(() => false))) {
        report("The commands that you chose for work on this computer did not pass the secret check. Choose again.");
        throw unchecked();
      }
      const brief = commandBrief("The owner gives these commands.", commands);
      const own = [commands.build, commands.test].filter((command) => command !== undefined);
      return { ...launch, place, ...(brief && { brief }), ...(own.length && { checkCommands: own }) };
    }
    if (!commandsChecked) throw unchecked();
    if (onMachine && chosen)
      return { ...launch, place, ...(advice && { brief: advice }), ...(checkCommands.length && { checkCommands }) };
    const pin = await selected(launch.itemId);
    const checks = checkCommands.length ? { checkCommands } : {};
    if (!pin) return { ...launch, ...(advice && { brief: advice }), ...checks };
    const containers = runtime(pin.image);
    if (!containers.ok) throw new Error("Cannot approve the ticket image.");
    return { ...launch, ...checks, environment: { image: pin.image, brief: pin.brief, containers: containers.value } };
  };
  return {
    readLaunch,
    async image(itemId: string) {
      return (await selected(itemId))?.image ?? settings.image;
    },
    async serve(host: SessionHostOptions, scanner: Scanner, key: string, opening: AsyncDisposableStack) {
      const passes = async (text: string, ...tokens: string[]) => {
        const bytes = Buffer.from(text);
        const exact = scanExact(bytes, [
          key,
          ...tokens,
          ...host.accountEmails.map((asciiCaseInsensitive) => ({ asciiCaseInsensitive })),
        ]);
        const scanned = await scanner.scan(bytes);
        return exact.ok && !exact.value.length && scanned.ok && !scanned.value.length;
      };
      clean = passes;
      // Setup works out the lines of an image.
      const setup = onMachine ? undefined : await projectSetup(host, settings.environment);
      const file = settings.proxy?.projectFile;
      const readSaved = () => (file ? savedEnvironment(file, host.projectId) : undefined);
      const saved = await readSaved()?.catch(() => undefined);
      const repository = saved?.repository;
      const revision = repository && environmentRevision(settings.environment, repository.repoId, repository.baseRef);
      const check =
        repository && revision && saved.revision === revision
          ? {
              revision,
              current: async () => (await readSaved()?.catch(() => undefined))?.revision === revision,
              async target(signal: AbortSignal) {
                const { path } = await host.repository(repository.repoId);
                return {
                  repository: repository.repoId,
                  baseRevision: await branchRevision(path, repository.baseRef, signal),
                };
              },
            }
          : undefined;
      if (file && !check) {
        report("Could not match the saved project environment. Check the project file and restart the project.");
        if (settings.environment) opening.use(await serveEnvironments(host, false));
        return;
      }
      if (!settings.environment) {
        if (check) opening.use(await serveEnvironments(host, "", undefined, check));
        return;
      }
      const { commands, tools, run: _, readable: _named, ...choice } = settings.environment;
      const text = [tools, ...Object.values(choice), ...Object.values(commands ?? {})].filter(Boolean).join("\n");
      if (text && !(await passes(text).catch(() => false))) {
        report("Take the secret out of the environment block of the project file and restart the runner.");
        opening.use(await serveEnvironments(host, false, undefined, check));
        return;
      }
      commandsChecked = true;
      const brief = commandBrief("The project file gives these commands.", commands ?? {});
      if (onMachine) {
        advice = brief;
        opening.use(await serveEnvironments(host, brief, "no-image", check));
        return;
      }
      if (!setup && !Object.keys(choice).length) {
        opening.use(await serveEnvironments(host, brief, undefined, check));
        return;
      }
      opening.use(
        await serveEnvironments(
          host,
          brief,
          async ({ hosts, ...input }) => {
            // Scan before clipping and again after stripping controls and deriving any advice.
            const token = new URL(input.network.env.HTTPS_PROXY).username;
            const safe = (text: string) => passes(text, token).catch(() => false);
            async function log(messages: string[], advice: string[] = []) {
              const raw = messages.join("\n");
              const output = [...advice, ...messages.map(bounded)].join("\n");
              if (!(await safe(raw)) || (output !== raw && !(await safe(output)))) {
                const withheld = "Project build output withheld by the secret check.";
                host.progress(withheld);
                return withheld;
              }
              host.progress(`Project build output ${JSON.stringify(output)}`);
              return output;
            }
            async function build(instructions: string | undefined, signal: AbortSignal) {
              const result = await buildEnvironment(
                {
                  ...input,
                  signal,
                  choice: instructions === undefined ? choice : { ...choice, instructions },
                  base: settings.image,
                  cache: join(root, "images"),
                  host: {
                    DOCKER_HOST: `unix://${settings.dockerSocket}`,
                    ...(process.env.PATH && { PATH: process.env.PATH }),
                  },
                },
                docker,
              );
              if ("image" in result) {
                if (result.notes.length) await log(result.notes);
                return result.image;
              }
              // Cleanup notes can name private cache paths. Keep those local.
              const output = result.lines.filter((line) => !line.startsWith("Remove leftover "));
              const local = result.lines.filter((line) => line.startsWith("Remove leftover "));
              if (local.length) await log(local);
              const step = output.findLastIndex((line) => /^Step \d+\/\d+ : /.test(line));
              const advice = step < 0 || hosts === "any" ? [] : hostAdvice(output.slice(step), hosts);
              if (step >= 0) output[step] = `Failed step — ${output[step]}`;
              return { failure: await log([result.sentence, ...output], advice) };
            }
            return setup
              ? setup({ signal: input.signal, safe, build, recheck: Boolean(check) })
              : build(choice.instructions, input.signal);
          },
          check,
        ),
      );
    },
  };
}
