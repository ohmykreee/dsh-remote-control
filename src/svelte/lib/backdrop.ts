import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

export interface BackdropFadeParams {
  duration?: number;
}

function stack(node: Element, zIndex: number): void {
  if (node instanceof HTMLElement) node.style.zIndex = String(zIndex);
}

/**
 * Crossfades the incoming blurred sleeve above the outgoing one.
 *
 * The outgoing layer deliberately holds full opacity for the same duration:
 * Svelte removes it only after its outro finishes, so the incoming layer is
 * already opaque when the old one goes away. Fading both at the same time would
 * briefly lower the combined opacity and let the page canvas show through.
 *
 * The explicit z-index keeps the incoming layer above the outgoing one without
 * relying on DOM order, which Svelte does not guarantee during a keyed swap.
 */
export function backdropIn(
  node: Element,
  { duration = 700 }: BackdropFadeParams = {},
): TransitionConfig {
  stack(node, 2);
  return { duration, easing: cubicOut, css: (t) => `opacity:${t}` };
}

export function backdropOut(
  node: Element,
  { duration = 700 }: BackdropFadeParams = {},
): TransitionConfig {
  stack(node, 1);
  return { duration, css: () => 'opacity:1' };
}
