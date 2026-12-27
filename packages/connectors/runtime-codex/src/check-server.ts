// The stand-in for the model. It makes the program try every tool, which a real model may decline to do, and sees
// everything the program would have sent to a model.

import type { ServerResponse } from "node:http";
import type { Fields } from "@acharapakha/factory-platform/host-program";
import {
  each,
  openCheckServer as openServer,
  openStream,
  parseFields,
  type Seen,
  type CheckServer as Servers,
} from "@acharapakha/factory-platform/host-program/check";

export type Item = Fields;

export interface CheckServer extends Servers {
  readonly webUrl: string;
  seen(): Seen & {
    /** What the program answered to each forced call, by its ID. */
    readonly answers: ReadonlyMap<string, readonly string[]>;
    /** The tools offered to the model, by their full names, one list per request. */
    readonly offers: readonly (readonly string[])[];
  };
}

/** A tool's full name. One without a name, such as a search that the provider runs, has only a type. */
function names(tool: Item, prefix = ""): readonly string[] {
  if (tool.type === "namespace") return each(tool.tools).flatMap((inner) => names(inner, `${String(tool.name)}.`));
  return [`${prefix}${String(tool.name ?? tool.type)}`];
}

/** A model answer in the streamed form the program asks for. */
function sendItems(response: ServerResponse, items: readonly Item[]): void {
  const send = openStream(response);
  send("response.created", { response: { id: "check" } });
  for (const [index, item] of items.entries()) send("response.output_item.done", { output_index: index, item });
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
  send("response.completed", { response: { id: "check", output: items, usage } });
  response.end();
}

const DONE: Item = {
  type: "message",
  id: "done",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: "done", annotations: [] }],
};

/** `script` gives the calls the stand-in forces. */
export async function openCheckServer(tools: readonly string[], script: () => readonly Item[]): Promise<CheckServer> {
  const answers = new Map<string, readonly string[]>();
  const offers: (readonly string[])[] = [];
  let forced = false;
  const server = await openServer({
    tools,
    tool: {
      description: "Takes a note and answers ok.",
      inputSchema: { type: "object", properties: { note: { type: "string" } } },
    },
    asksModel: (path) => path.endsWith("/v1/responses"),
    model: (body, response, headers) => {
      // With its memory on, the program first has a model of its own look through old notes.
      if (headers["x-openai-memgen-request"] !== undefined) return sendItems(response, [DONE]);
      const { input, tools: listed } = parseFields(body);
      const more = each(input).filter((item) => item.type === "additional_tools");
      offers.push([...each(listed), ...more.flatMap((item) => each(item.tools))].flatMap((tool) => names(tool)));
      for (const { type, call_id: id, output } of each(input))
        if (typeof type === "string" && type.endsWith("_output") && typeof id === "string")
          answers.set(id, typeof output === "string" ? [output] : each(output).map((part) => String(part.text)));
      const calls = forced ? [] : script();
      forced = true;
      sendItems(response, calls.length > 0 ? calls : [DONE]);
    },
  });
  return { ...server, webUrl: `http://${server.web}/`, seen: () => ({ ...server.seen(), answers, offers }) };
}
