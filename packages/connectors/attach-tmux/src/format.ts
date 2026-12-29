import { types } from "node:util";
import { VIEW_ROW_WIDTH } from "@acharapakha/factory-ports/attach-view";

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

export function format(row: unknown): string | undefined {
  const parts: string[] = [];
  const id = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
  const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (!record(row)) return;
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
