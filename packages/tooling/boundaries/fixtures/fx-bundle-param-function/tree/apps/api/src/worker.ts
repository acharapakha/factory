const body = "return options;";

export function configure(body: string): unknown {
  return new Function("options", body);
}
