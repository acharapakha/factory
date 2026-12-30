// The attach-view port: a read-only viewer of a run's activity and latest command, opened only under a live grant.
// No imports: ports have no runtime dependencies. The only runtime values are the rendering limits
// and the loading label.

/** At most this many rows are kept per view; older rows fall out. */
export const VIEW_ROW_LIMIT = 200;

/** A row is cut to this many characters. */
export const VIEW_ROW_WIDTH = 240;

/** What an open viewer shows before the first row, so it never shows an empty shell. */
export const VIEW_LOADING_LABEL = "Preparing isolated session";

/**
 * Why a call failed. No member carries a socket, a path, a grant or row text.
 * - `unknown_view`: the handle is not a live view of this connector (forged, or already stopped).
 * - `invalid_row`: the row is empty or contains invalid or unexpected metadata.
 * - `invalid_terminal`: the terminal is not an open terminal descriptor, or its type name is malformed.
 * - `denied`: the authority did not confirm a live grant for the view's target (it said no, or failed).
 * - `unsafe`: the view's private server is not the one `start` created, or its storage is not private.
 * - `unavailable`: the viewer cannot run (no multiplexer, the renderer was lost, start failed).
 */
export type AttachViewError =
  | { readonly kind: "unknown_view" }
  | { readonly kind: "invalid_row" }
  | { readonly kind: "invalid_terminal"; readonly reason: string }
  | { readonly kind: "denied" }
  | { readonly kind: "unsafe"; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string };

/** The same shape as kernel's `Result`; ports have no runtime dependencies, so it is spelled out here. */
export type AttachViewResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: AttachViewError };

/** What a connector declares about itself. Every attach-view connector is read-only and never feeds a worker. */
export interface AttachViewCapabilities {
  readonly port: "attach-view";
  /** The connector's unit name, for example `connector-attach-tmux`. */
  readonly connector: string;
  readonly readOnly: true;
  readonly workerInput: false;
}

/** Whether views can start now. `reason` names a cause and never a path. */
export type AttachViewHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

/**
 * The grant decision, made outside the connector. Every connector takes one and calls it before each open
 * and on each renewal; only a resolved `true` counts as a live grant for that target.
 * `Target` and `Grant` are opaque to the connector: the host supplies plain, cloneable data.
 */
export interface ViewAuthority<Target, Grant> {
  check(grant: Grant, target: Target): Promise<boolean>;
}

/** Host-approved display identifiers only. No provider text. A null tool means an unknown tool. */
export interface ViewRow {
  readonly role?: string;
  readonly model?: string;
  readonly sequence?: number;
  readonly phase?: string;
  readonly tool?: string | null;
  readonly status?: string;
  readonly elapsedMs?: number;
  readonly counters?: Readonly<Record<string, number>>;
  readonly waitReason?: string;
  readonly nextRetryMs?: number;
}

/** The host supplies only checked text. The terminal must still treat it as untrusted. */
export type ViewCommand =
  | null
  | "failed"
  | "unsupported"
  | {
      readonly elapsedMs?: number;
      /** Zero means active. Absent when activity is unknown. */
      readonly idleMs?: number;
      readonly view:
        | { readonly variant: "withheld" | "unavailable" }
        | {
            readonly variant: "visible";
            readonly command: string;
            readonly lines: readonly string[];
            readonly cut: boolean;
            readonly partial: boolean;
          };
      readonly end: {
        readonly reason:
          | "exited"
          | "memory_limit"
          | "time_limit"
          | "idle"
          | "output_limit"
          | "cancelled"
          | "container_lost"
          | "unknown";
        readonly exitCode: number | null;
        readonly durationMs: number;
      } | null;
    };

/** A started view. Opaque: only the object `start` returned is accepted. */
export interface ViewHandle {
  /** A random identifier. It names no run. */
  readonly id: string;
}

/**
 * How a viewer ended.
 * - `closed`: the caller closed it.
 * - `detached`: the person watching left.
 * - `revoked`: a renewal found no live grant, or the view's server was no longer the one `start` created.
 * - `stopped`: the view was stopped.
 * - `lost`: the renderer died; the view is unavailable until a new one starts.
 */
export type ViewerEnd = "closed" | "detached" | "revoked" | "stopped" | "lost";

/** An open viewer. Opaque: only the object `open` returned is accepted. */
export interface Viewer {
  /** Settles once, when the viewer ends. */
  readonly ended: Promise<ViewerEnd>;
}

/** The person's terminal: a descriptor open for reading and writing, and its terminal type name. */
export interface ViewerTerminal {
  readonly fd: number;
  readonly term: string;
}

/**
 * A host-local, read-only viewer per run. A view renders only the rows appended to it; a viewer cannot
 * type into the renderer or reach the worker.
 */
export interface AttachView<Target, Grant> {
  capabilities(): AttachViewCapabilities;
  /** Checks that views can start here, without starting one. */
  health(): Promise<AttachViewHealth>;
  /** Starts the view's private renderer for `target`. Nothing can watch it until `open`. */
  start(target: Target): Promise<AttachViewResult<ViewHandle>>;
  /**
   * Adds an activity row or replaces the entire command display. Synchronous and never waits for a viewer or the renderer: when the renderer falls
   * behind, rows are dropped and a gap marker shows instead. Control characters never reach a terminal,
   * and a row is cut to {@link VIEW_ROW_WIDTH} characters.
   */
  append(view: ViewHandle, row: ViewRow | { readonly command: ViewCommand }): AttachViewResult<void>;
  /** Shows the view read-only on `terminal`, once the authority confirms `grant` for the view's target. */
  open(view: ViewHandle, grant: Grant, terminal: ViewerTerminal): Promise<AttachViewResult<Viewer>>;
  /** Ends one viewer. Idempotent, and a no-op for a viewer that already ended. */
  close(viewer: Viewer): Promise<void>;
  /** Ends every viewer of the view and stops its renderer. Idempotent. */
  stop(view: ViewHandle): Promise<void>;
}
