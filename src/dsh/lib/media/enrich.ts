/**
 * Shared media enrichment for the Rust probe result.
 *
 * It normalises the raw payload, projects the timeline between polls, and
 * decides whether seeking is trustworthy. NetEase cover/liked data is resolved
 * in Rust (`vendor::netease`) and arrives already attached to the payload.
 */

import { hostMessage } from '../i18n/index.js';
import type { PluginLocale } from '../settings/index.js';
import type { ProbeMediaResult, PublicMedia } from '../shared/types.js';
import { clamp, finiteNumber } from '../shared/util.js';

/** Smoothed playback position for one track, carried between polls. */
interface ProgressState {
  key: string;
  position: number;
  at: number;
  playing: boolean;
}

/** A seek this adapter just issued; the player needs a moment to catch up. */
interface PendingSeek {
  key: string;
  position: number;
  until: number;
}

/** Whether the current track has ever reported a usable position. */
interface PositionEvidence {
  key: string;
  seen: boolean;
  playing: boolean;
}

/**
 * Artwork accepted for the current track.
 *
 * Some players re-encode the cover on every poll (NetEase hands over a fresh
 * base64 data URL or rotates its cache URL), and a report can briefly drop the
 * cover altogether. Once a track is known to be playing we keep the first
 * artwork it reported, so the phone does not flip through that noise.
 */
interface CoverHold {
  key: string;
  thumbnail: string | null;
  thumbnailUrl: string | null;
  thumbnailType: string | null;
  /** Playback state the previous poll reported; a resume re-reads the cover. */
  playing: boolean;
}

function inlineArtwork(media: Pick<CoverHold, 'thumbnail'>): string {
  const value = media.thumbnail;
  return typeof value === 'string' && value.startsWith('data:') ? value : '';
}

function hasArtwork(media: Pick<CoverHold, 'thumbnail' | 'thumbnailUrl'>): boolean {
  return Boolean(inlineArtwork(media) || media.thumbnailUrl);
}

function coverKey(media: PublicMedia): string {
  return `${mediaKey(media)}|${media.album}`;
}

/** Adopt the artwork `media` reports into `hold`. */
function adoptCover(hold: CoverHold, media: PublicMedia, playing: boolean): void {
  hold.thumbnail = media.thumbnail;
  hold.thumbnailUrl = media.thumbnailUrl;
  hold.thumbnailType = media.thumbnailType;
  hold.playing = playing;
}

/**
 * Ignore artwork noise for the track that is already playing.
 *
 * The artwork is replaced only when the track changes, when playback was paused
 * or resumed in between, when the previous report had no artwork at all, or when
 * an inline (base64) cover upgrades a URL the console cannot load. A plain
 * `http(s)` URL stays while playing: the inline cover only arrives after the
 * player fetched the image, and swapping sources mid-track would flip the
 * artwork on the phone.
 */
function holdCover(hold: CoverHold, media: PublicMedia, playing: boolean): void {
  const key = coverKey(media);
  if (hold.key !== key) {
    hold.key = key;
    adoptCover(hold, media, playing);
    return;
  }

  const unchanged = hold.thumbnail === media.thumbnail && hold.thumbnailUrl === media.thumbnailUrl;
  const resumed = !hold.playing && playing;
  // A URL the browser can open is already on screen; replacing it with a late
  // inline cover would flip the artwork mid-track. Only a URL the console cannot
  // load is worth upgrading to the inline image.
  const unloadableUrl = Boolean(hold.thumbnailUrl) && !/^https?:/i.test(hold.thumbnailUrl ?? '');
  const upgrade = Boolean(inlineArtwork(media)) && !inlineArtwork(hold) && unloadableUrl;
  // Same track, still playing, artwork already known: a different report is the
  // player re-encoding or dropping the cover, not a new song.
  const ignore = playing && !resumed && hasArtwork(hold) && !upgrade;

  if (unchanged) {
    hold.playing = playing;
  } else if (ignore) {
    media.thumbnail = hold.thumbnail;
    media.thumbnailUrl = hold.thumbnailUrl;
    media.thumbnailType = hold.thumbnailType;
    hold.playing = playing;
  } else {
    adoptCover(hold, media, playing);
  }
}

