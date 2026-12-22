const key = "debug";

export function bundlerOptions(key: string): Record<string, unknown> {
  return { workflowsPath: "./workflows", [key]: ["net"] };
}
