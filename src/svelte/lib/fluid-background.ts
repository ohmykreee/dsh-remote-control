/**
 * Low-resolution Canvas2D fluid field for the music page.
 *
 * The renderer follows the reference effect: five radial-gradient stamps ride
 * slow Lissajous paths over a dark field. Their speeds, phases, rotation and
 * squash differ per stamp, so the field never repeats as a rigid rotation. The
 * canvas is deliberately small (448px on the long side) and CSS scales it up
 * behind `blur(24px)`; the blur hides the upscale and keeps the frame cost
 * independent of the phone's resolution.
 *
 * It only draws while the field is wanted: playing, visible on screen (the
 * pager keeps every page mounted, so an IntersectionObserver is required),
 * the document is not hidden, and the component is alive. When motion stops,
 * the last frame stays on screen. A static frame is still drawn after a palette
 * change, a resize or a reduced-motion switch, so the page never falls back to
 * a blank field.
 */

export interface FluidBackgroundOptions {
  /** Five (or fewer) stamp colors; missing slots repeat the list. */
  colors: string[];
  /** Opaque field behind the stamps. */
  base: string;
  /** Whether the caller currently wants motion. */
  moving: boolean;
  /** Long-side pixel budget; 448 matches the reference's balanced setting. */
  edge?: number;
  /** Frame cap; the draw is skipped between frames. */
  fps?: number;
}

export interface FluidBackgroundHandle {
  update(colors: string[], base: string, moving: boolean): void;
  destroy(): void;
}

const STAMP_COUNT = 5;
const STAMP_EDGE = 144;
const DEFAULT_EDGE = 448;
const DEFAULT_FPS = 30;
const DEFAULT_COLORS = ['rgb(72 72 72)', 'rgb(88 88 88)', 'rgb(56 56 56)'];
const DEFAULT_BASE = 'rgb(56 56 56)';

function normalizeColors(input: string[]): string[] {
  const colors = input.filter((color) => typeof color === 'string' && color.length > 0);
  const source = colors.length ? colors : DEFAULT_COLORS;
  return Array.from({ length: STAMP_COUNT }, (_, index) => source[index % source.length]);
}

/** Five pre-rendered radial stamps; one drawImage per stamp per frame. */
function makeStamps(colors: string[]): HTMLCanvasElement[] {
  return colors.map((color) => {
    const tile = document.createElement('canvas');
    tile.width = STAMP_EDGE;
    tile.height = STAMP_EDGE;
    const context = tile.getContext('2d');
    if (context) {
      const center = STAMP_EDGE / 2;
      const gradient = context.createRadialGradient(center, center, 0, center, center, center);
      gradient.addColorStop(0, color);
      gradient.addColorStop(0.32, color);
      gradient.addColorStop(1, 'transparent');
      context.fillStyle = gradient;
      context.fillRect(0, 0, STAMP_EDGE, STAMP_EDGE);
    }
    return tile;
  });
}

