<script lang="ts">
  import { app } from '../state.svelte';
  import { sourceLabel } from '../format';
  import { t } from '../i18n.svelte';
  import { isPlaying } from '../media';
  import { motion } from '../reduced-motion.svelte';
  import { sampleArtwork, FALLBACK_TONE, type ArtworkTone } from '../artwork-tone';
  import { backdropIn, backdropOut } from '../backdrop';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import Radio from '@lucide/svelte/icons/radio';
  import MusicControls from './MusicControls.svelte';
  import MusicCover from './MusicCover.svelte';

  const payload = $derived(app.media);
  const media = $derived(payload?.media?.media ?? null);
  const volume = $derived(payload?.volume ?? null);
  const playing = $derived(isPlaying(media));
  const thumbnail = $derived(media?.thumbnail || media?.thumbnailUrl || '');
  const source = $derived(media ? String(media.appName || '').trim() || sourceLabel(media.appId) : t('mediaFallback'));

  // Decode the next artwork before showing it: the cover and the palette wash
  // both swap only once the new picture is ready, so a track change never blanks
  // them and the old picture stays until then. The probe keeps the cover's
  // referrer policy, so its image cache entry is reused.
  let coverSrc = $state('');
  let failedSrc = $state('');
  let backdropSrc = $state('');
  let coverPalette = $state<string[]>([]);
  let coverKey = $state(0);
  let sampled = $state(false);
  let coverTone = $state<ArtworkTone>({ ...FALLBACK_TONE });
  $effect(() => {
    const src = thumbnail;
    if (!src) {
      coverSrc = '';
      backdropSrc = '';
      coverPalette = [];
      sampled = false;
      return;
    }
    if (src === coverSrc || src === failedSrc) return;

    const probe = new Image();
    probe.referrerPolicy = 'no-referrer';
    let live = true;
    probe.onload = () => {
      if (!live) return;
      // Sample the sleeve before publishing the swap. The palette wash and its
      // veil are ready on the first frame, so the new track never flashes the
      // fallback tone or the full-resolution artwork.
      const sample = sampleArtwork(probe);
      coverTone = sample.tone ?? FALLBACK_TONE;
      sampled = Boolean(sample.palette);
      coverPalette = sample.palette ?? [];
      backdropSrc = sample.palette ? '' : src;
      coverKey += 1;
      coverSrc = src;
    };
    probe.onerror = () => {
      if (!live) return;
      failedSrc = src;
      coverSrc = '';
      backdropSrc = '';
      coverPalette = [];
      sampled = false;
    };
    probe.src = src;

    return () => {
      live = false;
      // Abort a probe that is still in flight: a cover URL that never answers
      // would otherwise keep its request (and connection) around after the next
      // track has already replaced it.
      probe.removeAttribute('src');
    };
  });

  // Fixed anchors keep the sampled colors from copying the sleeve's shapes.
  // The palette is [seed, accent, accent, accent] from the extractor.
  const wash = $derived.by(() => {
    const [seed, accentA, accentB, accentC] = coverPalette;
    if (!seed) return '';
    return `radial-gradient(75% 85% at 20% 26%, ${accentA}, transparent 72%),
      radial-gradient(72% 82% at 82% 24%, ${accentB}, transparent 72%),
      radial-gradient(85% 85% at 32% 84%, ${accentC}, transparent 74%),
      radial-gradient(80% 82% at 78% 86%, ${seed}, transparent 74%),
      linear-gradient(140deg, ${seed}, ${accentC})`;
  });
  const hasBackdrop = $derived(sampled || Boolean(backdropSrc));

  // Duration 0 is the reduced-motion path: Svelte drops the old layer at once.
  const fade = $derived({ duration: motion.reduced ? 0 : 700 });
</script>

