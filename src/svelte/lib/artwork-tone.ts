/**
 * Artwork-driven palette wash and veil for the music page.
 *
 * A fixed tint cannot keep the copy readable on both a near-black and a
 * near-white cover, so two percentiles of the sampled linear luminance drive a
 * uniform veil:
 *
 * - dark theme: the veil darkens the bright end of the cover until white text
 *   keeps its contrast, while a dark cover stays vivid;
 * - light theme: the veil lifts the dark end towards the light canvas so dark
 *   text keeps its contrast, while a bright cover barely changes.
 *
 * The wash follows Material You's extraction step instead of blurring the
 * sleeve. The 16x16 sample is bucketed into 24 hue bins and three chroma bands,
 * and each bucket is averaged; Material Color Utilities' `Score` ranks those
 * averages by local hue population and chroma, which yields a seed plus up to
 * three accents that are actually present in the artwork. Sleeves with fewer
 * distinct hues get the missing accents derived from the seed in HCT (same-hue
 * and +/-24 degree tonal steps), and a grayscale sleeve falls back to a neutral
 * tonal ramp. The four colors are placed at fixed gradient anchors rather than
 * at their sampled positions, so a sleeve's horizontal bands or shapes never
 * turn into streaks.
 *
 * Everything runs once per track on 256 pixels: one hue/chroma histogram, one
 * `Score` pass over its averages, and no full-resolution blur or per-frame
 * work. Saturated colors read brighter than their WCAG luminance, so the
 * bright-end sample adds a small chroma term.
 */

import {
  Hct,
  Score,
  argbFromRgb,
  blueFromArgb,
  greenFromArgb,
  redFromArgb,
} from '@material/material-color-utilities';

/** Veil opacity per theme; applied over the color wash. */
export interface ArtworkTone {
  dark: number;
  light: number;
}

/** The sampled sleeve: palette colors plus the tone that keeps copy readable. */
export interface ArtworkSample {
  tone: ArtworkTone | null;
  /** Four sRGB colors: the seed first, then accents from lightest to darkest. */
  palette: string[] | null;
}

const DARK_TARGET = 0.09;
const LIGHT_TARGET = 0.63;
/** Linear luminance of #eef2f8, the light theme canvas. */
const LIGHT_CANVAS = 0.885;
const DARK_MIN = 0.08;
const DARK_MAX = 0.72;
const LIGHT_MAX = 0.82;
const SAMPLE_SIZE = 16;
const PALETTE_SIZE = 4;
/** Sentinel `Score` returns when no color passes its chroma/population filter. */
const NO_COLOR = 0;
const MIN_TONE = 10;
const MAX_TONE = 90;
// Neutral sleeves may keep a wider tonal range than a derived chromatic
// accent: a near-white cover should stay near-white instead of turning grey.
const NEUTRAL_MIN_TONE = 4;
const NEUTRAL_MAX_TONE = 96;
// Saturated colors look brighter than their WCAG luminance; this small term
// keeps neon sleeves from turning into a glare while neutral art is unchanged.
const CHROMA_WEIGHT = 0.12;
// Coarse deterministic quantizer: 24 hue bins x three chroma bands. Material's
// Celebi quantizer is overkill for a 256-pixel sample and its k-means start is
// randomised; this histogram averages each bin and lets `Score` rank the
// averages. A bin narrower than 15 degrees would split one sleeve colour across
// entries, a wider one would merge adjacent accents.
const HUE_BINS = 24;
const CHROMA_EDGES = [20, 50] as const;
// HCT accents derived from the seed when the sleeve has fewer than four
// suitable colors. Same-hue tonal steps first, then adjacent hues at 24
// degrees, so a monochrome sleeve keeps its colour instead of turning into a
// muddy secondary hue.
const DERIVED_ACCENTS = [
  { hue: 0, chroma: 0.9, tone: 18 },
  { hue: 24, chroma: 0.85, tone: -4 },
  { hue: -24, chroma: 0.95, tone: 22 },
  { hue: 48, chroma: 0.7, tone: 10 },
  { hue: -48, chroma: 0.7, tone: -12 },
  { hue: 72, chroma: 0.55, tone: 24 },
  { hue: -72, chroma: 0.5, tone: -12 },
];
// Neutral ramp for grayscale sleeves: alternating light/dark steps. The
// clamp below can collapse several steps onto the same tone at the ends, so
// the loop also enforces a minimum tone gap.
const NEUTRAL_TONES = [6, -6, 12, -12, 18, -18];
const NEUTRAL_TONE_GAP = 4;

