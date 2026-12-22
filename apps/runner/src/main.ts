import { runWorkers } from "@acharapakha/factory-platform/temporal";
import { hostActivities } from "./bindings/activities.ts";
import { hostRegistrations, parseRunnerConfig } from "./bindings/runner.ts";

try {
  const config = parseRunnerConfig(process.env);
  await runWorkers(config.temporalAddress, {
    namespaceMode: config.namespaceMode,
    registrations: hostRegistrations(config, hostActivities),
  });
} catch (error) {
  process.stderr.write(`Runner stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
