/**
 * Archived-session membership mirrored from DSH's public Workspace stream.
 *
 * DSH keeps an archived Session live in the Session store; the archive set,
 * not the store, decides which rows its grouping surfaces hide. The public
 * `workspaceController.follow()` stream is the only Host-side projection that
 * publishes that set, so one long-lived subscription feeds a synchronous read
 * for every session-list build.
 */

import type { WorkspaceFollowFrame } from '@deepseek-ai/dsh-api-workspace-controller/types';
import type { DshContext } from '../shared/types.js';

/** Minimal `workspaceController` service: only the public follow stream is used. */
interface WorkspaceControllerService {
  follow?(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame>;
}

/** Archived-session membership read by the session list. */
export interface ArchiveTracker {
  /** Ids DSH currently hides from its Workspace grouping surfaces. */
  ids(): ReadonlySet<string>;
  /** Whether the stream is connected and a baseline has arrived. */
  isReady(): boolean;
  /**
   * Resolve with the archive set. The first call waits up to `timeoutMs` for the
   * baseline; later calls return immediately, and a later baseline still
   * replaces the set. A composition without `workspaceController` resolves at
   * once with an empty set.
   */
  read(timeoutMs: number): Promise<ReadonlySet<string>>;
  /** Start the subscription; repeated calls are no-ops. */
  start(): void;
  /** Abort the stream and stop retrying. */
  dispose(): void;
}

/** Wait before retrying a stream that ended or started before the service mounted. */
const RETRY_MS = 2_000;

const EMPTY: ReadonlySet<string> = new Set<string>();

export function createArchiveTracker(
  ctx: DshContext,
  log?: (message: string) => void,
): ArchiveTracker {
  let archived: ReadonlySet<string> = EMPTY;
  let ready = false;
  let started = false;
  let disposed = false;
  let unavailable = false;
  let waited = false;
  let lastFailure = '';
  let controller: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let settleReady: (() => void) | null = null;
  const readyPromise = new Promise<void>((resolve) => {
    settleReady = resolve;
  });

  function markReady(): void {
    if (ready) return;
    ready = true;
    settleReady?.();
    settleReady = null;
  }

  function replace(ids: readonly unknown[]): void {
    const next = new Set<string>();
    for (const id of ids) {
      if (id === null || id === undefined) continue;
      next.add(String(id));
    }
    archived = next;
    lastFailure = '';
    markReady();
  }

  function apply(frame: WorkspaceFollowFrame): void {
    switch (frame.type) {
      case 'baseline':
      case 'replace':
        replace(frame.value.archivedSessionIds);
        break;
      case 'archived':
        replace(frame.archivedSessionIds);
        break;
      case 'environment':
      case 'environmentRemoved':
        // Workspace directories are unrelated to archived-session membership.
        break;
      default:
        // Workspace membership, order, and pins do not affect archive state.
        break;
    }
  }

  function scheduleRetry(): void {
    if (disposed || retry) return;
    retry = setTimeout(() => {
      retry = null;
      void connect();
    }, RETRY_MS);
    retry.unref?.();
  }

  async function connect(): Promise<void> {
    if (disposed || started) return;
    let service: WorkspaceControllerService | undefined;
    try {
      service = ctx.get?.('workspaceController') as WorkspaceControllerService | undefined;
    } catch {
      service = undefined;
    }
    if (!service?.follow) {
      unavailable = true;
      scheduleRetry();
      return;
    }
    unavailable = false;
    started = true;
    controller = new AbortController();
    try {
      for await (const frame of service.follow(controller.signal)) {
        if (disposed) break;
        apply(frame);
      }
    } catch (errorValue) {
      if (!disposed) {
        const failure = String(errorValue);
        if (failure !== lastFailure) {
          lastFailure = failure;
          log?.(`archive stream ended: ${failure}`);
        }
      }
    } finally {
      controller = null;
      started = false;
      if (!disposed) scheduleRetry();
    }
  }

  function start(): void {
    if (disposed || started) return;
    void connect();
  }

  async function read(timeoutMs: number): Promise<ReadonlySet<string>> {
    if (ready) return archived;
    start();
    if (unavailable && !started) return archived;
    if (waited) return archived;
    waited = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        readyPromise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return archived;
  }

  return {
    ids: () => archived,
    isReady: () => ready,
    read,
    start,
    dispose() {
      if (disposed) return;
      disposed = true;
      controller?.abort();
      controller = null;
      if (retry) {
        clearTimeout(retry);
        retry = null;
      }
      markReady();
    },
  };
}