/** Safe tone when the canvas is tainted or the cover has no pixels. */
export const FALLBACK_TONE: ArtworkTone = { dark: 0.6, light: 0.7 };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function quantile(sorted: Float64Array, fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.floor(fraction * (sorted.length - 1)));
  return sorted[index];
}

/**
 * Tone from RGBA pixel data. Exported separately from the canvas path so the
 * maths stays testable without a DOM.
 */
export function toneFromPixels(data: ArrayLike<number>): ArtworkTone | null {
  const pixels = Math.floor(data.length / 4);
  if (!pixels) return null;

  const luminance: number[] = [];
  const weighted: number[] = [];
  for (let index = 0; index < pixels; index += 1) {
    const base = index * 4;
    // Transparent corners of a rounded sleeve carry no color; skip them.
    if ((data[base + 3] ?? 255) < 8) continue;
    const red = data[base] / 255;
    const green = data[base + 1] / 255;
    const blue = data[base + 2] / 255;
    const value =
      0.2126 * linearChannel(data[base]) +
      0.7152 * linearChannel(data[base + 1]) +
      0.0722 * linearChannel(data[base + 2]);
    luminance.push(value);
    weighted.push(value + (Math.max(red, green, blue) - Math.min(red, green, blue)) * CHROMA_WEIGHT);
  }
  if (!luminance.length) return null;

  const darkEnd = quantile(Float64Array.from(luminance).sort(), 0.1);
  const brightEnd = quantile(Float64Array.from(weighted).sort(), 0.9);

  return {
    // `1 - x ** (1 / 2.4)` converts a linear-luminance factor back to an sRGB
    // overlay alpha; black compositing in sRGB is what the veil actually does.
    dark: clamp(
      1 - (DARK_TARGET / Math.max(brightEnd, DARK_TARGET)) ** (1 / 2.4),
      DARK_MIN,
      DARK_MAX,
    ),
    light:
      darkEnd >= LIGHT_TARGET
        ? 0
        : clamp((LIGHT_TARGET - darkEnd) / (LIGHT_CANVAS - darkEnd), 0, LIGHT_MAX),
  };
}

function cssColor(argb: number): string {
  return `rgb(${redFromArgb(argb)} ${greenFromArgb(argb)} ${blueFromArgb(argb)})`;
}

function pushUnique(colors: number[], argb: number): void {
  if (colors.length < PALETTE_SIZE && !colors.includes(argb)) colors.push(argb);
}

/**
 * Palette for the wash. The seed and accents are not placed back at their
 * sampled positions: fixed gradient anchors keep the cover's shapes out of the
 * page. Runs once per track over the 16x16 sample, never over the full image.
 */