<div class="music-layout">
  <div class="music-ambient" aria-hidden="true">
    <div class="music-spin" class:is-playing={playing && hasBackdrop} class:is-raw={!sampled}>
      {#if hasBackdrop}
        {#key coverKey}
          <div
            class="music-backdrop-layer"
            class:is-raw={!sampled}
            style="--music-veil-dark: {coverTone.dark}; --music-veil-light: {coverTone.light}"
            in:backdropIn={fade}
            out:backdropOut={fade}
          >
            {#if sampled}
              <div class="music-backdrop music-wash" style:background={wash}></div>
            {:else}
              <img
                class="music-backdrop"
                src={backdropSrc}
                alt=""
                draggable="false"
                referrerpolicy="no-referrer"
              />
            {/if}
            <div class="music-veil"></div>
          </div>
        {/key}
      {/if}
    </div>
  </div>

  <div class="music-visual">
    <MusicCover {media} src={coverSrc} />
    <div class="mt-4 flex max-w-full items-center gap-2">
      <Badge
        variant="outline"
        class="h-9 max-w-full gap-2 border-border bg-card/55 px-3.5 text-[14px] font-medium text-muted-foreground backdrop-blur-md"
      >
        <Radio class="size-4 text-brand" strokeWidth={1.8} />
        <span class="truncate">{source}</span>
      </Badge>
    </div>
  </div>

  <MusicControls {payload} {media} {volume} />
</div>

<style>
  .music-ambient {
    position: absolute;
    inset: 0;
    /* Inside the layout, so a portrait page that scrolls still has artwork
       behind its last row; painted below the grid content, inside the
       layout's own stacking context. */
    z-index: -1;
    overflow: hidden;
    background-color: var(--background);
    background-image: radial-gradient(
      95% 100% at 18% 38%,
      color-mix(in srgb, var(--brand) 14%, transparent),
      transparent 64%
    );
    pointer-events: none;
  }

  /* A square of 1.5x the largest viewport side is the cheapest box that still
     covers the page at every rotation: its half-side (0.75vmax) is above the
     page half-diagonal (at most 0.707vmax). Only this transform animates; the
     wash/raw image inside stays put. */
  .music-spin {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 150vmax;
    height: 150vmax;
    margin-top: -75vmax;
    margin-left: -75vmax;
    transform-origin: 50% 50%;
    animation: music-spin 240s linear infinite;
    animation-play-state: paused;
    will-change: transform;
  }

  .music-spin.is-playing {
    animation-play-state: running;
  }

  /* A raw cross-origin fallback still needs room for the CSS blur edge. */
  .music-spin.is-raw {
    width: 200vmax;
    height: 200vmax;
    margin-top: -100vmax;
    margin-left: -100vmax;
  }

  @keyframes music-spin {
    to {
      transform: rotate(1turn);
    }
  }

  /* One layer per cover, crossfaded by lib/backdrop.ts. */
  .music-backdrop-layer {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .music-backdrop {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    /* Tailwind's preflight caps images at their container. Without this the
       raw-image fallback would be clipped to the page width at the edge. */
    max-width: none;
    max-height: none;
    object-fit: cover;
    filter: saturate(1.15) brightness(0.96);
    user-select: none;
  }

  .music-backdrop-layer.is-raw .music-backdrop {
    filter: blur(96px) saturate(1.15) brightness(0.96);
  }

  /* Uniform veil; the tone derived from the sleeve keeps the copy readable
     without painting a separate dark block behind the text column. */
  .music-veil {
    position: absolute;
    inset: 0;
    background: rgb(0 0 0 / var(--music-veil-dark, 0.6));
  }

  :global(body[data-theme='light']) .music-veil {
    background: color-mix(
      in srgb,
      var(--background) calc(var(--music-veil-light, 0.7) * 100%),
      transparent
    );
  }

  .music-layout {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: minmax(0, 0.86fr) minmax(0, 1.14fr);
    align-items: center;
    gap: clamp(22px, 4vw, 52px);
    width: 100%;
    height: 100%;
    padding: clamp(16px, 3vw, 34px) clamp(16px, 3.5vw, 42px);
  }


  @media (prefers-reduced-motion: reduce) {
    .music-spin {
      animation: none;
    }
  }

  .music-visual {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
  }

  .music-visual :global(.cover-shell) {
    width: min(100%, clamp(210px, 43vh, 330px));
    border-radius: clamp(18px, 3vh, 28px);
  }

  @media (max-height: 760px) {
    .music-layout {
      gap: 24px;
      padding: 14px 24px;
    }
  }

  @media (orientation: portrait) {
    .music-layout {
      grid-template-columns: 1fr;
      height: auto;
      min-height: 100%;
      gap: 24px;
      padding: 26px 20px;
    }

    .music-visual :global(.cover-shell) {
      width: min(72vw, 320px);
    }
  }
</style>
