import { describe, expect, it } from 'vitest';
import { mergeMediaCover, mergeNotificationAvatars } from '../../src/svelte/lib/snapshot-merge.ts';

describe('mergeMediaCover', () => {
  it('restores the cover an incremental snapshot left out', () => {
    const previous = { title: 'A', thumbnail: 'data:image/jpeg;base64,AA', thumbnailUrl: null };
    const next = { title: 'B', position: 12, endTime: 200 };
    expect(mergeMediaCover(previous, next)).toEqual({
      title: 'B',
      position: 12,
      endTime: 200,
      thumbnail: 'data:image/jpeg;base64,AA',
      thumbnailUrl: null,
    });
  });

  it('keeps the inline cover when only the URL is re-sent', () => {
    const previous = { thumbnail: 'data:image/jpeg;base64,AA', thumbnailUrl: 'https://a/cover.jpg' };
    const next = { title: 'B', thumbnailUrl: 'https://b/cover.jpg' };
    expect(mergeMediaCover(previous, next)).toEqual({
      title: 'B',
      thumbnail: 'data:image/jpeg;base64,AA',
      thumbnailUrl: 'https://b/cover.jpg',
    });
  });

  it('lets an explicit null clear the inline cover while the URL still arrives', () => {
    const previous = { thumbnail: 'data:image/jpeg;base64,AA', thumbnailUrl: 'https://a/cover.jpg' };
    const next = { thumbnail: null, thumbnailUrl: 'https://b/cover.jpg' };
    expect(mergeMediaCover(previous, next)).toEqual({
      thumbnail: null,
      thumbnailUrl: 'https://b/cover.jpg',
    });
  });

  it('keeps an explicit null so a track without artwork clears the cover', () => {
    expect(mergeMediaCover({ thumbnail: 'data:image/jpeg;base64,AA' }, { thumbnail: null })).toEqual({
      thumbnail: null,
    });
  });

  it('passes snapshots through when there is nothing to inherit', () => {
    const next = { title: 'B' };
    expect(mergeMediaCover(null, next)).toBe(next);
    expect(mergeMediaCover({ thumbnail: 'data:image/jpeg;base64,AA' }, null)).toBe(null);
    const complete = { title: 'B', thumbnail: null, thumbnailUrl: null };
    expect(mergeMediaCover({ thumbnail: 'data:image/jpeg;base64,AA' }, complete)).toBe(complete);
  });
});

describe('mergeNotificationAvatars', () => {
  const view = (notifications: Array<{ id: string; avatar?: string | null }>) => ({
    available: true,
    notifications,
  });

  it('fills omitted icons from the previous snapshot', () => {
    const merged = mergeNotificationAvatars(view([{ id: 'n1' }]), new Map([['n1', 'data:image/png;base64,AA']]));
    expect(merged.view?.notifications).toEqual([{ id: 'n1', avatar: 'data:image/png;base64,AA' }]);
    expect([...merged.avatars]).toEqual([['n1', 'data:image/png;base64,AA']]);
  });

  it('learns icons that arrive in full and prunes the rest', () => {
    const cached = new Map([
      ['gone', 'data:image/png;base64,OLD'],
      ['n2', 'data:image/png;base64,KEEP'],
    ]);
    const merged = mergeNotificationAvatars(
      view([
        { id: 'n1', avatar: 'data:image/png;base64,NEW' },
        { id: 'n2' },
      ]),
      cached,
    );
    expect(merged.view?.notifications).toEqual([
      { id: 'n1', avatar: 'data:image/png;base64,NEW' },
      { id: 'n2', avatar: 'data:image/png;base64,KEEP' },
    ]);
    expect([...merged.avatars.keys()].sort()).toEqual(['n1', 'n2']);
  });

  it('does not invent icons for unknown ids or explicit nulls', () => {
    const merged = mergeNotificationAvatars(
      view([
        { id: 'n9' },
        { id: 'n1', avatar: null },
      ]),
      new Map([['n1', 'data:image/png;base64,OLD']]),
    );
    expect(merged.view?.notifications).toEqual([{ id: 'n9' }, { id: 'n1', avatar: null }]);
    expect(merged.avatars.size).toBe(0);
  });

  it('passes the same view through when nothing is missing', () => {
    const input = view([{ id: 'n1', avatar: 'data:image/png;base64,AA' }]);
    const merged = mergeNotificationAvatars(input, new Map());
    expect(merged.view).toBe(input);
    expect(mergeNotificationAvatars(null, new Map())).toEqual({ view: null, avatars: new Map() });
  });
});
