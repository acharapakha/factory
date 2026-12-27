// The workspace port: the private folders of one run on the host, with an isolated copy of the repository.
// No imports: ports have no runtime dependencies.

/** Who the folders belong to. Each part is one safe path segment, by the grammar of the container-runtime port. */
export interface WorkspaceScope {
  readonly projectId: string;
  readonly runId: string;
  readonly assignmentId: string;
}

export interface WorkspaceRepository {
  /** Absolute path of a Git repository on this host. An address on a network is refused. */
  readonly path: string;
  /** The full ID of the commit the run starts from: 40 or 64 lowercase hex digits. */
  readonly baseRevision: string;
}

export interface WorkspaceSpec {
  readonly signal?: AbortSignal;
  readonly scope: WorkspaceScope;
  /** Without one, the run gets no workspace folder. */
  readonly repository?: WorkspaceRepository;
}

/** Absolute host paths, for mounting. The agent's files are read and written only inside the container. */
export interface WorkspaceFolders {
  readonly workspace: string | null;
  readonly home: string;
  /** Empty. The host puts the run's skills here before it creates the container. */
  readonly skills: string;
}

export type WorkspaceError =
  | { readonly kind: "invalid_spec"; readonly field: string; readonly reason: string }
  /** The run has folders already. Remove them first: a second use could see the first one's files. */
  | { readonly kind: "already_prepared" }
  | { readonly kind: "source_unavailable" }
  | { readonly kind: "revision_missing" }
  /**
   * The repository needs something the copy would silently lack. `file_names_or_contents`: this host can't hold the
   * files as committed, for example two names that differ only in case.
   */
  | {
      readonly kind: "unsupported";
      readonly feature: "submodules" | "large_file_storage" | "file_names_or_contents";
    }
  | { readonly kind: "clone_failed" }
  /** The agent left folders the host can't open. Empty them as the sandbox user, then remove again. */
  | { readonly kind: "not_emptied" }
  | { readonly kind: "io"; readonly code: string };

/** The same shape as kernel's `Result`, spelled out here so ports keep zero runtime dependencies. */
export type WorkspaceResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: WorkspaceError };

export interface Workspace {
  capabilities(): { readonly port: "workspace"; readonly connector: string };
  /**
   * Create the run's folders. The copy has its own complete Git folder, on the branch `work` at the revision,
   * with no remote, login or hook. A failure leaves none of the folders.
   */
  prepare(spec: WorkspaceSpec): Promise<WorkspaceResult<WorkspaceFolders>>;
  /**
   * Remove the run's folders and nothing else of the run. Folders that are not there are no error. A run has one
   * workspace and one assignment, so the scope of another assignment is refused.
   */
  remove(scope: WorkspaceScope): Promise<WorkspaceResult<void>>;
}