export function paletteFromPixels(data: ArrayLike<number>, size: number): string[] | null {
  if (size < 2 || data.length < size * size * 4) return null;

  const bins = new Map<
    number,
    { count: number; red: number; green: number; blue: number }
  >();
  let red = 0;
  let green = 0;
  let blue = 0;
  let opaque = 0;
  for (let index = 0; index < size * size; index += 1) {
    const base = index * 4;
    // Transparent corners of a rounded sleeve carry no color; skip them.
    if ((data[base + 3] ?? 255) < 8) continue;
    const r = data[base];
    const g = data[base + 1];
    const b = data[base + 2];
    const hct = Hct.fromInt(argbFromRgb(r, g, b));
    const hueBin = Math.min(HUE_BINS - 1, Math.floor((hct.hue / 360) * HUE_BINS));
    const chromaBin =
      hct.chroma < CHROMA_EDGES[0] ? 0 : hct.chroma < CHROMA_EDGES[1] ? 1 : 2;
    const key = hueBin * 3 + chromaBin;
    const bin = bins.get(key) ?? { count: 0, red: 0, green: 0, blue: 0 };
    bin.count += 1;
    bin.red += r;
    bin.green += g;
    bin.blue += b;
    bins.set(key, bin);
    red += r;
    green += g;
    blue += b;
    opaque += 1;
  }
  if (!opaque) return null;

  // Average each bin before ranking: a single bright pixel must not beat a
  // large, representative region just because its chroma is high.
  const quantized = new Map<number, number>();
  for (const bin of bins.values()) {
    const color = argbFromRgb(
      Math.round(bin.red / bin.count),
      Math.round(bin.green / bin.count),
      Math.round(bin.blue / bin.count),
    );
    quantized.set(color, (quantized.get(color) ?? 0) + bin.count);
  }

  const colors: number[] = [];
  const ranked = Score.score(quantized, {
    desired: PALETTE_SIZE,
    fallbackColorARGB: NO_COLOR,
  });

  if (ranked[0] === NO_COLOR) {
    // No chromatic cluster: keep the sleeve's neutral tone and build a tonal
    // ramp instead of inventing a hue.
    const average = argbFromRgb(
      Math.round(red / opaque),
      Math.round(green / opaque),
      Math.round(blue / opaque),
    );
    const base = Hct.fromInt(average);
    const tones = [base.tone];
    pushUnique(colors, average);
    for (const offset of NEUTRAL_TONES) {
      const tone = clamp(base.tone + offset, NEUTRAL_MIN_TONE, NEUTRAL_MAX_TONE);
      if (tones.some((used) => Math.abs(used - tone) < NEUTRAL_TONE_GAP)) continue;
      tones.push(tone);
      pushUnique(colors, Hct.from(base.hue, base.chroma * 0.7, tone).toInt());
    }
  } else {
    const seed = Hct.fromInt(ranked[0]);
    for (const color of ranked) pushUnique(colors, color);

    // `Score` returns fewer than four colors when the sleeve only has one or
    // two distinct hues; fill the rest from the seed in HCT so a single-hue
    // cover still gets a rich wash.
    for (const accent of DERIVED_ACCENTS) {
      if (colors.length === PALETTE_SIZE) break;
      const hue = (((seed.hue + accent.hue) % 360) + 360) % 360;
      pushUnique(
        colors,
        Hct.from(
          hue,
          seed.chroma * accent.chroma,
          clamp(seed.tone + accent.tone, MIN_TONE, MAX_TONE),
        ).toInt(),
      );
    }
  }

  // Defensive fill: HCT gamut mapping can collapse two derived colors into
  // one, and a palette shorter than four would break the wash.
  for (const tone of [30, 50, 70, 20, 80]) {
    if (colors.length === PALETTE_SIZE) break;
    pushUnique(colors, Hct.from(0, 0, tone).toInt());
  }

  if (colors.length !== PALETTE_SIZE) return null;

  // Place the lightest accent at the first gradient anchor and the darkest at
  // the bottom: the wash reads as a soft top light and a grounded base instead
  // of scattering brightness arbitrarily. The seed stays the base color.
  const [seedColor, ...accents] = colors;
  accents.sort((a, b) => Hct.fromInt(b).tone - Hct.fromInt(a).tone);

  return [seedColor, ...accents].map(cssColor);
}

/**
 * Sample a decoded image once: its tone and palette. Cross-origin art taints
 * the canvas, so callers fall back to the full image with a CSS blur.
 */
export function sampleArtwork(image: CanvasImageSource): ArtworkSample {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return { tone: null, palette: null };
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const pixels = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return {
      tone: toneFromPixels(pixels.data),
      palette: paletteFromPixels(pixels.data, SAMPLE_SIZE),
    };
  } catch {
    return { tone: null, palette: null };
  }
}
