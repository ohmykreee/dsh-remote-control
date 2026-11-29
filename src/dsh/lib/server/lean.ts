/**
 * Incremental snapshots for large artwork.
 *
 * A media snapshot can carry the album cover inline as a base64 data URL (the
 * NetEase path does, next to a plain cover URL), and a notification snapshot
 * carries one icon per entry. Only the inline data URL is dropped when
 * unchanged: `thumbnailUrl` is tiny and keeps travelling with every snapshot, so
 * the phone never depends on inheriting a URL. Every omitted field means "same
 * as the snapshot you already received", while an explicit `null` still means
 * "no artwork". The phone prefers the inline cover and falls back to the URL.
 *
 * The memory only follows what every connected console can be assumed to hold:
 * it advances when a snapshot is broadcast, and it is reset when a client could
 * have missed an earlier value (its page was disabled while that client
 * connected). A payload sent to a single client on refresh never advances it.
 */

import type { PublicMedia } from '../shared/types.js';
import type { MediaFallback, MediaSnapshot, NotificationViewPayload } from './snapshots.js';

type MediaPayload = MediaSnapshot | MediaFallback;

export interface MediaDelta {
  /** Drop the cover when every console already has it. */
  lean(value: MediaPayload): MediaPayload;
  reset(): void;
}

export interface NotificationDelta {
  /** Drop icons the console already shows, one notification id at a time. */
  lean(view: NotificationViewPayload): NotificationViewPayload;
  reset(): void;
}

/** Copy of `media` with the inline artwork omitted from the JSON payload. */
function withoutCover(media: PublicMedia): PublicMedia {
  const copy: Record<string, unknown> = { ...media };
  delete copy.thumbnail;
  delete copy.thumbnailType;
  return copy as unknown as PublicMedia;
}

/** The inline (base64) cover, which is the only part too big to repeat. */
function currentCover(value: MediaPayload): string {
  const media = value?.media?.media;
  const inline = media ? media.thumbnail : null;
  return typeof inline === 'string' && inline.startsWith('data:') ? inline : '';
}

export function createMediaDelta(): MediaDelta {
  let cover = '';

  return {
    lean(value) {
      const media = value?.media?.media ?? null;
      const next = currentCover(value);
      if (!media || !next) {
        // Nothing to leave out: no inline artwork. A cover that only arrives as
        // a URL is small and keeps travelling every time.
        cover = '';
        return value;
      }
      if (next !== cover) {
        // New artwork: this snapshot carries it in full.
        cover = next;
        return value;
      }
      return {
        ...value,
        media: { ...value.media, media: withoutCover(media) },
      } as MediaPayload;
    },
    reset() {
      cover = '';
    },
  };
}

export function createNotificationDelta(): NotificationDelta {
  let sent = new Map<string, string>();

  return {
    lean(view) {
      const items = Array.isArray(view.notifications) ? view.notifications : [];
      const next = new Map<string, string>();
      let changed = false;
      const leaned = items.map((item) => {
        const id = typeof item.id === 'string' ? item.id : '';
        const avatar = typeof item.avatar === 'string' ? item.avatar : '';
        if (!id || !avatar) return item;
        next.set(id, avatar);
        if (sent.get(id) !== avatar) return item;
        changed = true;
        return { ...item, avatar: undefined };
      });
      sent = next;
      if (!changed) return view;
      return { ...view, notifications: leaned } as NotificationViewPayload;
    },
    reset() {
      sent = new Map();
    },
  };
}

/**
 * Keeps incremental frames away from a client that is still receiving its
 * initial snapshot.
 *
 * The handshake is asynchronous: `sendInitial` sends `welcome`, then awaits a
 * batch of snapshot builders before it sends the full media/notifications. A
 * broadcast in that window would reach the newcomer out of order — and because a
 * lean frame after it inherits the previous cover, the page could keep the wrong
 * artwork until the next cover change. Instead, hold the client, and if a
 * broadcast did happen meanwhile, ask the caller to reset the deltas so the next
 * snapshot is complete again.
 */
export interface HandshakeGate {
  hold(id: string): void;
  release(id: string): void;
  /** May incremental frames reach this client yet? */
  allows(id: string): boolean;
  /** Record an incremental broadcast while a handshake is in flight. */
  noteBroadcast(): void;
  /** True once, when a handshake overlapped a broadcast and the deltas are stale. */
  takeReset(): boolean;
}

export function createHandshakeGate(): HandshakeGate {
  // Reference-counted: a client can ask for a refresh while its first handshake is
  // still in flight, and both snapshots must settle before incremental frames flow.
  const pending = new Map<string, number>();
  let gap = false;

  return {
    hold(id) {
      pending.set(id, (pending.get(id) ?? 0) + 1);
    },
    release(id) {
      const count = (pending.get(id) ?? 0) - 1;
      if (count > 0) pending.set(id, count);
      else pending.delete(id);
    },
    allows(id) {
      return !pending.has(id);
    },
    noteBroadcast() {
      if (pending.size > 0) gap = true;
    },
    takeReset() {
      if (pending.size > 0 || !gap) return false;
      gap = false;
      return true;
    },
  };
}
