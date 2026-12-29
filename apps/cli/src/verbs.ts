import { admissionVerb } from "./admission.ts";
import { attachVerb } from "./attach.ts";
import { settingsVerb } from "./commands.ts";
import { connectorVerb } from "./connector.ts";
import { guideVerb } from "./guide.ts";
import { commandVerb, createCommands, createRegistry } from "./index.ts";
import { ownVerb } from "./own.ts";
import { projectVerb } from "./project.ts";
import { queueVerb } from "./queue.ts";
import { spendVerb } from "./spend-verb.ts";
import { terminalVerbs } from "./terminal-commands.ts";
import { waitingVerb } from "./waiting.ts";

/** Every verb of the factory, for the command and for the tool server. */
export function factoryRegistry(...options: Parameters<typeof createCommands>) {
  const registry = createRegistry();
  const commands = createCommands(...options);
  const verbs = [guideVerb(), connectorVerb(), commandVerb(commands), projectVerb(commands), admissionVerb(commands)];
  verbs.push(
    ownVerb(commands),
    attachVerb(commands),
    queueVerb(commands),
    waitingVerb(commands),
    spendVerb(commands),
    settingsVerb(commands),
    ...terminalVerbs(commands),
  );
  for (const verb of verbs) registry.add(verb);
  return registry;
}
