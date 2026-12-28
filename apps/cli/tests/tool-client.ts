import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const command = fileURLToPath(new URL("../src/mcp.ts", import.meta.url));

/** The agents' tool as a chat starts it. An answer is the JSON that the chat reads. */
export async function toolClient(env: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command, env }));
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