/** Stateful enricher shared by one media adapter. */
export interface MediaEnrichment {
  enrich(result: ProbeMediaResult | null | undefined): Promise<PublicMedia | null>;
  markSeek(key: string, position: number, until?: number): void;
  reset(): void;
}

export function publicMedia(
  result: ProbeMediaResult | null | undefined,
  locale: PluginLocale = 'zh',
): PublicMedia | null {
  const media = result?.media;
  if (!result || !media) return null;
  const provider: PublicMedia['provider'] =
    media.provider === 'private' || media.provider === 'accessibility' ? media.provider : 'system';
  return {
    appId: media.appId || '',
    appName: '',
    title: media.title || hostMessage(locale, 'mediaUntitled'),
    artist: media.artist || '',
    album: media.album || '',
    albumArtist: media.albumArtist || '',
    playbackStatus: media.playbackStatus || 'Closed',
    autoRepeatMode: media.autoRepeatMode || '',
    shuffleActive: Boolean(media.shuffleActive),
    position: Math.max(0, finiteNumber(media.position, 0) || 0),
    startTime: Math.max(0, finiteNumber(media.startTime, 0) || 0),
    endTime: Math.max(0, finiteNumber(media.endTime, 0) || 0),
    minSeekTime: Math.max(0, finiteNumber(media.minSeekTime, 0) || 0),
    maxSeekTime: Math.max(0, finiteNumber(media.maxSeekTime, 0) || 0),
    lastUpdatedAt: finiteNumber(media.lastUpdatedAt, null),
    canPlayPause: media.canPlayPause !== false,
    canNext: media.canNext !== false,
    canPrevious: media.canPrevious !== false,
    canSeek: Boolean(media.canSeek),
    provider,
    providerDetail: media.providerDetail ? String(media.providerDetail) : null,
    thumbnail: media.thumbnail || null,
    thumbnailUrl: media.thumbnailUrl || null,
    thumbnailType: media.thumbnailType || null,
    liked: typeof media.liked === 'boolean' ? media.liked : null,
    canLike: Boolean(media.canLike),
    canSetLiked: Boolean(media.canSetLiked),
    trackId: media.trackId || null,
    estimatedDuration: Boolean(media.estimatedDuration),
    sampledAt: finiteNumber(result.sampledAt, Date.now()) || Date.now(),
  };
}

export function mediaKey(media: PublicMedia | null | undefined): string {
  return `${media?.appId || ''}|${media?.title || ''}|${media?.artist || ''}`;
}

function timelineAnchor(value: number | null, sampledAt: number): number | null {
  const anchor = finiteNumber(value, null);
  if (!anchor || anchor <= 0) return null;
  const age = sampledAt - anchor;
  return age >= -5000 && age <= 6 * 60 * 60 * 1000 ? anchor : null;
}

/**
 * Creates a stateful enricher. One instance per media adapter (the smoothing and
 * "has this player ever reported a position" evidence are per adapter).
 */
