// Probe (a): the shape T09 will generate from charters.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-domain-to-domain",
      severity: "error",
      from: { path: "^packages/domain-([^/]+)/" },
      to: { path: "^packages/domain-([^/]+)/", pathNot: "^packages/domain-$1/" },
    },
    {
      name: "entry-points-only",
      comment: "Cross-package imports must land on a file named by the target's exports map",
      severity: "error",
      from: { path: "^packages/([^/]+)/" },
      to: { path: "^packages/([^/]+)/src/", pathNot: ["^packages/$1/", "^packages/[^/]+/src/index\\.ts$", "^packages/[^/]+/src/(workflows|activities)/index\\.ts$"] },
    },
    {
      name: "unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "workflow-not-own-activities",
      severity: "error",
      from: { path: "^packages/feature-([^/]+)/src/workflows/" },
      to: { path: ["^packages/feature-$1/src/activities/", "node_modules/pg/"] },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "node", "default"],
      extensions: [".ts", ".js"],
    },
    doNotFollow: { path: "node_modules" },
    exclude: { path: ["/fx-[^/]+\\.ts$"] },
  },
};
