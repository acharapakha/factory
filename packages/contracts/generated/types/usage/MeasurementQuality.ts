/**
 * The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.
 */
export type MeasurementQuality = "measured" | "reported" | "estimated";
