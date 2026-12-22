import calls = require("./generated/calls.ts");

// A CommonJS-style import of the generated module, called with a name from input.
export async function flow(input: string, at: number): Promise<unknown> {
  return calls.callActivity(input as "flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
