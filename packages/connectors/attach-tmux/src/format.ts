import { types } from "node:util";
import { VIEW_ROW_LIMIT, VIEW_ROW_WIDTH } from "@acharapakha/factory-ports/attach-view";

// Inspect only plain data. Reading a getter or proxy could run arbitrary code on the append path.
function record(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !types.isProxy(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).every((key) => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return typeof key === "string" && field?.enumerable === true && "value" in field;
    })
  );
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function format(row: unknown): string | undefined {
  const parts: string[] = [];
  const id = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
  if (!record(row)) return;
  if (Object.hasOwn(row, "command") && Object.keys(row).length === 1) return command(row.command);
  for (const [name, value] of Object.entries(row)) {
    switch (name) {
      case "role":
      case "model":
      case "phase":
      case "status":
      case "waitReason":
        if (!id(value)) return;
        break;
      case "tool":
        if (value !== null && !id(value)) return;
        break;
      case "sequence":
      case "elapsedMs":
      case "nextRetryMs":
        if (!count(value)) return;
        break;
      case "counters": {
        if (!record(value)) return;
        const counters = Object.entries(value);
        if (counters.length > 16) return;
        for (const [key, n] of counters) {
          if (!id(key) || !count(n)) return;
          parts.push(`${key}=${n}`);
        }
        continue;
      }
      default:
        return;
    }
    parts.push(`${name}=${value ?? "Unknown tool"}`);
  }
  return parts.join(" ").slice(0, VIEW_ROW_WIDTH) || undefined;
}

interface Block {
  heading: string[];
  output: string[];
  cut: boolean;
}

// Printable ASCII occupies one cell in tmux. Write other code points out so neither
// direction changes nor wide glyphs can move text outside the marked row.
function marked(prefix: string, text: string) {
  const escaped = text.slice(0, VIEW_ROW_WIDTH).replace(/[^ -~]/gu, (c) => `\\u{${c.codePointAt(0)?.toString(16)}}`);
  return (prefix + escaped).slice(0, VIEW_ROW_WIDTH);
}

const endings = {
  exited: "Exited",
  memory_limit: "Reached the memory limit",
  time_limit: "Reached the time limit",
  idle: "Stopped for inactivity",
  output_limit: "Reached the output limit",
  cancelled: "Cancelled",
  container_lost: "Lost the container",
  unknown: "Ended for an unknown reason",
};

function statusOf({ end, elapsedMs, idleMs }: Record<string, unknown>) {
  if (end === null) {
    let running = "Running";
    if (elapsedMs !== undefined) {
      if (!count(elapsedMs)) return;
      const seconds = Math.floor(elapsedMs / 1000);
      const duration = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
      running += ` for ${duration}`;
    }
    if (idleMs === undefined) return `${running}. Activity unknown.`;
    if (!count(idleMs)) return;
    if (idleMs === 0) return `${running}. Active.`;
    const minutes = Math.floor(idleMs / 60000);
    const quiet = minutes === 0 ? "less than a minute" : `${minutes} minute${minutes === 1 ? "" : "s"}`;
    return `${running}. No activity seen for ${quiet}.`;
  }
  if (!record(end)) return;
  const { reason, exitCode, durationMs } = end;
  if (typeof reason !== "string" || !Object.hasOwn(endings, reason)) return;
  if (!count(durationMs)) return;
  if (exitCode !== null && !Number.isSafeInteger(exitCode)) return;
  const code = exitCode === null ? "" : ` with code ${exitCode}`;
  return `${endings[reason as keyof typeof endings]}${code} after ${durationMs} ms.`;
}

// Activity always starts with an identifier. A command travels as one complete JSON record.
function command(sample: unknown): string | undefined {
  const notice = (...heading: string[]) => JSON.stringify({ heading, output: [], cut: false });
  if (sample === null) return notice("No command yet.");
  if (sample === "failed") return notice("Could not read the command.");
  if (sample === "unsupported") return notice("Command details are unavailable on this server.");
  if (!record(sample)) return;
  const { view, end } = sample;
  const status = statusOf(sample);
  if (!record(view) || !status) return;
  if (view.variant === "withheld")
    return notice("Command and output withheld. They may contain a protected value.", status);
  if (view.variant === "unavailable") return notice("Command and output could not be checked.", status);
  if (view.variant !== "visible") return;
  const { command, lines, cut, partial } = view;
  if (typeof command !== "string" || typeof cut !== "boolean" || typeof partial !== "boolean") return;
  if (types.isProxy(lines) || !Array.isArray(lines) || lines.length > 20) return;
  const heading = [marked("Command > ", command), status];
  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line: unknown = Object.getOwnPropertyDescriptor(lines, i)?.value;
    if (typeof line !== "string") return;
    output.push(marked("| ", line));
  }
  if (partial) heading.push("Waiting for the rest of a line.");
  else if (!output.length && !cut) heading.push(end ? "Nothing printed." : "Nothing printed yet.");
  return JSON.stringify({ heading, output, cut });
}

export function pane() {
  const rows: string[] = [];
  let gap = false;
  let block: Block = { heading: [], output: [], cut: false };
  return {
    receive(line: string) {
      if (!line) gap = true;
      else if (line.startsWith("{")) block = JSON.parse(line);
      else {
        rows.push(line);
        if (rows.length > VIEW_ROW_LIMIT) rows.shift();
      }
    },
    screen(columns: number, height: number, empty: string) {
      const { heading, output, cut } = block;
      const room = height - Number(gap) - 1 - heading.length;
      const omitted = cut || output.length > room;
      const tail = Math.max(0, room - Number(omitted));
      const command = [...heading];
      if (omitted) command.push("Earlier output omitted.");
      command.push(...output.slice(Math.max(0, output.length - tail)));
      const count = height - Number(gap) - command.length;
      if (count < 1) return "Enlarge the terminal to see this view.".slice(0, columns);
      const visible = rows.length ? rows.slice(-count) : [empty];
      if (gap) visible.unshift("[updates dropped]");
      return [...visible, ...command].map((line) => line.slice(0, columns)).join("\n");
    },
  };
}
