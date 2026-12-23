import { runWorkers } from "@acharapakha/factory-platform/temporal";
import { calledActivities, hostActivities } from "./bindings/activities.ts";
import { hostRegistrations, parseRunnerConfig } from "./bindings/runner.ts";

try {
  const config = parseRunnerConfig(process.env);
  await runWorkers(
    config.temporalAddress,
    { namespaceMode: config.namespaceMode, registrations: hostRegistrations(config, hostActivities, calledActivities) },
    () => process.stdout.write(`Runner ready for ${config.projectIds.join(", ")} on host ${config.hostId}\n`),
  );
} catch (error) {
  process.stderr.write(`Runner stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