export function createFluidBackground(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  options: FluidBackgroundOptions,
): FluidBackgroundHandle {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return { update: () => {}, destroy: () => {} };
  const ctx = context;

  const edge = options.edge ?? DEFAULT_EDGE;
  const fps = Math.max(1, options.fps ?? DEFAULT_FPS);

  let colors = normalizeColors(options.colors);
  let base = options.base || DEFAULT_BASE;
  let moving = options.moving;
  let stamps = makeStamps(colors);
  let phase = 0;
  let width = 0;
  let height = 0;
  let dirty = true;
  let frame = 0;
  let lastTime = 0;
  let nextDraw = 0;
  let destroyed = false;

  const intersectsViewport = (): boolean => {
    const rect = host.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth
    );
  };

  let visible = intersectsViewport();

  const wanted = (): boolean => moving && visible && !document.hidden && !destroyed;

  function draw(): void {
    if (!width || !height) return;
    ctx.fillStyle = base;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillRect(0, 0, width, height);
    // Size the stamps from the narrow axis: a portrait canvas is only ~165px
    // wide at this resolution, so a radius based on the long side lets the last
    // stamp cover every earlier color. 1.2 keeps the blobs large enough to blur
    // into a field without swallowing every earlier color.
    const extent = Math.min(width, height) * 1.2;
    for (let index = 0; index < stamps.length; index += 1) {
      const phaseX = phase * (0.12 + index * 0.014) + index * 2.4;
      const phaseY = phase * (0.105 + index * 0.01) + index * 1.67;
      const x = width * (0.5 + 0.46 * Math.cos(phaseX));
      const y = height * (0.5 + 0.44 * Math.sin(phaseY));
      const radius = extent * (0.62 + 0.1 * Math.sin(phaseY + 0.7));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.5 * Math.sin(phaseX * 0.66 + index));
      ctx.scale(1.3, 0.78 + 0.12 * Math.sin(phaseY));
      ctx.drawImage(stamps[index], -radius, -radius, 2 * radius, 2 * radius);
      ctx.restore();
    }
    dirty = false;
  }

  function tick(time: number): void {
    frame = 0;
    if (!wanted()) return;
    const interval = 1000 / fps;
    if (time + 0.5 < nextDraw) {
      schedule();
      return;
    }
    // A hidden tab or a paused page resets `lastTime`, so the phase never jumps
    // by more than the clamp below when motion resumes.
    const elapsed = lastTime ? Math.min(500, time - lastTime) : 0;
    lastTime = time;
    phase += elapsed / 1000;
    nextDraw = nextDraw > time - interval ? nextDraw + interval : time + interval;
    draw();
    schedule();
  }

  function schedule(): void {
    if (!frame && wanted()) frame = requestAnimationFrame(tick);
  }

  function stop(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    nextDraw = 0;
  }

  function sync(): void {
    if (wanted()) {
      if (!frame) {
        lastTime = 0;
        nextDraw = 0;
        frame = requestAnimationFrame(tick);
      }
      return;
    }
    stop();
    if (dirty) draw();
  }

  function resize(): void {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = rect.width / rect.height;
    const nextWidth = ratio >= 1 ? edge : Math.max(1, Math.round(edge * ratio));
    const nextHeight = ratio >= 1 ? Math.max(1, Math.round(edge / ratio)) : edge;
    if (canvas.width === nextWidth && canvas.height === nextHeight) return;
    canvas.width = nextWidth;
    canvas.height = nextHeight;
    width = nextWidth;
    height = nextHeight;
    dirty = true;
  }

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          resize();
          sync();
        })
      : null;
  resizeObserver?.observe(host);

  // Every console page stays mounted in the horizontal pager; only the visible
  // one should animate. `document.hidden` covers a backgrounded browser tab.
  const intersectionObserver =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            visible = entry ? entry.isIntersecting : true;
            sync();
          },
          { threshold: 0 },
        )
      : null;
  intersectionObserver?.observe(host);

  const onVisibilityChange = (): void => sync();
  document.addEventListener('visibilitychange', onVisibilityChange);

  resize();
  if (!wanted() && dirty) draw();
  sync();

  return {
    update(nextColors: string[], nextBase: string, nextMoving: boolean): void {
      if (destroyed) return;
      const nextPalette = normalizeColors(nextColors);
      const nextField = nextBase || DEFAULT_BASE;
      const paletteChanged =
        nextField !== base || nextPalette.some((color, index) => color !== colors[index]);
      if (paletteChanged) {
        colors = nextPalette;
        base = nextField;
        stamps = makeStamps(colors);
        dirty = true;
      }
      moving = nextMoving;
      if (!wanted() && dirty) draw();
      sync();
    },
    destroy(): void {
      destroyed = true;
      stop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      for (const stamp of stamps) {
        stamp.width = 0;
        stamp.height = 0;
      }
      stamps = [];
      canvas.width = 0;
      canvas.height = 0;
      width = 0;
      height = 0;
    },
  };
}
