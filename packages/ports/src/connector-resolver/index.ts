/** A connector already bound to the port and slot for one operation. */
export interface ConnectorResolver<P> {
  resolve(scope: {
    readonly projectId: string;
  }):
    | { readonly ok: true; readonly value: P }
    | { readonly ok: false; readonly error: "no_binding" | "connector_disabled" };
}
