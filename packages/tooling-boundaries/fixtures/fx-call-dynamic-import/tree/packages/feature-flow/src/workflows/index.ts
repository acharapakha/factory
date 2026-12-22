// Loaded at run time, the generated functions are called where their names are not checked.
export async function flow(name: string, at: number): Promise<unknown> {
  const calls = await import("./generated/calls.ts");
  return calls.callActivity(name as "flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
