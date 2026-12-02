import { describe, expect, it } from 'vitest';
import {
  boxDownsample,
  paletteFromPixels,
  type ArtworkPalette,
  type ArtworkTone,
} from '../../src/svelte/lib/artwork-palette.ts';

function frame(rgba: [number, number, number, number], pixels = 64): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let index = 0; index < pixels; index += 1) data.set(rgba, index * 4);
  return data;
}

/** Paint a square sample with one color per 6x6 tile cell. */
function tiles(size: number, colorAt: (column: number, row: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(size * size * 4);
  const cell = size / 6;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [red, green, blue] = colorAt(Math.floor(x / cell), Math.floor(y / cell));
      data.set([red, green, blue, 255], (y * size + x) * 4);
    }
  }
  return data;
}

function toneFrom(rgba: [number, number, number, number], pixels = 36): ArtworkTone | null {
  return paletteFromPixels(frame(rgba, pixels), 6)?.tone ?? null;
}

describe('ArtworkPalette.tone', () => {
  it('rejects empty and fully transparent samplings', () => {
    expect(paletteFromPixels([], 6)).toBeNull();
    expect(paletteFromPixels(frame([255, 255, 255, 0]), 6)).toBeNull();
  });

  it('keeps a black sleeve vivid and lifts it for the light theme', () => {
    const tone = toneFrom([0, 0, 0, 255]);
    expect(tone).not.toBeNull();
    expect(tone?.dark).toBeCloseTo(0.08, 5);
    // A black sleeve keeps a dark field; the light theme lifts it towards the
    // light canvas.
    expect(tone?.light).toBeGreaterThan(0.7);
    expect(tone?.light).toBeLessThan(0.72);
  });

  it('dims a white sleeve without hiding its bright field', () => {
    const tone = toneFrom([255, 255, 255, 255]);
    expect(tone).not.toBeNull();
    // Adaptive normalization keeps the white sleeve bright, so the dark veil
    // is stronger; the light theme leaves the already-bright field alone.
    expect(tone?.dark).toBeGreaterThan(0.4);
    expect(tone?.dark).toBeLessThan(0.5);
    expect(tone?.light).toBe(0);
  });

  it('dims a saturated sleeve more than a neutral one at the same luminance', () => {
    const red = toneFrom([255, 0, 0, 255]);
    const grey = toneFrom([128, 128, 128, 255]);
    expect(red?.dark ?? 0).toBeGreaterThan(grey?.dark ?? 1);
  });

  it('dims a bright sleeve more than a dark one', () => {
    const dark = toneFrom([10, 10, 10, 255]);
    const bright = toneFrom([250, 240, 210, 255]);
    expect(bright?.dark ?? 0).toBeGreaterThan(dark?.dark ?? 1);
    expect(bright?.light ?? 1).toBeLessThan(dark?.light ?? 0);
  });

  it('keeps a mid-grey field readable without a strong dim', () => {
    const tone = toneFrom([128, 128, 128, 255]);
    // The field is already mid-dark, so white copy needs almost no extra dim;
    // the light theme still lifts it for dark copy.
    expect(tone?.dark).toBeCloseTo(0.08, 5);
    expect(tone?.light).toBeGreaterThan(0.55);
    expect(tone?.light).toBeLessThan(0.68);
  });

  it('ignores transparent pixels when a sleeve has rounded corners', () => {
    const data = new Uint8ClampedArray(36 * 4);
    for (let index = 18; index < 36; index += 1) data.set([250, 240, 210, 255], index * 4);
    const half = paletteFromPixels(data, 6)?.tone;
    const full = toneFrom([250, 240, 210, 255]);
    expect(half?.dark).toBeCloseTo(full?.dark ?? 0, 3);
    expect(half?.light).toBeCloseTo(full?.light ?? 0, 3);
  });

  it('keeps both veils inside their usable range', () => {
    for (const level of [0, 1, 32, 64, 128, 200, 254, 255]) {
      const tone = toneFrom([level, level, level, 255]);
      expect(tone?.dark).toBeGreaterThanOrEqual(0.08);
      expect(tone?.dark).toBeLessThanOrEqual(0.72);
      expect(tone?.light).toBeGreaterThanOrEqual(0);
      expect(tone?.light).toBeLessThanOrEqual(0.82);
    }
  });
});

