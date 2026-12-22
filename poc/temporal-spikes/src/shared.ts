import { Client, Connection } from "@temporalio/client";
import { DefaultLogger, NativeConnection, Runtime } from "@temporalio/worker";

Runtime.install({ logger: new DefaultLogger("WARN") });

export const address = process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233";
export const namespace = process.env.TEMPORAL_NAMESPACE ?? "default";

export async function connect(): Promise<{ client: Client; native: NativeConnection; close: () => Promise<void> }> {
  const connection = await Connection.connect({ address });
  const native = await NativeConnection.connect({ address });
  const client = new Client({ connection, namespace });
  return {
    client,
    native,
    close: async () => {
      await native.close();
      await connection.close();
    },
  };
}

export const runId = Date.now().toString(36);
