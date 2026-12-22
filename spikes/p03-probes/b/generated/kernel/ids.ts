declare const brand: unique symbol;
export type StepId = string & { readonly [brand]: "StepId" };
