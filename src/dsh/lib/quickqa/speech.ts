/**
 * Official read-aloud bridge.
 *
 * Quick Q&A consumes the public `readAloud` service — the same
 * `follow()` / `plan()` / `synthesize()` contract the DSH client calls through
 * its `readAloud` Remote namespace — instead of reaching into the text-to-speech
 * registry behind it. The controller owns the stored-message lookup, Markdown
 * reduction, segmentation and provider selection, so this bridge only caches
 * its readiness and forwards the audio it produces.
 */

import type {
  AudioFrame,
  ReadAloudStatus,
  ReadingPlan,
  ReadingTarget,
  SegmentRequest,
} from '@deepseek-ai/dsh-read-aloud/types';
import type { DshContext } from '../shared/types.js';

/** The public contract the DSH client also calls through its `readAloud` namespace. */
export interface ReadAloudService {
  follow?(signal: AbortSignal): AsyncIterable<ReadAloudStatus>;
  plan?(target: ReadingTarget, signal: AbortSignal): Promise<ReadingPlan>;
  synthesize?(request: SegmentRequest, signal: AbortSignal): AsyncIterable<AudioFrame>;
}

/** `missing` means the read-aloud plugin is not mounted in this composition. */
export type ReadAloudPhase = 'ready' | 'sign-in-required' | 'unavailable' | 'missing';

/** Read-aloud readiness as the sidebar and the settings push display it. */
export interface ReadAloudView {
  ready: boolean;
  phase: ReadAloudPhase;
  /** Voice id of the provider; empty while the provider is not registered. */
  voice: string;
  /** Samples per second of the PCM `synthesize()` streams; 0 when unknown. */
  sampleRate: number;
}

const UNAVAILABLE: ReadAloudView = Object.freeze({
  ready: false,
  phase: 'missing',
  voice: '',
  sampleRate: 0,
});

export interface ReadAloudBridge {
  /** Current readiness; starts observing the official controller on first read. */
  status(): ReadAloudView;
  /** Resolve with the first published readiness, or with the current one after the timeout. */
  whenKnown(timeoutMs: number): Promise<ReadAloudView>;
  /** Locate one finalized assistant message through the official controller. */
  plan(sessionId: string, messageId: string, signal: AbortSignal): Promise<ReadingPlan>;
  /** Stream one planned segment through the official controller. */
  synthesize(request: SegmentRequest, signal: AbortSignal): AsyncIterable<AudioFrame>;
  dispose(): void;
}

function readService(ctx: DshContext): ReadAloudService | undefined {
  try {
    const service = ctx.get?.('readAloud');
    if (!service || typeof service !== 'object') return undefined;
    return service as ReadAloudService;
  } catch {
    return undefined;
  }
}

function viewOf(status: ReadAloudStatus | null | undefined): ReadAloudView {
  const state = status?.state;
  const synthesis = status?.synthesis;
  return {
    ready: state === 'ready',
    phase: state === 'ready' || state === 'sign-in-required' || state === 'unavailable'
      ? state
      : 'unavailable',
    voice: typeof synthesis?.voice === 'string' ? synthesis.voice : '',
    sampleRate: Number(synthesis?.sampleRate) || 0,
  };
}

function same(a: ReadAloudView, b: ReadAloudView): boolean {
  return a.ready === b.ready && a.phase === b.phase && a.voice === b.voice && a.sampleRate === b.sampleRate;
}

/**
 * Follow the official controller for as long as this plugin is mounted.
 *
 * The status stream is the controller's own public observation channel; a
 * failed or ended stream is retried after a short pause so a plugin reload is
 * picked up without reconnecting the LAN console.
 */
export function createReadAloudBridge(ctx: DshContext, onChange?: () => void): ReadAloudBridge {
  let service: ReadAloudService | undefined;
  let loop: AbortController | null = null;
  let generation = 0;
  let view: ReadAloudView = UNAVAILABLE;
  let initialized = false;
  let retryAt = 0;
  const waiters: Array<() => void> = [];

  function resolveWaiters(): void {
    for (const waiter of waiters.splice(0)) {
      try {
        waiter();
      } catch {
        /* waiter cleanup must not break the bridge */
      }
    }
  }

  function publish(next: ReadAloudView): void {
    const changed = !same(view, next);
    initialized = true;
    if (changed) view = next;
    resolveWaiters();
    if (!changed) return;
    try {
      onChange?.();
    } catch {
      /* the observer must never break the bridge */
    }
  }

  function ensure(): void {
    if (loop) return;
    if (Date.now() < retryAt) return;
    const found = readService(ctx);
    if (!found?.follow) {
      service = undefined;
      publish(UNAVAILABLE);
      return;
    }
    service = found;
    const current = new AbortController();
    loop = current;
    const mine = ++generation;
    void (async () => {
      try {
        for await (const status of found.follow!(current.signal)) {
          if (mine !== generation) return;
          publish(viewOf(status));
        }
      } catch {
        /* the controller was withdrawn or failed; report unavailable below */
      } finally {
        if (mine !== generation) return;
        loop = null;
        retryAt = Date.now() + 5000;
        if (!current.signal.aborted) publish(UNAVAILABLE);
      }
    })();
  }

  return {
    status() {
      ensure();
      return view;
    },
    whenKnown(timeoutMs) {
      ensure();
      if (initialized) return Promise.resolve(view);
      return new Promise((resolve) => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        const done = (): void => {
          if (timer) clearTimeout(timer);
          timer = null;
          resolve(view);
        };
        waiters.push(done);
        timer = setTimeout(() => {
          const index = waiters.indexOf(done);
          if (index >= 0) waiters.splice(index, 1);
          resolve(view);
        }, timeoutMs);
      });
    },
    async plan(sessionId, messageId, signal) {
      ensure();
      const active = service;
      if (!active?.plan) throw new Error('read-aloud-unavailable');
      return active.plan({
        sessionId: sessionId as ReadingTarget['sessionId'],
        messageId: messageId as ReadingTarget['messageId'],
      }, signal);
    },
    async *synthesize(request, signal) {
      const active = service;
      if (!active?.synthesize) throw new Error('read-aloud-unavailable');
      yield* active.synthesize(request, signal);
    },
    dispose() {
      generation += 1;
      loop?.abort();
      loop = null;
      service = undefined;
      view = UNAVAILABLE;
      initialized = false;
      resolveWaiters();
    },
  };
}
