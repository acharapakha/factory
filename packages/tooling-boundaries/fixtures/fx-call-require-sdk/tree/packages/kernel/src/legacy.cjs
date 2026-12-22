// CommonJS reaches the SDK too.
const workflow = require("@temporalio/workflow");

module.exports = { start: workflow.startChild };
