// The bundler resolves both branches, so the SDK is in the bundle either way.
const flag = process.env.REAL === "1";
module.exports = { workflow: require(flag ? "@temporalio/workflow" : "./mock.cjs") };
