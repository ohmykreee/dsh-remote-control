<script lang="ts">
  import { app } from '../state.svelte';
  import { sourceLabel } from '../format';
  import { t } from '../i18n.svelte';
  import { isPlaying } from '../media';
  import { motion } from '../reduced-motion.svelte';
  import { sampleArtwork, FALLBACK_TONE, type ArtworkTone } from '../artwork-palette';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { fade } from 'svelte/transition';
  import Radio from '@lucide/svelte/icons/radio';
  import MusicControls from './MusicControls.svelte';
  import MusicCover from './MusicCover.svelte';
  import MusicFluid from './MusicFluid.svelte';

  const payload = $derived(app.media);
  const media = $derived(payload?.media?.media ?? null);
  const volume = $derived(payload?.volume ?? null);
  const playing = $derived(isPlaying(media));
  const thumbnail = $derived(media?.thumbnail || media?.thumbnailUrl || '');
  const source = $derived(media ? String(media.appName || '').trim() || sourceLabel(media.appId) : t('mediaFallback'));

  // Decode the next artwork before showing it: the cover and the fluid field
  // both swap only once the new picture is ready, so a track change never
  // blanks them and the old picture stays until then. The probe keeps the
  // cover's referrer policy, so its image cache entry is reused.
  let coverSrc = $state('');
  let failedSrc = $state('');
  let backdropSrc = $state('');
  let coverPalette = $state<string[]>([]);
  let coverBase = $state('');
  let coverKey = $state(0);
  let sampled = $state(false);
  let coverTone = $state<ArtworkTone>({ ...FALLBACK_TONE });
  $effect(() => {
    const src = thumbnail;
    if (!src) {
      coverSrc = '';
      backdropSrc = '';
      coverPalette = [];
      coverBase = '';
      coverTone = { ...FALLBACK_TONE };
      sampled = false;
      return;
    }
    if (src === coverSrc || src === failedSrc) return;

    const probe = new Image();
    probe.referrerPolicy = 'no-referrer';
    let live = true;
    probe.onload = () => {
      if (!live) return;
      // Sample the sleeve before publishing the swap. The fluid palette is
      // ready on the first frame, so the new track never flashes the fallback
      // art or the full-resolution artwork.
      const palette = sampleArtwork(probe);
      sampled = Boolean(palette);
      coverPalette = palette?.colors ?? [];
      coverBase = palette?.base ?? '';
      coverTone = palette?.tone ?? FALLBACK_TONE;
      backdropSrc = palette ? '' : src;
      coverKey += 1;
      coverSrc = src;
    };
    probe.onerror = () => {
      if (!live) return;
      failedSrc = src;
      coverSrc = '';
      backdropSrc = '';
      coverPalette = [];
      coverBase = '';
      coverTone = { ...FALLBACK_TONE };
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

  const hasBackdrop = $derived(sampled || Boolean(backdropSrc));
  // The canvas stops on pause and when the OS asks for reduced motion; it also
  // pauses itself while the page is outside the pager viewport or the tab is
  // hidden.
  const moving = $derived(playing && !motion.reduced);

  // Duration 0 is the reduced-motion path: Svelte drops the old layer at once.
  const fadeParams = $derived({ duration: motion.reduced ? 0 : 700 });
</script>

<div class="music-layout">
  <div class="music-ambient" aria-hidden="true">
    {#if hasBackdrop}
      {#key coverKey}
        <div
          class="music-backdrop-layer"
          class:is-raw={!sampled}
          style="--music-base: {coverBase || '#383838'}; --music-veil-dark: {coverTone.dark}; --music-veil-light: {coverTone.light}"
          transition:fade={fadeParams}
        >
          {#if sampled}
            <MusicFluid colors={coverPalette} base={coverBase} {moving} />
          {:else}
            <img
              class="music-backdrop"
              src={backdropSrc}
              alt=""
              draggable="false"
              referrerpolicy="no-referrer"
            />
          {/if}
          <div class="music-scrim"></div>
        </div>
      {/key}
    {/if}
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

  /* One layer per cover, crossfaded by Svelte's built-in fade on the keyed
     block. The base is painted here so the first canvas frame and a raw
     fallback share one background. */
  .music-backdrop-layer {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--music-base, transparent);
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

  /* Cross-origin art cannot be sampled, so the sleeve itself carries the
     colour. The scale keeps the CSS blur's transparent rim outside the layer. */
  .music-backdrop-layer.is-raw .music-backdrop {
    filter: blur(64px) saturate(1.15) brightness(0.96);
    transform: scale(1.25);
  }

  /* The veil is derived from the five extracted colors, not from another pass
     over the cover. Dark themes dim by the dark alpha; light themes lift
     towards the page canvas by the light alpha. It lives inside the keyed
     layer, so it crossfades with the artwork instead of snapping ahead of it. */
  .music-scrim {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
    background: rgb(0 0 0 / var(--music-veil-dark, 0.6));
  }

  :global(body[data-theme='light']) .music-scrim {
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
