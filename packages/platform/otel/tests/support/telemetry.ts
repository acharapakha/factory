import { expect } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import { initTelemetry, type TelemetryConfig, type TelemetryHandle } from "../../src/index.ts";

export const cleanScanner: Scanner = { scan: async () => ok([]) };

export function config(overrides: Partial<TelemetryConfig> = {}): TelemetryConfig {
  return {
    serviceName: "worker",
    servingBuild: "build-1.2.3",
    deploymentEnv: "local",
    captureContent: false,
    traces: { mode: "otlp_http", url: "http://localhost:4318/v1/traces" },
    metrics: { mode: "otlp_http", url: "http://localhost:4318/v1/metrics", intervalMs: 60_000 },
    logs: { mode: "otlp_http", url: "http://localhost:4318/v1/logs" },
    scanner: cleanScanner,
    ...overrides,
  };
}

export function start(overrides: Partial<TelemetryConfig> = {}): TelemetryHandle {
  const result = initTelemetry(config(overrides));
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
}

/** A value made by its contract's own validator, as production code makes it. */
export function checked<T>(guard: (input: unknown) => input is T, input: unknown): T {
  if (!guard(input)) expect.unreachable(`not valid: ${String(input)}`);
  return input;
}

export const PROJECT = checked(validateProjectId, "proj-alpha");
