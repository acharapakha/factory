import type { WorkSourceConnector } from "@acharapakha/factory-ports/work-source";

// The health result reveals only whether the connector could read its own credential.
export const connector = {
  id: "connector-private",
  title: "Private",
  open({ secret }: Parameters<WorkSourceConnector["open"]>[0]) {
    return {
      async health() {
        if ((await secret("token")) !== "private-login") throw new Error("Wrong credential");
        await secret("../other/token").then(
          () => {
            throw new Error("Crossed the connector boundary");
          },
          (error: unknown) => {
            if (!(error instanceof Error && error.message.includes("invalid secret name"))) throw error;
          },
        );
        return { status: "ok" };
      },
    };
  },
};
