export interface ProjectEnvironment {
  readonly run: "container" | "machine";
  readonly image?: string;
  readonly dockerfile?: string;
  readonly devcontainer?: string;
  readonly instructions?: string;
  readonly commands?: { readonly install?: string; readonly build?: string; readonly test?: string };
}

function mapping(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings<K extends string>(value: unknown, keys: K[]): value is Partial<Record<K, string>> {
  return (
    mapping(value) &&
    Object.entries(value).every(
      ([key, text]) =>
        keys.some((name) => name === key) && typeof text === "string" && text.trim() && !text.includes("\0"),
    )
  );
}

/** Shared by setup and the runner. Errors never echo owner text. */
export function projectEnvironment(value: unknown): ProjectEnvironment | string | undefined {
  if (value === undefined) return;
  if (!mapping(value)) return "Write environment as a mapping.";
  const { run = "container", commands, ...choice } = value;
  if (run === "machine") return "running on this machine isn't built yet";
  if (run !== "container") return "Set environment.run to container.";
  if (!strings(choice, ["image", "dockerfile", "devcontainer", "instructions"]))
    return "Use nonempty strings for image, dockerfile, devcontainer and instructions.";
  if ([choice.image, choice.dockerfile, choice.devcontainer].filter(Boolean).length > 1)
    return "Choose at most one image, dockerfile or devcontainer.";
  if (commands !== undefined && !strings(commands, ["install", "build", "test"]))
    return "Give environment.commands only install, build and test as nonempty strings.";
  return { run, ...choice, ...(commands && { commands }) };
}
