const name = ["p", "g"].join("");
export const load = (): Promise<unknown> => import(name);
