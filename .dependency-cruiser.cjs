// Check C3's rules, for running dependency-cruiser by hand from the repo root:
//   packages/tooling-boundaries/node_modules/.bin/depcruise --config .dependency-cruiser.cjs packages
// The rules are built from the charters each time, as check C3 builds them; edit the charters, never this.
// dependency-cruiser awaits the exported promise.
module.exports = import("./packages/tooling-boundaries/src/index.ts").then(({ depcruiseRules }) =>
  depcruiseRules(__dirname),
);
