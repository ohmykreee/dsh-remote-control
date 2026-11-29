<script lang="ts">
  import type { MediaInfo } from '../types';
  import { t } from '../i18n.svelte';
  import { motion } from '../reduced-motion.svelte';
  import { fade } from 'svelte/transition';
  import { cubicInOut, cubicOut } from 'svelte/easing';
  import { flip3d } from '../flip3d';
  import Music2 from '@lucide/svelte/icons/music-2';

  let { media, src }: { media: MediaInfo | null; src: string } = $props();

  const fallbackText = $derived(media ? t('nowPlaying') : t('nothingPlaying'));
  // The page resolves and decodes `src`; a decode failure there already clears
  // it. A broken render is still possible if the cache drops between the probe
  // and the painted cover, so a local guard hides it for the placeholder.
  let failedSrc = $state('');
  const showArt = $derived(Boolean(src) && src !== failedSrc);

  // Key transitions run from JS, so the global CSS reduced-motion rule cannot
  // shorten them; drop the duration here instead.
  const fadeParams = $derived(motion.reduced ? { duration: 0 } : { duration: 300, easing: cubicOut });
  const turnIn = $derived(
    motion.reduced ? { duration: 0, from: 180 } : { duration: 460, from: 180, easing: cubicInOut },
  );
  const turnOut = $derived(
    motion.reduced ? { duration: 0, from: -180 } : { duration: 460, from: -180, easing: cubicInOut },
  );
</script>

<div class="cover-shell">
  {#if !showArt}
    <div class="cover-surface cover-fallback" in:fade={fadeParams} out:fade={fadeParams}>
      <span class="cover-fallback-icon">
        <Music2 class="size-6" strokeWidth={1.55} />
      </span>
      <span>{fallbackText}</span>
    </div>
  {/if}
  <!-- The key wraps the whole card, not only the artwork, so the border, corners
       and shadow turn with the picture. A block between the key and the card (an
       {#if}, for one) is created and destroyed without intro/outro, so an empty
       card stays mounted and hidden while there is no artwork. -->
  {#key src}
    <div
      class="cover-surface cover-card"
      class:is-empty={!showArt}
      in:flip3d={turnIn}
      out:flip3d={turnOut}
    >
      <img
        class="cover-art"
        src={src || undefined}
        alt={src ? t('albumCover') : ''}
        draggable="false"
        referrerpolicy="no-referrer"
        onerror={() => (failedSrc = src)}
      />
    </div>
  {/key}
</div>

<style>
  /* Layout box only: the card carries the chrome, and inherits the radius from
     here so a page can resize the cover without knowing the card markup. */
  .cover-shell {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 22px;
  }

  .cover-surface {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--brand) 15%, var(--border));
    border-radius: inherit;
    background:
      radial-gradient(90% 90% at 30% 18%, color-mix(in srgb, var(--brand) 22%, transparent), transparent 62%),
      var(--surface-2);
    box-shadow: 0 24px 60px rgb(0 0 0 / 28%);
  }

  .cover-card {
    backface-visibility: hidden;
  }

  .cover-card.is-empty {
    visibility: hidden;
  }

  .cover-art {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cover-fallback {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--muted-foreground);
    font-size: 10px;
    letter-spacing: 0.02em;
  }

  .cover-fallback-icon {
    display: grid;
    width: 48px;
    height: 48px;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--brand) 20%, transparent);
    border-radius: 15px;
    background: var(--brand-soft);
    color: var(--brand);
  }
</style>
