export type Shape = { readonly id: string };

export const validateShape = (value: unknown): boolean => value !== null;
