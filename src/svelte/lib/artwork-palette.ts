/**
 * Artwork-driven fluid palette and veil for the music page.
 *
 * The page paints a full-bleed colour field instead of blurring the sleeve, so
 * the sampler answers two questions in one pass over the 48x48 sample: which
 * five colours give the fluid depth, and how strongly a uniform veil should
 * cover the result so copy stays readable.
 *
 * Sampling stays deterministic across browsers. The sleeve is rendered into a
 * fixed 512px square and reduced to 48x48 by `boxDownsample`, so each browser's
 * tiny-image resampler cannot decide the palette (Chrome and Firefox disagreed
 * on a 16px sample before this). The 48x48 sample is split into 6x6 tiles and
 * each tile is averaged. The darkest and brightest anchors are picked first,
 * then three farther tiles are added by farthest-point distance in RGB, so a
 * sleeve's dominant hue and its strongest counterpoint both reach the canvas.
 * Every colour is normalised around its own luma towards a target derived from
 * the sleeve's average brightness (contrast 1.12, gain capped at 0.93), and the
 * base is the sleeve average, only slightly darkened. A bright sleeve therefore
 * keeps a bright field instead of collapsing into a fixed dark teal; a dark one
 * stays dark.
 *
 * The veil is derived from the painted field, not from another pass over the
 * cover: the base (with a small chroma term) decides how much a dark theme dims,
 * and the darkest stamp decides how far a light theme lifts towards the light
 * canvas. Cross-origin art taints the canvas, so callers fall back to
 * `FALLBACK_TONE` and the raw image with a CSS blur.
 *
 * Everything runs once per track on a 512px render and 48x48 sample: one
 * `drawImage`, one `getImageData`, one box filter, one pixel walk, 36 tile
 * averages and five 144px stamps. There is no Material Color Utilities pass, no
 * HCT conversion, no k-means and no per-frame sampling.
 */

/** Uniform veil opacity per theme. */
export interface ArtworkTone {
  dark: number;
  light: number;
}

/** Five fluid stamp colors, the field behind them and the veil above them. */
export interface ArtworkPalette {
  /** Five sRGB colors for the fluid stamps, in sampling order. */
  colors: string[];
  /** Opaque field behind the stamps; darker than the stamps. */
  base: string;
  /** Veil alpha for the dark and light themes. */
  tone: ArtworkTone;
}

const DARK_TARGET = 0.09;
const LIGHT_TARGET = 0.63;
/** Linear luminance of #eef2f8, the light theme canvas. */
const LIGHT_CANVAS = 0.885;
const DARK_MIN = 0.08;
const DARK_MAX = 0.72;
const LIGHT_MAX = 0.82;
const SAMPLE_SIZE = 48;
/** Fixed intermediate render; the box filter below owns the 48x48 reduction. */
const SAMPLE_EDGE = 512;
/** Tile grid used to pick representative artwork colors. */
const TILES = 6;
const PALETTE_SIZE = 5;
// Sorted anchor positions: the dark quarter and the bright four-fifths. The
// five-color set stays balanced even when most tiles share one hue.
const DARK_ANCHOR = 0.14;
const BRIGHT_ANCHOR = 0.8;
// Normalize stamps towards the sleeve's own average brightness instead of a
// fixed target: a bright sleeve keeps a bright field, a dark one stays dark.
// The range keeps a near-white cover from glaring and a dark cover from
// collapsing into black.
const TARGET_RATIO = 0.92;
const TARGET_MIN = 96;
const TARGET_MAX = 205;
const CONTRAST = 1.12;
const GAIN_CAP = 0.93;
const CHANNEL_FLOOR = 7;
// The field behind the stamps is the sleeve's average color, only slightly
// darkened. This is what keeps a bright cover from showing a black base
// between the moving stamps.
const BASE_SHADE = 0.35;
const BASE_MIN = 12;
// Saturated colors look brighter than their WCAG luminance; this small term
// keeps neon sleeves from turning into a glare while neutral art is unchanged.
const CHROMA_WEIGHT = 0.12;

/** Safe veil when the canvas is tainted or the cover has no pixels. */
export const FALLBACK_TONE: ArtworkTone = { dark: 0.6, light: 0.7 };

