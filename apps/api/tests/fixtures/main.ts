import { main } from "../../src/bindings/start.ts";

export async function runMain(env: NodeJS.ProcessEnv = {}, args: string[] = []) {
  let stdout = "";
  let stderr = "";
  let stop: (() => void) | undefined;
  const status = await main(
    args,
    { FACTORY_API_PORT: "0", ...env },
    {
      out: (text) => {
        stdout += text;
      },
      err: (text) => {
        stderr += text;
      },
      terminal: {
        isTTY: false,
        write() {
          throw new Error("Unexpected terminal output");
        },
        async readHidden() {
          throw new Error("Unexpected terminal prompt");
        },
      },
      onSignal: (_, handler) => {
        stop = handler;
      },
    },
  );
  return { status, stdout, stderr, stop };
}
