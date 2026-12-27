/**
 * Workspace metadata read from DSH's public registry.
 *
 * DSH 0.4 moved directories out of Workspace records into the workspace's
 * default environment. Keep the old `path` field only as a fallback for
 * minimal or older compositions; callers should never assume it exists.
 */

export interface WorkspaceLike {
  id?: string | number;
  title?: string;
  /** Legacy direct path; absent from DSH 0.4 Workspace records. */
  path?: string;
  /** The workspace-owned environment whose main directory starts new sessions. */
  defaultEnvironmentId?: string;
}

export interface WorkspaceRegistryService {
  get?(id: string): WorkspaceLike | undefined;
  list?(): WorkspaceLike[];
  environments?: {
    mainDirectory?(environmentId: string): string;
  };
}

/**
 * Resolve a workspace's initial directory through its default environment.
 * Multiple local directories may belong to an environment; only the main
 * directory is the path new sessions start in and the path shown in settings.
 */
export function workspaceMainDirectory(
  registry: WorkspaceRegistryService | undefined,
  workspace: WorkspaceLike,
): string {
  const environmentId = typeof workspace.defaultEnvironmentId === 'string'
    ? workspace.defaultEnvironmentId
    : '';
  if (environmentId && registry?.environments?.mainDirectory) {
    try {
      const directory = registry.environments.mainDirectory(environmentId);
      if (typeof directory === 'string' && directory) return directory;
    } catch {
      /* The workspace may have been removed while the catalog was read. */
    }
  }
  return typeof workspace.path === 'string' ? workspace.path : '';
}
