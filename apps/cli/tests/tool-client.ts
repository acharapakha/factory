import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createRegistry } from "../src/index.ts";
import { clock } from "./cli-fixture.ts";
export async function connectTools(
  env: NodeJS.ProcessEnv,
  suite?: NonNullable<Parameters<typeof createRegistry>[1]>["runSuite"],
) {
  const client = new Client({ name: "test", version: "1.0.0" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await createRegistry(env, { ...(suite && { runSuite: suite }), clock: clock() }).connect(remote);
  await client.connect(local);
  return client;
}
export async function toolClient(
  env: NodeJS.ProcessEnv,
  suite?: NonNullable<Parameters<typeof createRegistry>[1]>["runSuite"],
) {
  const client = await connectTools(env, suite);
  return {
    close: () => client.close(),
    async call(name: string, input: Record<string, unknown> = {}) {
      const { content, isError } = await client.callTool({ name: `factory_${name}`, arguments: input });
      const [part] = content;
      if (part?.type !== "text") throw new Error("The tool gave no text");
      return { isError: isError === true, json: JSON.parse(part.text) };
    },
  };
}