export function createMediaEnrichment(
  options: { getLocale?: () => PluginLocale } = {},
): MediaEnrichment {
  let progress: ProgressState | null = null;
  let pendingSeek: PendingSeek | null = null;
  let positionEvidence: PositionEvidence | null = null;
  let cover: CoverHold | null = null;

  async function enrich(result: ProbeMediaResult | null | undefined): Promise<PublicMedia | null> {
    const sampledAt = finiteNumber(result?.sampledAt, Date.now()) || Date.now();
    let media = publicMedia(result, options.getLocale?.() ?? 'zh');
    if (!media) {
      progress = null;
      pendingSeek = null;
      positionEvidence = null;
      cover = null;
      return null;
    }

    const rawStart = Math.max(0, Number(media.startTime) || 0);
    const rawEnd = Math.max(0, Number(media.endTime) || 0);
    const rawPosition = Math.max(0, Number(media.position) || 0);
    const hasTimeline = rawEnd > rawStart && rawEnd > 0;
    const systemProvider = media.provider === 'system';
    const playing = String(media.playbackStatus).toLowerCase() === 'playing';
    const key = mediaKey(media);

    // A seekable flag can be true even when a player never reports a usable
    // position (some older clients do this). Only allow seeking after we have
    // actually seen a non-zero position for this track.
    if (!positionEvidence || positionEvidence.key !== key) {
      positionEvidence = { key, seen: rawPosition > 0.01, playing };
    } else {
      // Replaying the same track from 0 starts a new position session even if
      // the title/artist key is unchanged; do not inherit the old seek grant.
      if (playing && !positionEvidence.playing && rawPosition <= 0.01) positionEvidence.seen = false;
      if (rawPosition > 0.01) positionEvidence.seen = true;
      positionEvidence.playing = playing;
    }
    const hasPositionReport = positionEvidence.seen;
    // Only a complete system session (SMTC/MPRIS/MediaRemote) may seek. The
    // NetEase CDP page supplies progress and transport control, but never a
    // seekable timeline unless the system session explicitly reports one.
    const canSeek =
      Boolean(media.canSeek) && systemProvider && hasTimeline && hasPositionReport;
    const timelineSource: PublicMedia['timelineSource'] = !hasTimeline
      ? 'none'
      : systemProvider
        ? 'smtc'
        : media.provider === 'accessibility'
          ? 'accessibility'
          : 'private';

    media.canSeek = canSeek;
    media.positionReported = hasPositionReport;
    media.timelineSource = timelineSource;
    media.estimatedDuration = false;

    const end = Math.max(0, Number(media.endTime) || 0);
    const start = Math.max(0, Number(media.startTime) || 0);
    const duration = end > start ? end - start : end;
    const clampPosition = (value: number): number =>
      (duration > 0 ? clamp(value, start, start + duration) : Math.max(0, value));

    if (pendingSeek && (pendingSeek.key !== key || sampledAt >= pendingSeek.until)) pendingSeek = null;

    // SMTC timelines report Position at LastUpdatedTime. Project it forward for
    // players that only refresh the timeline a few times per track.
    const anchor = timelineAnchor(media.lastUpdatedAt, sampledAt);
    let reported = rawPosition;
    if (playing && hasTimeline && anchor) reported += (sampledAt - anchor) / 1000;
    reported = clampPosition(reported);

    if (!progress || progress.key !== key) {
      progress = { key, position: reported, at: sampledAt, playing };
    } else {
      const elapsed = progress.playing ? Math.max(0, (sampledAt - progress.at) / 1000) : 0;
      let position = clampPosition(progress.position + elapsed);
      // Treat 0 as "no position report" while playing: several players expose a
      // duration but keep Position at 0, and snapping back would freeze the bar.
      const reportUsable = rawPosition > 0.01;
      if (reportUsable) {
        const delta = reported - position;
        if (Math.abs(delta) > 2.5) position = reported;
        else if (Math.abs(delta) > 0.35) position = clampPosition(position + delta * 0.45);
      }
      if (playing !== progress.playing && reportUsable) position = reported;
      progress = { key, position, at: sampledAt, playing };
    }

    if (pendingSeek) {
      progress = { key, position: clampPosition(pendingSeek.position), at: sampledAt, playing };
    }

    media.position = progress.position;
    media.sampledAt = sampledAt;

    cover ??= { key: '', thumbnail: null, thumbnailUrl: null, thumbnailType: null, playing: false };
    holdCover(cover, media, playing);

    return media;
  }

  /** Hold a requested seek position while the player catches up. */
  function markSeek(key: string, position: number, until: number = Date.now() + 2600): void {
    pendingSeek = { key, position, until };
  }

  function reset(): void {
    progress = null;
    pendingSeek = null;
    positionEvidence = null;
    cover = null;
  }

  return { enrich, markSeek, reset };
}
