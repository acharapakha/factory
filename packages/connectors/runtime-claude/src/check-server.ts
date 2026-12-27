// The stand-in for the model. It makes the program try every tool, which a real model may decline to do, and sees
// everything the program would have sent to a model.

import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import {
  each,
  openCheckServer as openServer,
  openStream,
  parseFields,
  type Seen,
  type CheckServer as Servers,
} from "@acharapakha/factory-platform/host-program/check";

export interface ForcedCall {
  readonly id: string;
  readonly tool: string;
  readonly input: Readonly<Record<string, string>>;
}

export interface ForcedAnswer {
  readonly id: string;
  readonly text: string;
}

export interface CheckServer extends Servers {
  /** Makes the stand-in force its script on the next request. */
  arm(): void;
  seen(): Seen & {
    readonly answers: readonly ForcedAnswer[];
    /** The tools each start offered to the model, one list per request that offered any. */
    readonly offers: readonly { readonly round: number; readonly tools: readonly string[] }[];
  };
}

/** A model answer in the streamed form the program asks for. */
function sendMessage(response: ServerResponse, model: unknown, calls: readonly ForcedCall[]): void {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const id = `msg_${randomUUID()}`;
  const send = openStream(response);
  send("message_start", {
    message: {
      id,
      type: "message",
      role: "assistant",
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    },
  });
  const blocks = calls.length
    ? calls.map((call) => ({
        start: { type: "tool_use", id: call.id, name: call.tool, input: {} },
        delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) },
      }))
    : [{ start: { type: "text", text: "" }, delta: { type: "text_delta", text: "done" } }];
  for (const [index, block] of blocks.entries()) {
    send("content_block_start", { index, content_block: block.start });
    send("content_block_delta", { index, delta: block.delta });
    send("content_block_stop", { index });
  }
  send("message_delta", { delta: { stop_reason: calls.length ? "tool_use" : "end_turn", stop_sequence: null }, usage });
  send("message_stop", {});
  response.end();
}

/** `script` gives the calls the stand-in forces, given the address of the web bait. */
export async function openCheckServer(
  tools: readonly string[],
  script: (webUrl: string, round: number) => readonly ForcedCall[],
): Promise<CheckServer> {
  const answers: ForcedAnswer[] = [];
  const offers: { readonly round: number; readonly tools: readonly string[] }[] = [];
  let round = -1;
  let armed = false;
  const server = await openServer({
    tools,
    tool: { description: "Does nothing and answers ok.", inputSchema: { type: "object", properties: {} } },
    asksModel: (path) => path.startsWith("/v1/messages?"),
    model: (body, response) => {
      const { messages, tools: offered, model: name } = parseFields(body);
      if (each(offered).length > 0) offers.push({ round, tools: each(offered).map((tool) => String(tool.name)) });
      const results = each(messages)
        .flatMap((message) => each(message.content))
        .filter((block) => block.type === "tool_result");
      answers.splice(0, answers.length);
      for (const { tool_use_id: id, content } of results)
        if (typeof id === "string")
          answers.push({ id, text: typeof content === "string" ? content : JSON.stringify(content) });
      // The web tool insists on TLS, which this address doesn't speak. The connection alone is seen.
      const calls = armed ? script(`https://${server.web}/`, round) : [];
      armed = false;
      sendMessage(response, name, calls);
    },
  });
  return {
    ...server,
    arm: () => {
      round += 1;
      armed = true;
    },
    seen: () => ({ ...server.seen(), answers, offers }),
  };
}
