// The driver ships JavaScript. Keep the surface here to the calls in use and untrusted result fields.
declare module "pg" {
  interface Options {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    options?: string;
    connectionTimeoutMillis?: number;
  }
  interface Result {
    rows: Record<string, unknown>[];
    rowCount: number | null;
    command: string;
  }
  export class Client {
    constructor(options: Options);
    connect(): Promise<void>;
    /** A batch that opens a transaction gives one result per command. */
    query(batch: `begin ${string};${string}`): Promise<Result[]>;
    query(text: string | { text: string; queryMode: "extended" }, values?: readonly unknown[]): Promise<Result>;
    escapeLiteral(value: string): string;
    /** `I` outside a transaction, `T` inside one, `E` inside a failed one. */
    getTransactionStatus(): "I" | "T" | "E" | null;
    on(event: "error" | "end", listener: () => void): this;
    end(): Promise<void>;
  }
  export class PoolClient extends Client {
    /** `true` closes the connection instead of keeping it for the next caller. */
    release(destroy: boolean): void;
  }
  export class Pool {
    constructor(options: Options & { max: number });
    connect(): Promise<PoolClient>;
    on(event: "connect", listener: (client: PoolClient) => void): this;
    on(event: "error", listener: () => void): this;
    end(): Promise<void>;
  }
  export class DatabaseError extends Error {
    readonly severity?: string;
    readonly code?: string;
  }
}
