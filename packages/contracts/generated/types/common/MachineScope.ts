import type { Id } from "../common/Id.ts";

/**
 * The scope of a machine operation. It never permits unscoped resolution of project content; content without a project belongs to the reserved _instance tenant.
 */
export interface MachineScope {
  instanceId: Id;
  machineId?: Id;
}
