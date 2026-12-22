import type { CommandId } from "../common/CommandId.ts";
import type { HookSpec } from "../resources/HookSpec.ts";

/**
 * Input to the administrator-only resource_register MCP tool: dynamically register a project-owned resource with its capacity, non-secret attributes, provider connector and registered hook specifications.
 */
export interface ResourceRegisterInput {
  commandId: CommandId;
  name: string;
  kind: string;
  capacity: number;
  /**
   * Bounded non-secret resource attributes; authority field names are excluded.
   */
  attributes: Readonly<Record<string, string>>;
  providerConnector: string;
  hooks: {
    setup?: HookSpec;
    reset: HookSpec;
    healthCheck?: HookSpec;
    teardown?: HookSpec;
  };
  defaultTtlMs?: number;
  maxTtlMs?: number;
  healthCheckIntervalMs?: number;
}
