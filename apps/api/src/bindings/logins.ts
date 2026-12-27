import { deviceLogins, LoginError } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { enrollStepUp, StepUpSetupError, stepUpError } from "./step-up.ts";

export const logins = deviceLogins(process.env.FACTORY_LOGIN_ROOT ?? "", fileSecretStore);
export const clientAuth = logins.clientAuth;

const messages: Record<LoginError["code"], string> = {
  locked:
    "Login store locked by another command. Remove the .writer folder in FACTORY_LOGIN_ROOT only if no login command is running.",
  folder: "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.",
  none: "No login exists yet. Create one with: login create <device>",
  store: "Login store is damaged or missing.",
  clock: "Cannot issue a login. Check the system clock.",
  name: "Invalid login name.",
  unknown: "Unknown device.",
  via: "Cannot change --via on renewal.",
  channel: "Invalid login channel.",
  changed: "Cannot change --channel on renewal.",
  chats: "Cannot change --chats on renewal.",
};

class InvalidCommand extends Error {}
class OwnerOnly extends Error {}
class NoValidLogin extends Error {}

export function operatorError(error: unknown) {
  if (error instanceof InvalidCommand) return "Invalid login command.";
  if (error instanceof OwnerOnly) return "Only the owner can do this. Set FACTORY_TOKEN to the owner's own login.";
  if (error instanceof NoValidLogin)
    return "FACTORY_TOKEN holds no valid login. If you are the owner, run: unset FACTORY_TOKEN. Then make a new login with: login create <device>";
  if (error instanceof LoginError) return messages[error.code];
  if (error instanceof StepUpSetupError) return stepUpError(error);
  return "Login command failed.";
}

/**
 * Keeps a program from making itself another login with the token it was given, also once that has ended. A login for chats is made in the owner's
 * name, so that one needs the owner's own token. Whoever can write the login folder can still go around this.
 */
async function ownerAtTerminal(needed: boolean) {
  const token = process.env.FACTORY_TOKEN;
  if (!token) {
    if (needed) throw new OwnerOnly();
    return;
  }
  const login = await clientAuth(token).authenticate();
  if (login.ok) {
    if (!login.value.verifiedOwnerChannel) throw new OwnerOnly();
    return;
  }
  // Throws when the folder or the store is the reason. Before the first login no token can be valid.
  await logins.list().catch((error: unknown) => {
    if (!(error instanceof LoginError && error.code === "none")) throw error;
  });
  // A withdrawn or expired login of a program looks the same as the owner's, so none of them goes on.
  throw new NoValidLogin();
}

export async function operator(args: string[]) {
  const [command, verb, device, flag, value] = args;
  if (command === "login") {
    if (verb === "list" && args.length === 2) {
      process.stdout.write(`${JSON.stringify(await logins.list())}\n`);
      return;
    }
    if (verb === "create" && device !== undefined) {
      const chats = args.length === 4 && flag === "--chats";
      if (args.length !== 3 && !chats && !(args.length === 5 && (flag === "--via" || flag === "--channel")))
        throw new InvalidCommand();
      await ownerAtTerminal(chats);
      const reveal = await logins.create(
        device,
        flag === "--via" ? value : undefined,
        flag === "--channel" ? value : undefined,
        chats,
      );
      process.stdout.write(`${reveal()}\n`);
      return;
    }
    if (verb === "revoke" && device !== undefined && args.length === 3) {
      await ownerAtTerminal(false);
      await logins.revoke(device);
      return;
    }
  }
  if (command === "stepup") {
    if (verb === "enroll" && args.length === 2) {
      await ownerAtTerminal(false);
      await enrollStepUp();
      return;
    }
    throw new StepUpSetupError("invalid_command");
  }
  throw new InvalidCommand();
}
