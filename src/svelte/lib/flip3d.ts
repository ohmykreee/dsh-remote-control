import { cubicInOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

/**
 * Turns an element around its vertical axis with perspective.
 *
 * Svelte's built-in transitions only animate translate, scale and opacity, so the
 * album cover needs this small transition of its own to look like a sleeve
 * turning over. It stays inside the `in:` / `out:` system, which keeps reduced
 * motion handling, outro cleanup and keyed blocks identical to the built-ins.
 *
 * `from` is the angle at the start of an intro, and the end of an outro: the
 * cover passes 90 for the incoming artwork and -90 for the outgoing one, so the
 * two halves read as one turn. Elements rotating past 90° need
 * `backface-visibility: hidden` to disappear instead of showing a mirror image.
 */
export interface Flip3dParams {
  /** Rotation at the start of an intro (or the end of an outro), in degrees. */
  from?: number;
  duration?: number;
  easing?: (t: number) => number;
  /** Distance of the viewer; smaller values turn the card more dramatically. */
  perspective?: number;
}

export function flip3d(
  _node: Element,
  { from = 90, duration = 460, easing = cubicInOut, perspective = 1600 }: Flip3dParams = {},
): TransitionConfig {
  return {
    duration,
    easing,
    css: (t) => `transform: perspective(${perspective}px) rotateY(${(1 - t) * from}deg)`,
  };
}
