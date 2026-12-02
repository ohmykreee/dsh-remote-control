<script lang="ts">
  import { onMount } from 'svelte';
  import { createFluidBackground, type FluidBackgroundHandle } from '../fluid-background';

  let {
    colors,
    base,
    moving,
  }: { colors: string[]; base: string; moving: boolean } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let host: HTMLDivElement | undefined = $state();
  let renderer = $state.raw<FluidBackgroundHandle | undefined>(undefined);

  onMount(() => {
    if (!canvas || !host) return;
    const handle = createFluidBackground(canvas, host, { colors, base, moving });
    renderer = handle;
    return () => {
      renderer = undefined;
      handle.destroy();
    };
  });

  $effect(() => {
    const handle = renderer;
    if (!handle) return;
    // Read the props here so a track change or a play/pause switch reaches the
    // canvas without recreating it.
    handle.update(colors, base, moving);
  });
</script>

<div class="music-fluid" bind:this={host} aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .music-fluid {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  /* The 96px overscan keeps the 24px blur from showing a transparent rim. The
     canvas is low resolution on purpose; the blur hides the upscale. */
  canvas {
    position: absolute;
    inset: -96px;
    display: block;
    width: calc(100% + 192px);
    height: calc(100% + 192px);
    filter: blur(24px) saturate(1.15);
  }
</style>
