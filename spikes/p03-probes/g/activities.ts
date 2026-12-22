import type { Client } from "@temporalio/client";

export function makeActivities(client: Client) {
  return {
    async updateOther(targetId: string, n: number): Promise<number> {
      return client.workflow.getHandle(targetId).executeUpdate<number, [number]>("bump", { args: [n] });
    },
  };
}
export type Activities = ReturnType<typeof makeActivities>;
