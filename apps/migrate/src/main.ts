import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { migrationPlan } from "@acharapakha/factory-platform-db/migrate";

/** The only reason that is shown. Every other one could quote a login. */
class OpenTickets extends Error {}

try {
  const store = fileSecretStore({ root: process.env.FACTORY_SECRETS_ROOT ?? "" });
  const outcome = await migrationPlan().run({
    host: process.env.PGHOST ?? "",
    database: process.env.PGDATABASE ?? "",
    port: Number(process.env.PGPORT ?? 5432),
    async password(role) {
      const secret = await store.get(`postgres/${role}`);
      if (!secret.ok) throw new Error("Credential unavailable");
      return secret.value;
    },
  });
  if (typeof outcome === "object")
    throw new OpenTickets(
      `This version changes the database, and only build ${outcome.openTicketsNeed} can end the open tickets. ` +
        `Go back to it (git checkout ${outcome.openTicketsNeed.split("-")[0]}), let them end or cancel them, then update again.`,
    );
  if (outcome !== "ready") throw new Error("Not ready");
} catch (error) {
  process.stderr.write(`Migration stopped.${error instanceof OpenTickets ? ` ${error.message}` : ""}\n`);
  process.exitCode = 1;
}
