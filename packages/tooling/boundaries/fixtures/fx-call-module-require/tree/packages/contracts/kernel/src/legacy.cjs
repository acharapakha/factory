// module.require loads the SDK as require does.
const opts = { startToCloseTimeout: "1 minute" };
module.exports = { activities: module.require("@temporalio/workflow").proxyActivities(opts) };
