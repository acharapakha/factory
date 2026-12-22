// A stand-in for agy's model, for sandbox.test.ts: agy takes real turns with no login and no network
// (its Gemini API-key mode, with a fake key and this server as the base URL). The first request that
// offers `run_command` is answered with one call of it, with the arguments in the first program
// argument; every other request with a text that ends the turn. What agy reports back about the call
// is appended to the file in the second.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const [args = "{}", results = "/dev/null"] = process.argv.slice(2);
let called = false;

createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const { contents = [], tools = [] } = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const result = contents.at(-1)?.parts?.find((part) => part.functionResponse)?.functionResponse;
  if (result) appendFileSync(results, `${JSON.stringify(result.response)}\n`);
  const offered = tools.some((tool) => tool.functionDeclarations?.some(({ name }) => name === "run_command"));
  const call = offered && !called;
  if (call) called = true;
  const part = call ? { functionCall: { name: "run_command", args: JSON.parse(args) } } : { text: "done" };
  const reply = JSON.stringify({
    candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  });
  const stream = request.url?.includes(":streamGenerateContent") ?? false;
  response.writeHead(200, { "content-type": stream ? "text/event-stream" : "application/json" });
  response.end(stream ? `data: ${reply}\n\n` : reply);
}).listen(8099, "127.0.0.1", () => process.stdout.write("ready\n"));
