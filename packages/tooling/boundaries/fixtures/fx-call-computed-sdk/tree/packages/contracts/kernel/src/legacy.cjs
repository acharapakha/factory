// The SDK's name built from constants, which the bundler folds back together.
const opts = { startToCloseTimeout: "1 minute" };
module.exports = { activities: require("@temporalio/" + "workflow").proxyActivities(opts) };
