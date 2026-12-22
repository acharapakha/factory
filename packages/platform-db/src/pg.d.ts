// The driver ships JavaScript. Keep the surface here to single statements and untrusted result fields.
declare module "pg" {
  export class Client {
    constructor(options: {
      host: string;
      port: number;
      database: string;
      user: string;
      password: string;
      options?: string;
      connectionTimeoutMillis?: number;
    });
    connect(): Promise<void>;
    query(
      text: string | { text: string; queryMode: "extended" },
      values?: readonly unknown[],
    ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
    on(event: "error" | "end", listener: () => void): this;
    end(): Promise<void>;
  }
  export class DatabaseError extends Error {
    readonly code?: string;
  }
}
