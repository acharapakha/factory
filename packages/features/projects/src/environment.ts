import { hash } from "node:crypto";

export interface ProjectEnvironment {
  readonly run: "container" | "machine";
  readonly image?: string;
  readonly dockerfile?: string;
  readonly devcontainer?: string;
  readonly tools?: string;
  readonly instructions?: string;
  /** What commands on this machine may read besides the fixed list. Only the owner writes it, in the file. */
  readonly readable?: readonly string[];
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

const namesPath = (path: unknown): path is string => typeof path === "string" && /^(\/|~\/)[^\0\r\n]*$/.test(path);

/** Shared by setup and the runner. Errors never echo owner text. */
export function projectEnvironment(value: unknown): ProjectEnvironment | string | undefined {
  if (value === undefined) return;
  if (!mapping(value)) return "Write environment as a mapping.";
  const { run = "container", commands, readable, ...choice } = value;
  if (readable !== undefined && !(Array.isArray(readable) && readable.every(namesPath)))
    return "Give environment.readable as a list of paths, each absolute or starting with ~/.";
  if (run !== "container" && run !== "machine") return "Set environment.run to container or machine.";
  if (!strings(choice, ["image", "dockerfile", "devcontainer", "tools", "instructions"]))
    return "Use nonempty strings for image, dockerfile, devcontainer, tools and instructions.";
  if ([choice.image, choice.dockerfile, choice.devcontainer].filter(Boolean).length > 1)
    return "Choose at most one image, dockerfile or devcontainer.";
  if (run === "machine" && Object.keys(choice).length)
    return "With environment.run: machine, take out image, dockerfile, devcontainer, tools and instructions: they only shape a container.";
  if (commands !== undefined && !strings(commands, ["install", "build", "test"]))
    return "Give environment.commands only install, build and test as nonempty strings.";
  return { run, ...choice, ...(readable && { readable }), ...(commands && { commands }) };
}

// The setup comment separates the owner's instructions from the replaceable lines.
const setupMarker = /(?:^|\n)# factory setup ([a-f0-9]{64}) [a-f0-9]{64}\n/;

export function manualInstructions(instructions: string | undefined) {
  return instructions?.split(setupMarker, 1)[0] || undefined;
}

// Keep approval in the editable instructions. A pending proposal also has to match
// the exact inputs it was built with, even if a file edit races the change queue.
export function setupHeader({ tools, image, dockerfile, devcontainer, commands, instructions }: ProjectEnvironment) {
  const manual = manualInstructions(instructions);
  const inputs = [
    "programs-v2",
    image,
    dockerfile,
    devcontainer,
    commands?.install,
    commands?.build,
    commands?.test,
    manual,
  ];
  return `${manual ? `${manual}\n` : ""}# factory setup ${hash("sha256", tools ?? "")} ${hash("sha256", JSON.stringify(inputs))}\n`;
}

export function setupApproved({ tools, instructions }: ProjectEnvironment) {
  return !!tools && instructions?.match(setupMarker)?.[1] === hash("sha256", tools);
}

export function currentProposal(environment: ProjectEnvironment, text: string | undefined) {
  if (environment.tools && !setupApproved(environment) && text?.startsWith(setupHeader(environment))) return text;
}
