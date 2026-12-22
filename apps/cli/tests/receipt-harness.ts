import { commandVerb, createCommands, createRegistry, environmentBinding } from "../src/index.ts";

// A real generated mutation, registered only in this test executable.
const commands = createCommands(environmentBinding, { requestMs: 1_000, dispositionMs: 250 });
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