describe('boxDownsample', () => {
  it('area-averages opaque colors into the target cells', () => {
    const source = 4;
    const data = new Uint8ClampedArray(source * source * 4);
    const set = (x: number, y: number, rgba: [number, number, number, number]) => {
      data.set(rgba, (y * source + x) * 4);
    };
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) set(x, y, [255, 0, 0, 255]);
      for (let x = 2; x < 4; x += 1) set(x, y, [0, 255, 0, 255]);
    }
    for (let y = 2; y < 4; y += 1) {
      for (let x = 0; x < 2; x += 1) set(x, y, [0, 0, 255, 255]);
      for (let x = 2; x < 4; x += 1) set(x, y, [255, 255, 255, 255]);
    }
    expect(Array.from(boxDownsample(data, source, 2))).toEqual([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 255,
    ]);
  });

  it('weights alpha so transparent pixels do not darken the color', () => {
    const data = new Uint8ClampedArray(2 * 2 * 4);
    data.set([255, 0, 0, 255], 0);
    expect(Array.from(boxDownsample(data, 2, 1))).toEqual([255, 0, 0, 64]);
  });
});

function parseRgb(color: string): [number, number, number] {
  const match = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(color);
  if (!match) throw new Error(`not an rgb() color: ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function luma([red, green, blue]: [number, number, number]): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function averageLuma(palette: ArtworkPalette): number {
  const values = palette.colors.map((color) => luma(parseRgb(color)));
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

describe('paletteFromPixels', () => {
  it('returns five colors and a darker field', () => {
    const palette = paletteFromPixels(frame([255, 0, 0, 255]), 6);
    expect(palette).not.toBeNull();
    expect(palette?.colors).toHaveLength(5);
    expect(palette?.colors.every((color) => /^rgb\(\d+ \d+ \d+\)$/.test(color))).toBe(true);
    expect(luma(parseRgb(palette!.base))).toBeLessThan(averageLuma(palette!));
  });

  it('keeps two very different sleeve hues', () => {
    const data = tiles(12, (_column, row) => (row < 3 ? [255, 0, 0] : [0, 0, 255]));
    const colors = paletteFromPixels(data, 12)?.colors ?? [];
    expect(colors).toHaveLength(5);
    const reds = colors.filter((color) => {
      const [red, green, blue] = parseRgb(color);
      return red > green + 60 && red > blue + 60;
    });
    const blues = colors.filter((color) => {
      const [red, green, blue] = parseRgb(color);
      return blue > red + 60 && blue > green + 60;
    });
    expect(reds.length).toBeGreaterThan(0);
    expect(blues.length).toBeGreaterThan(0);
  });

  it('builds a neutral field for a grayscale sleeve', () => {
    const palette = paletteFromPixels(frame([128, 128, 128, 255]), 6);
    expect(palette).not.toBeNull();
    for (const color of palette!.colors) {
      const [red, green, blue] = parseRgb(color);
      expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThanOrEqual(1);
    }
    const [red, green, blue] = parseRgb(palette!.base);
    expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThanOrEqual(1);
    expect(luma([red, green, blue])).toBeLessThan(128);
  });

  it('keeps a white sleeve bright without a pure-white glare', () => {
    const palette = paletteFromPixels(frame([255, 255, 255, 255]), 6);
    expect(palette).not.toBeNull();
    for (const color of palette!.colors) {
      expect(Math.max(...parseRgb(color))).toBeLessThan(255);
    }
    // The base follows the sleeve average (65%), not a fixed dark shade.
    expect(luma(parseRgb(palette!.base))).toBeGreaterThan(150);
  });

  it('is deterministic for the same sampling', () => {
    const data = tiles(12, (column, row) => [column * 42, row * 42, 255 - column * 30]);
    expect(paletteFromPixels(data, 12)).toEqual(paletteFromPixels(data, 12));
  });

  it('rejects empty, too-short, and fully transparent samplings', () => {
    expect(paletteFromPixels([], 6)).toBeNull();
    expect(paletteFromPixels(new Uint8ClampedArray(10), 6)).toBeNull();
    expect(paletteFromPixels(new Uint8ClampedArray(6 * 6 * 4), 6)).toBeNull();
  });
});
