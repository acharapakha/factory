import { runWorkers } from "@acharapakha/factory-platform/temporal";
import { calledActivities, controlActivities } from "./bindings/activities.ts";
import { controlRegistrations, parseWorkerConfig } from "./bindings/worker.ts";

try {
  const config = parseWorkerConfig(process.env);
  await runWorkers(
    config.temporalAddress,
    {
      namespaceMode: config.namespaceMode,
      registrations: await controlRegistrations(config, controlActivities, calledActivities),
    },
    () => process.stdout.write(`Worker ready for ${config.projectIds.join(", ")}\n`),
  );
} catch (error) {
  process.stderr.write(`Worker stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
