import { admissionVerb } from "./admission.ts";
import { askVerb } from "./ask.ts";
import { attachVerb } from "./attach.ts";
import { commandVerb, createCommands, newVersionVerb, settingsVerb } from "./commands.ts";
import { connectorVerb, type RunSuite } from "./connector.ts";
import { guideVerb } from "./guide.ts";
import { ownVerb } from "./own.ts";
import { projectVerb } from "./project.ts";
import { queueVerb } from "./queue.ts";
import { emptyRegistry, type Registry } from "./registry.ts";
import { spendVerb } from "./spend-verb.ts";
import { type OfflineTakeover, terminalVerbs } from "./terminal-commands.ts";
import { waitingVerb } from "./waiting.ts";

export type FactoryOptions = NonNullable<Parameters<typeof createCommands>[1]> & {
  runSuite?: RunSuite;
  offlineTakeover?: OfflineTakeover | undefined;
  spawnViewer?: Parameters<typeof attachVerb>[1];
};

/** Every verb of the factory, for the command and for the tool server. */
export function factoryRegistry(
  binding: Parameters<typeof createCommands>[0],
  options: FactoryOptions = {},
  registry: Registry = emptyRegistry(options.env),
) {
  const commands = createCommands(binding, options);
  const verbs = [
    guideVerb(),
    connectorVerb(options.env, options.runSuite),
    commandVerb(commands),
    newVersionVerb(commands),
    projectVerb(commands),
    admissionVerb(commands),
  ];
  verbs.push(
    ownVerb(commands),
    attachVerb(commands, options.spawnViewer),
    queueVerb(commands),
    waitingVerb(commands),
    spendVerb(commands),
    askVerb((signal) =>
      createCommands(binding, {
        ...options,
        signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal,
      }),
    ),
    settingsVerb(commands),
    ...terminalVerbs(commands, options.offlineTakeover),
  );
  for (const verb of verbs) registry.add(verb);
  return registry;
}
