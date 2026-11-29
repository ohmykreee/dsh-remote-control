import type { MediaInfo, NotificationsData } from './types';

/**
 * Host snapshots leave out large data URLs the console already holds (see
 * `docs/dev/protocol.md`, "增量快照"). An omitted cover or icon means "same as
 * the snapshot you already received"; these helpers put the previous values
 * back so the rest of the console can keep treating snapshots as complete.
 */

/**
 * Fill an omitted album cover with the artwork the page already shows.
 *
 * Fields are merged one by one: the Host drops only the big inline (base64)
 * cover, while a plain `thumbnailUrl` keeps arriving, so a snapshot must be able
 * to carry the URL and rely on the previous inline cover at the same time. An
 * explicit `null` is a real value — it clears the previous artwork so the page
 * can fall back to the URL (or to the placeholder).
 */
export function mergeMediaCover(
  previous: MediaInfo | null,
  next: MediaInfo | null,
): MediaInfo | null {
  if (!next || !previous) return next;
  const thumbnail = next.thumbnail === undefined ? previous.thumbnail : next.thumbnail;
  const thumbnailUrl = next.thumbnailUrl === undefined ? previous.thumbnailUrl : next.thumbnailUrl;
  if (thumbnail === next.thumbnail && thumbnailUrl === next.thumbnailUrl) return next;
  return { ...next, thumbnail, thumbnailUrl };
}

export interface NotificationMerge {
  view: NotificationsData | null;
  /** Icons later snapshots may leave out, keyed by notification id. */
  avatars: Map<string, string>;
}

/** Fill omitted icons from what the page already shows, one id at a time. */
export function mergeNotificationAvatars(
  view: NotificationsData | null,
  cached: ReadonlyMap<string, string>,
): NotificationMerge {
  if (!view) return { view, avatars: new Map() };
  const items = Array.isArray(view.notifications) ? view.notifications : [];
  const avatars = new Map<string, string>();
  let changed = false;
  const merged = items.map((item) => {
    const id = typeof item?.id === 'string' ? item.id : '';
    let avatar = item?.avatar;
    if (avatar === undefined && id) avatar = cached.get(id);
    if (id && typeof avatar === 'string' && avatar) avatars.set(id, avatar);
    if (avatar === item?.avatar) return item;
    changed = true;
    return { ...item, avatar };
  });
  if (!changed) return { view, avatars };
  return { view: { ...view, notifications: merged }, avatars };
}
