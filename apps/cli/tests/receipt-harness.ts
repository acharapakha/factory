import { commandVerb, createCommands, createRegistry, environmentBinding } from "../src/index.ts";

// Each of the two limits passes when the test names it: once its server has the command and doesn't answer, or once the
// program asks again what came of it. The real time can be over on a slow computer before the program gets that far.
const limits = { requestMs: 1_000, dispositionMs: 250 };
const ends = { request: new AbortController(), disposition: new AbortController() };
const { timeout } = AbortSignal;
AbortSignal.timeout = (ms) => {
  if (ms === limits.requestMs) return ends.request.signal;
  return ms === limits.dispositionMs ? ends.disposition.signal : timeout.call(AbortSignal, ms);
};
process.stdin.once("data", (name) => {
  const end = `${name}` === "request" ? ends.request : ends.disposition;
  end.abort(new DOMException("It took too long", "TimeoutError"));
});
process.stdin.unref();

// A real generated mutation, registered only in this test executable.
const commands = createCommands(environmentBinding, limits);
const registry = createRegistry();
registry.add(commandVerb(commands));
registry.add({
  name: "send",
  summary: "Submit a draft discard for the tests.",
  async run({ args, project }) {
    const [commandId, expectedRevision] = args;
    if (args.length !== 2 || !commandId || !expectedRevision) {
      return { status: "usage", message: "name a command and revision" };
    }
    return commands.submit({
      commandId,
      project,
      operation: "DiscardDraft",
      input: { item: "item-1", draft: "draft-1", expectedRevision },
      send(client, id, input, call) {
        return client.discardDraft(
          input.item,
          input.draft,
          {
            commandId: id,
            schemaId: "urn:factory:human-desk:DiscardDraft:1",
            expectedRevision: input.expectedRevision,
            payload: {},
          },
          call,
        );
      },
    });
  },
});
process.exitCode = await registry.run(process.argv.slice(2), {
  input: process.stdin,
  out: process.stdout,
  err: process.stderr,
});
