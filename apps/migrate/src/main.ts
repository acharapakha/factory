import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { migrationPlan } from "@acharapakha/factory-platform-db/migrate";

try {
  const store = fileSecretStore({ root: process.env.FACTORY_SECRETS_ROOT ?? "" });
  const outcome = await migrationPlan([]).run({
    host: process.env.PGHOST ?? "",
    database: process.env.PGDATABASE ?? "",
    port: Number(process.env.PGPORT ?? 5432),
    async password(role) {
      const secret = await store.get(`postgres/${role}`);
      if (!secret.ok) throw new Error("Credential unavailable");
      return secret.value;
    },
  });
  if (outcome !== "ready") throw new Error("Not ready");
} catch {
  process.stderr.write("Migration stopped.\n");
  process.exitCode = 1;
}