type Rgb = [number, number, number];

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** sRGB luma, matching the relative brightness a palette pick needs. */
function brightness(rgb: Rgb): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function distanceSquared(a: Rgb, b: Rgb): number {
  const red = a[0] - b[0];
  const green = a[1] - b[1];
  const blue = a[2] - b[2];
  return red * red + green * green + blue * blue;
}

function cssColor(rgb: Rgb): string {
  return `rgb(${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])})`;
}

function normalizeColor(rgb: Rgb, target: number): Rgb {
  const value = brightness(rgb);
  const gain = Math.min(GAIN_CAP, target / Math.max(1, value));
  const channel = (input: number) =>
    clamp(CHANNEL_FLOOR + (value + CONTRAST * (input - value)) * gain, 0, 255);
  return [channel(rgb[0]), channel(rgb[1]), channel(rgb[2])];
}

/** Veil strength from the five colors that are actually painted. */
function toneFromColors(colors: Rgb[], base: Rgb): ArtworkTone {
  let darkEnd = Infinity;
  for (const color of colors) {
    const value =
      0.2126 * linearChannel(color[0]) +
      0.7152 * linearChannel(color[1]) +
      0.0722 * linearChannel(color[2]);
    darkEnd = Math.min(darkEnd, value);
  }
  // The dark veil follows the field the stamps sit on, not the brightest
  // highlight: a bright sleeve with a few white clouds should not dim the whole
  // page as if it were a white panel. Saturated fields read brighter than their
  // WCAG luminance, so the same small chroma term is added here.
  const red = base[0] / 255;
  const green = base[1] / 255;
  const blue = base[2] / 255;
  const field =
    0.2126 * linearChannel(base[0]) +
    0.7152 * linearChannel(base[1]) +
    0.0722 * linearChannel(base[2]) +
    (Math.max(red, green, blue) - Math.min(red, green, blue)) * CHROMA_WEIGHT;
  return {
    // `1 - x ** (1 / 2.4)` converts a linear-luminance factor back to an sRGB
    // overlay alpha; black compositing in sRGB is what the veil actually does.
    dark: clamp(
      1 - (DARK_TARGET / Math.max(field, DARK_TARGET)) ** (1 / 2.4),
      DARK_MIN,
      DARK_MAX,
    ),
    light:
      darkEnd >= LIGHT_TARGET
        ? 0
        : clamp((LIGHT_TARGET - darkEnd) / (LIGHT_CANVAS - darkEnd), 0, LIGHT_MAX),
  };
}

/**
 * Pick five fluid colors, a darker field and a uniform veil from a square RGBA
 * sample. Tiles are averaged before ranking so one bright pixel cannot beat a
 * large region. The bright/dark anchors come from the sorted luma list, then
 * farthest-point sampling adds the strongest remaining color contrast. The
 * chosen colors are normalized around their own luma and the field is their
 * average, only slightly darkened; no spatial position is copied into the canvas.
 *
 * The veil is computed afterwards from those five normalized colors, so it
 * describes exactly the field the canvas paints rather than another statistic
 * of the cover.
 */
export function paletteFromPixels(data: ArrayLike<number>, size: number): ArtworkPalette | null {
  if (size < TILES || data.length < size * size * 4) return null;

  const tiles: Rgb[] = [];
  for (let ty = 0; ty < TILES; ty += 1) {
    const top = Math.floor((ty * size) / TILES);
    const bottom = Math.floor(((ty + 1) * size) / TILES);
    for (let tx = 0; tx < TILES; tx += 1) {
      const left = Math.floor((tx * size) / TILES);
      const right = Math.floor(((tx + 1) * size) / TILES);
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const index = (y * size + x) * 4;
          // Transparent corners of a rounded sleeve carry no color.
          if ((data[index + 3] ?? 255) < 8) continue;
          red += data[index];
          green += data[index + 1];
          blue += data[index + 2];
          count += 1;
        }
      }
      if (count) tiles.push([red / count, green / count, blue / count]);
    }
  }
  if (!tiles.length) return null;

  const sorted = [...tiles].sort((a, b) => brightness(a) - brightness(b));
  const chosen: Rgb[] = [];
  const add = (rgb: Rgb | undefined) => {
    if (rgb && chosen.length < PALETTE_SIZE) chosen.push(rgb);
  };
  add(sorted[Math.floor((sorted.length - 1) * DARK_ANCHOR)]);
  add(sorted[Math.floor((sorted.length - 1) * BRIGHT_ANCHOR)]);
  while (chosen.length < PALETTE_SIZE) {
    let best = tiles[0];
    let bestDistance = -1;
    for (const rgb of tiles) {
      let nearest = Infinity;
      for (const picked of chosen) nearest = Math.min(nearest, distanceSquared(rgb, picked));
      // `>` keeps the first tile on a tie, so browsers agree on the order.
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = rgb;
      }
    }
    chosen.push(best);
  }

  // The average of the sampled tiles is the sleeve's own field color. Using it
  // for both the normalization target and the base keeps bright covers bright
  // and dark covers dark; a fixed target made every bright sleeve collapse into
  // a dark teal field.
  const average: Rgb = [0, 0, 0];
  for (const tile of tiles) {
    average[0] += tile[0] / tiles.length;
    average[1] += tile[1] / tiles.length;
    average[2] += tile[2] / tiles.length;
  }
  const target = clamp(brightness(average) * TARGET_RATIO, TARGET_MIN, TARGET_MAX);
  const colors = chosen.map((color) => normalizeColor(color, target));
  const base: Rgb = [
    Math.max(BASE_MIN, Math.round(average[0] * (1 - BASE_SHADE))),
    Math.max(BASE_MIN, Math.round(average[1] * (1 - BASE_SHADE))),
    Math.max(BASE_MIN, Math.round(average[2] * (1 - BASE_SHADE))),
  ];
  return {
    colors: colors.map(cssColor),
    base: cssColor(base),
    tone: toneFromColors(colors, base),
  };
}

