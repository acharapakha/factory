// The part of the driver that seeding a project needs. The driver ships no types.
declare module "pg" {
  export class Client {
    constructor(config: { host: string; port: number; database: string; user: string; password: string });
    connect(): Promise<void>;
    query(text: string, values?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    end(): Promise<void>;
  }
}
