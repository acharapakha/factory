import { runWorkers } from "@acharapakha/factory-platform/temporal";
import { hostRegistrations, parseHostSettings, parseRunnerConfig } from "./bindings/runner.ts";
import { NoAgent } from "./bindings/session.ts";

try {
  const config = parseRunnerConfig(process.env);
  const settings = parseHostSettings(process.env);
  const report = (line: string) => process.stderr.write(`${line}\n`);
  const registrations = await hostRegistrations(config, settings, report);
  const served = registrations.map(({ projectId }) => projectId);
  await runWorkers(config.temporalAddress, { namespaceMode: config.namespaceMode, registrations }, () =>
    process.stdout.write(`Runner ready for ${served.join(", ")} on host ${config.hostId}\n`),
  );
} catch (error) {
  process.stderr.write(`Runner stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  // Not by exit code alone: a session's listener, or a worker whose server is gone, would keep the process alive.
  process.exit(error instanceof NoAgent ? 75 : 1);
}
