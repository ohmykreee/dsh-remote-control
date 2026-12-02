import { describe, expect, it } from 'vitest';
import { boxDownsample, paletteFromPixels, toneFromPixels } from '../../src/svelte/lib/artwork-tone.ts';

function frame(rgba: [number, number, number, number], pixels = 64): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let index = 0; index < pixels; index += 1) data.set(rgba, index * 4);
  return data;
}

describe('toneFromPixels', () => {
  it('rejects empty and fully transparent samplings', () => {
    expect(toneFromPixels([])).toBeNull();
    expect(toneFromPixels(frame([255, 255, 255, 0]))).toBeNull();
  });

  it('keeps a black sleeve vivid and lifts it for the light theme', () => {
    const tone = toneFromPixels(frame([0, 0, 0, 255]));
    expect(tone).not.toBeNull();
    expect(tone?.dark).toBeCloseTo(0.08, 5);
    expect(tone?.light).toBeCloseTo(0.63 / 0.885, 5);
  });

  it('dims a white sleeve for dark themes and leaves light themes alone', () => {
    const tone = toneFromPixels(frame([255, 255, 255, 255]));
    expect(tone).not.toBeNull();
    expect(tone?.dark).toBeGreaterThan(0.6);
    expect(tone?.dark).toBeLessThan(0.65);
    expect(tone?.light).toBe(0);
  });

  it('dims a saturated sleeve more than a neutral one at the same luminance', () => {
    const red = toneFromPixels(frame([255, 0, 0, 255]));
    const grey = toneFromPixels(frame([128, 128, 128, 255]));
    expect(red?.dark ?? 0).toBeGreaterThan(grey?.dark ?? 1);
  });

  it('dims a bright sleeve more than a dark one', () => {
    const dark = toneFromPixels(frame([10, 10, 10, 255]));
    const bright = toneFromPixels(frame([250, 240, 210, 255]));
    expect(bright?.dark ?? 0).toBeGreaterThan(dark?.dark ?? 1);
    expect(bright?.light ?? 1).toBeLessThan(dark?.light ?? 0);
  });

  it('lands a mid-grey sleeve between the two extremes', () => {
    const tone = toneFromPixels(frame([128, 128, 128, 255]));
    expect(tone?.dark).toBeGreaterThan(0.25);
    expect(tone?.dark).toBeLessThan(0.36);
    expect(tone?.light).toBeGreaterThan(0.55);
    expect(tone?.light).toBeLessThan(0.68);
  });

  it('ignores transparent pixels when a sleeve has rounded corners', () => {
    const data = new Uint8ClampedArray(64 * 4);
    for (let index = 32; index < 64; index += 1) data.set([250, 240, 210, 255], index * 4);
    expect(toneFromPixels(data)).toEqual(toneFromPixels(frame([250, 240, 210, 255], 32)));
  });

  it('keeps both veils inside their usable range', () => {
    for (const level of [0, 1, 32, 64, 128, 200, 254, 255]) {
      const tone = toneFromPixels(frame([level, level, level, 255]));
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

describe('paletteFromPixels', () => {
  it('returns the seed followed by three accents', () => {
    const palette = paletteFromPixels(frame([255, 0, 0, 255]), 8) ?? [];
    expect(palette).toHaveLength(4);
    expect(palette[0]).toBe('rgb(255 0 0)');
    for (const color of palette) {
      expect(color).toMatch(/^rgb\(\d{1,3} \d{1,3} \d{1,3}\)$/);
    }
    expect(new Set(palette).size).toBe(4);
  });

  it('keeps a second sleeve hue as an accent', () => {
    const size = 4;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < size; x += 1) data.set([255, 0, 0, 255], (y * size + x) * 4);
    }
    for (let y = 2; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) data.set([0, 0, 255, 255], (y * size + x) * 4);
    }
    const colors = (paletteFromPixels(data, size) ?? []).map(parseRgb);
    expect(colors.some(([red, green, blue]) => red > 200 && green < 80 && blue < 80)).toBe(true);
    expect(colors.some(([red, green, blue]) => blue > 200 && red < 80 && green < 80)).toBe(true);
  });

  it('builds a neutral ramp for a grayscale sleeve', () => {
    const palette = paletteFromPixels(frame([128, 128, 128, 255]), 8) ?? [];
    expect(palette).toHaveLength(4);
    expect(palette[0]).toBe('rgb(128 128 128)');
    expect(new Set(palette).size).toBe(4);
    for (const color of palette) {
      const channels = parseRgb(color);
      expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(2);
    }
  });

  it('keeps a monochrome sleeve in its own hue family', () => {
    const palette = paletteFromPixels(frame([0, 0, 255, 255]), 8) ?? [];
    expect(palette).toHaveLength(4);
    for (const color of palette) {
      const [red, green, blue] = parseRgb(color);
      expect(blue).toBeGreaterThan(red);
      expect(blue).toBeGreaterThan(green);
    }
  });

  it('ramps a white sleeve away from pure white', () => {
    const palette = paletteFromPixels(frame([255, 255, 255, 255]), 8) ?? [];
    expect(palette).toHaveLength(4);
    expect(palette[0]).toBe('rgb(255 255 255)');
    expect(new Set(palette).size).toBe(4);
    expect(palette.some((color) => Math.max(...parseRgb(color)) < 235)).toBe(true);
    for (const color of palette) {
      const channels = parseRgb(color);
      expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(2);
    }
  });

  it('rejects empty, too-short, and fully transparent samplings', () => {
    expect(paletteFromPixels([], 2)).toBeNull();
    expect(paletteFromPixels(new Uint8ClampedArray(10), 2)).toBeNull();
    expect(paletteFromPixels(new Uint8ClampedArray(2 * 2 * 4), 2)).toBeNull();
  });
});
