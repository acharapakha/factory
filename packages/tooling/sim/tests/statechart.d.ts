declare module "@acharapakha/statechart/dist/simulate.js" {
  export function simulate(
    machine: unknown,
    from: string,
    events: string[],
    guards: Map<string, boolean>,
  ): { ok: true; end: string } | { ok: false; error: string };
}
declare module "@acharapakha/statechart/dist/validate.js" {
  export function validate(machine: unknown): { errors: string[] };
}
