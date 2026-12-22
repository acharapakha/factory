import { deviceLogins } from "@acharapakha/factory-connector-client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connector-secrets-file";

const logins = deviceLogins(process.env.FACTORY_LOGIN_ROOT ?? "", fileSecretStore);
export const clientAuth = logins.clientAuth;

export async function operator(args: string[]) {
  const [command, verb, device, flag, via] = args;
  if (command === "login") {
    if (verb === "list" && args.length === 2) {
      process.stdout.write(`${JSON.stringify(await logins.list())}\n`);
      return;
    }
    if (verb === "create" && device && (args.length === 3 || (args.length === 5 && flag === "--via"))) {
      const reveal = await logins.create(device, via);
      process.stdout.write(`${reveal()}\n`);
      return;
    }
    if (verb === "revoke" && device && args.length === 3) {
      await logins.revoke(device);
      return;
    }
  }
  throw new Error("Invalid login command");
}
