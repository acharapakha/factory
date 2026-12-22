// Only the checker's own bundle.ts is exempt, not a file whose name starts like it.
export const bundlerOptions = { ignoreModules: ["net"] };
