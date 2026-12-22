/**
 * An open enum; consumers accept members they do not know.
 */
export type Channel = "web" | "cli" | (string & {});
