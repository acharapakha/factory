const pick = (): string => process.argv[2] ?? "debug";

export const bundlerOptions = { workflowsPath: "./workflows", [pick()]: ["net"] };
