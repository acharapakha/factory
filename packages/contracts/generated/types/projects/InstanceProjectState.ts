/**
 * Current state of a project or a request to add it.
 */
export type InstanceProjectState =
  "checking" | "setting_up" | "starting" | "ready" | "down" | "paused" | "refused" | "archived" | (string & {});