/**
 * Area-average a square RGBA buffer down to `target` x `target`.
 *
 * This is deliberately our own filter instead of a second `drawImage`: Chrome
 * and Firefox use different resamplers for a tiny destination, which changed the
 * sampled palette. Averaging in premultiplied sRGB matches a normal image
 * downscale and keeps transparent corners from bleeding dark pixels into the
 * result.
 */
export function boxDownsample(
  data: ArrayLike<number>,
  source: number,
  target: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(target * target * 4);
  if (source <= 0 || target <= 0 || data.length < source * source * 4) return out;
  const scale = source / target;
  for (let ty = 0; ty < target; ty += 1) {
    const top = ty * scale;
    const bottom = (ty + 1) * scale;
    for (let tx = 0; tx < target; tx += 1) {
      const left = tx * scale;
      const right = (tx + 1) * scale;
      let weight = 0;
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let y = Math.floor(top); y < Math.ceil(bottom); y += 1) {
        const wy = Math.min(y + 1, bottom) - Math.max(y, top);
        if (wy <= 0) continue;
        for (let x = Math.floor(left); x < Math.ceil(right); x += 1) {
          const wx = Math.min(x + 1, right) - Math.max(x, left);
          if (wx <= 0) continue;
          const w = wx * wy;
          const index = (y * source + x) * 4;
          const a = (data[index + 3] ?? 255) / 255;
          weight += w;
          alpha += w * a;
          red += w * a * data[index];
          green += w * a * data[index + 1];
          blue += w * a * data[index + 2];
        }
      }
      const index = (ty * target + tx) * 4;
      if (alpha > 0) {
        out[index] = red / alpha;
        out[index + 1] = green / alpha;
        out[index + 2] = blue / alpha;
      }
      out[index + 3] = weight > 0 ? (alpha / weight) * 255 : 0;
    }
  }
  return out;
}

/**
 * Sample a decoded image once: five fluid colors, the field behind them and the
 * uniform veil. The sleeve is rendered at a fixed 512px square and then reduced
 * by `boxDownsample`, so the browser's tiny-image resampler never decides the
 * palette. Cross-origin art taints the canvas, so callers fall back to the full
 * image with a CSS blur and `FALLBACK_TONE`.
 */
export function sampleArtwork(image: CanvasImageSource): ArtworkPalette | null {
  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = document.createElement('canvas');
    canvas.width = SAMPLE_EDGE;
    canvas.height = SAMPLE_EDGE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, SAMPLE_EDGE, SAMPLE_EDGE);
    const source = context.getImageData(0, 0, SAMPLE_EDGE, SAMPLE_EDGE);
    const pixels = boxDownsample(source.data, SAMPLE_EDGE, SAMPLE_SIZE);
    // Release the 1 MB readback buffer before the palette work.
    canvas.width = 0;
    canvas.height = 0;
    return paletteFromPixels(pixels, SAMPLE_SIZE);
  } catch {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    return null;
  }
}
