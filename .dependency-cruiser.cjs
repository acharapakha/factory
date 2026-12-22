// Check C3's rules, for running dependency-cruiser by hand from the repo root:
//   packages/tooling-boundaries/node_modules/.bin/depcruise --config .dependency-cruiser.cjs packages
// The rules are generated from the charters (boundaries generate); edit the charters, never this.
const { options, forbidden } = require("./packages/tooling-boundaries/generated/depcruise.json");

module.exports = { forbidden, options };
