import { runWorkers } from "@acharapakha/factory-platform/temporal";
import { hostRegistrations, parseHostSettings, parseRunnerConfig } from "./bindings/runner.ts";
import { NoAgent, openSessionHost } from "./bindings/session.ts";

try {
  const config = parseRunnerConfig(process.env);
  const [projectId, second] = config.projectIds;
  if (!projectId || second) throw new Error("The runner serves exactly one project. Name one in FACTORY_PROJECTS");
  const report = (line: string) => process.stderr.write(`${line}\n`);
  const activities = await openSessionHost(parseHostSettings(process.env), projectId, config.hostId, report);
  await runWorkers(
    config.temporalAddress,
    { namespaceMode: config.namespaceMode, registrations: hostRegistrations(config, activities) },
    () => process.stdout.write(`Runner ready for ${projectId} on host ${config.hostId}\n`),
  );
} catch (error) {
  process.stderr.write(`Runner stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  // Not by exit code alone: a session's listener, or a worker whose server is gone, would keep the process alive.
  process.exit(error instanceof NoAgent ? 75 : 1);
}
