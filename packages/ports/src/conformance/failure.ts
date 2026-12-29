// The locked connector checker can only load built-in modules and the port itself.
export function fail(message = "connector violated the port contract"): never {
  throw new Error(message);
}
