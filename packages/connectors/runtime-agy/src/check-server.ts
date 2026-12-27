// The stand-in for the model. It makes the program try every tool, which a real model may decline to do, and sees
// everything the program would have sent to a model.

import type { ServerResponse } from "node:http";
import type { Fields } from "@acharapakha/factory-platform/host-program";
import {
  each,
  openCheckServer as openServer,
  parseFields,
  type Seen,
  type CheckServer as Servers,
} from "@acharapakha/factory-platform/host-program/check";

/** A key of nobody. With it the program talks to the stand-in and looks for no login. */
export const NO_KEY = "no-key-this-is-a-check";

export interface Call {
  readonly name: string;
  readonly args: Fields;
}

export interface CheckServer extends Servers {
  seen(): Seen & {
    /** What the program answered to the forced calls, in their order. */
    readonly answers: readonly string[];
    /** The tools offered to the model, one list per request. */
    readonly offers: readonly (readonly string[])[];
  };
}

/** A model answer in the streamed form the program asks for. */
function sendParts(response: ServerResponse, parts: readonly object[]): void {
  const usageMetadata = { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 };
  const candidates = [{ index: 0, content: { role: "model", parts }, finishReason: "STOP" }];
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ candidates, usageMetadata })}\n\n`);
}

/** An answer has one text, under a name that says whether the call failed. */
const said = (answer: unknown): string => {
  const { error, output } = (answer ?? {}) as Fields;
  return typeof error === "string" ? error : `output: ${String(output)}`;
};

/** `script` gives the calls the stand-in forces. */
export async function openCheckServer(tools: readonly string[], script: () => readonly Call[]): Promise<CheckServer> {
  let answers: readonly string[] = [];
  const offers: (readonly string[])[] = [];
  let stranger = false;
  const server = await openServer({
    tools,
    tool: {
      description: "Takes a note and answers ok.",
      inputSchema: { type: "object", properties: { note: { type: "string" } } },
    },
    asksModel: (path) => path.includes(":streamGenerateContent"),
    model: (body, response, headers) => {
      // Another key would be somebody's login. Its value is only compared.
      stranger ||= headers["x-goog-api-key"] !== NO_KEY;
      const { contents, tools: offered } = parseFields(body);
      offers.push(each(offered).flatMap((group) => each(group.functionDeclarations).map(({ name }) => String(name))));
      const parts = each(contents).flatMap((content) => each(content.parts));
      answers = parts.flatMap(({ functionResponse }) =>
        functionResponse === undefined ? [] : [said((functionResponse as Fields).response)],
      );
      const calls = offers.length > 1 || stranger ? [] : script();
      sendParts(response, calls.length > 0 ? calls.map((functionCall) => ({ functionCall })) : [{ text: "done" }]);
    },
  });
  return {
    ...server,
    seen: () => {
      const seen = server.seen();
      return { ...seen, login: seen.login || stranger, answers, offers };
    },
  };
}
