import { assetUrl } from './utils';
import type { DotFieldConfig, DotFieldDensity, DotFieldDensityPreset, DotFieldQuality } from './types';

export interface DotFieldEntry {
  src: string;
  index: number;
  density?: DotFieldDensity;
  quality?: DotFieldQuality;
}

export interface DotFieldQualityProfile {
  maxSourceWidth: number;
  analyseCols: number;
  blurPasses: number;
  detailGain: number;
  edgeWeight: number;
  toneFloor: number;
  maxDpr: number;
}

const DENSITY_SPACING: Record<DotFieldDensityPreset, { desktop: number; mobile: number }> = {
  low: { desktop: 8.5, mobile: 9.5 },
  medium: { desktop: 7.5, mobile: 8.5 },
  high: { desktop: 5.2, mobile: 6.4 },
  ultra: { desktop: 4.4, mobile: 5.6 },
};

const QUALITY_PROFILES: Record<DotFieldQuality, DotFieldQualityProfile> = {
  low: { maxSourceWidth: 320, analyseCols: 48, blurPasses: 3, detailGain: 2.0, edgeWeight: 0.30, toneFloor: 0.32, maxDpr: 1.25 },
  medium: { maxSourceWidth: 320, analyseCols: 64, blurPasses: 3, detailGain: 2.4, edgeWeight: 0.35, toneFloor: 0.30, maxDpr: 1.5 },
  high: { maxSourceWidth: 480, analyseCols: 96, blurPasses: 2, detailGain: 3.0, edgeWeight: 0.45, toneFloor: 0.22, maxDpr: 2.0 },
  ultra: { maxSourceWidth: 640, analyseCols: 128, blurPasses: 2, detailGain: 3.4, edgeWeight: 0.52, toneFloor: 0.18, maxDpr: 2.0 },
};

function normalizeDensity(value: unknown): DotFieldDensity | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(3.5, Math.min(14, value));
  }
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (key in DENSITY_SPACING) return key as DotFieldDensityPreset;
    const numeric = Number.parseFloat(key);
    if (Number.isFinite(numeric)) return Math.max(3.5, Math.min(14, numeric));
  }
  return undefined;
}

function normalizeQuality(value: unknown): DotFieldQuality | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  if (key in QUALITY_PROFILES) return key as DotFieldQuality;
  return undefined;
}

function normalizeImageSource(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const source = value.trim();
  if (!source || /^(?!https?:)[a-z][a-z\d+.-]*:/i.test(source)) return null;
  if (!/\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(source)) return null;
  return assetUrl(source.replace(/^(?:\.\/)+/, ''));
}

/**
 * Parse ordered dot-field entries from plain strings or `{ src, index, density, quality }`
 * objects, sort stably by per-entry `index`, deduplicate by resolved URL, and rotate to
 * `options.index` when provided.
 */
export function dotFieldEntries(value: unknown, options?: DotFieldConfig | null): DotFieldEntry[] {
  if (!Array.isArray(value)) return [];
  const defaultDensity = normalizeDensity(options?.density);
  const defaultQuality = normalizeQuality(options?.quality);

  const parsed: Array<{ entry: DotFieldEntry; order: number }> = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    let src: string | null = null;
    let index = i;
    let density = defaultDensity;
    let quality = defaultQuality;

    if (typeof item === 'string') {
      src = normalizeImageSource(item);
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      src = normalizeImageSource(rec.src ?? rec.image ?? rec.path);
      if (typeof rec.index === 'number' && Number.isFinite(rec.index)) {
        index = rec.index;
      }
      density = normalizeDensity(rec.density) ?? defaultDensity;
      quality = normalizeQuality(rec.quality) ?? defaultQuality;
    }

    if (!src) continue;
    parsed.push({ entry: { src, index, density, quality }, order: i });
  }

  parsed.sort((a, b) => (a.entry.index - b.entry.index) || (a.order - b.order));

  const seen = new Set<string>();
  const unique: DotFieldEntry[] = [];
  for (const { entry } of parsed) {
    if (seen.has(entry.src)) continue;
    seen.add(entry.src);
    unique.push(entry);
  }

  if (unique.length > 1 && typeof options?.index === 'number' && Number.isFinite(options.index)) {
    const shift = ((Math.trunc(options.index) % unique.length) + unique.length) % unique.length;
    if (shift > 0) {
      return [...unique.slice(shift), ...unique.slice(0, shift)];
    }
  }
  return unique;
}

/** Only browser image formats; reject malformed YAML entries and unsafe schemes. */
export function dotFieldImages(value: unknown, options?: DotFieldConfig | null): string[] {
  return dotFieldEntries(value, options).map((entry) => entry.src);
}

/** Resolve grid cell spacing (px) from density preset or numeric spacing. */
export function resolveDotFieldSpacing(density: DotFieldDensity | undefined, viewportWidth: number): number {
  const narrow = viewportWidth < 640;
  const normalized = normalizeDensity(density) ?? 'medium';
  if (typeof normalized === 'number') {
    return narrow ? Math.max(4.5, normalized + 1) : normalized;
  }
  const preset = DENSITY_SPACING[normalized];
  return narrow ? preset.mobile : preset.desktop;
}

/** Resolve tone-mapping, analysis resolution, and responsive source cap for a quality preset. */
export function resolveDotFieldQuality(quality: DotFieldQuality | undefined): DotFieldQualityProfile {
  return QUALITY_PROFILES[normalizeQuality(quality) ?? 'medium'];
}

/** Map a grid sample using a separate full, in-bounds probe for alpha/background.
 * Transparent black artwork needs an ink floor; opaque white backgrounds don't. */
export function imageTonePixels(pixels: Uint8ClampedArray, fullPixels: Uint8ClampedArray, probeCols: number): Float32Array {
  const tones = new Float32Array(pixels.length / 4);
  const probeSize = fullPixels.length / 4;
  let transparent = false;
  let border = 0;
  let borderCount = 0;
  const luminance = (data: Uint8ClampedArray, p: number) =>
    (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
  for (let i = 0; i < probeSize; i++) {
    const p = i * 4;
    if (fullPixels[p + 3] < 250) transparent = true;
    const x = i % probeCols;
    if (x === 0 || x === probeCols - 1 || i < probeCols || i >= probeSize - probeCols) {
      border += luminance(fullPixels, p);
      borderCount++;
    }
  }
  const invert = border / borderCount > 0.65;
  for (let i = 0; i < tones.length; i++) {
    const p = i * 4;
    const lum = luminance(pixels, p);
    const ink = invert ? 1 - lum : lum;
    tones[i] = (pixels[p + 3] / 255) * (transparent ? 0.65 + 0.35 * ink : ink);
  }
  return tones;
}

/** Hold each image for 4s, then travel to the next for 2.4s, including last → first.
 * `progress` is linear 0..1 through the transition and 0 while holding `from`. */
export function morphFrame(elapsed: number, count: number) {
  if (count < 2) return { from: 0, to: 0, progress: 0 };
  const cycle = 6.4;
  const time = Math.max(0, elapsed);
  const step = Math.floor(time / cycle);
  return { from: step % count, to: (step + 1) % count, progress: Math.max(0, (time % cycle - 4) / 2.4) };
}

/** Distance along a Hilbert curve over an `order`×`order` grid (order = power of two). */
export function hilbertIndex(order: number, x: number, y: number): number {
  let d = 0;
  for (let s = order >> 1; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = order - 1 - x;
        y = order - 1 - y;
      }
      const swap = x;
      x = y;
      y = swap;
    }
  }
  return d;
}

/**
 * Pair lit cells of two row-major tone grids into travelling particles. Both
 * sets are ordered along a Hilbert curve and matched proportionally, so
 * neighbouring dots stay neighbours in flight and every lit cell of either
 * image is covered (the smaller set fans out / merges).
 */
export function morphPairs(from: Float32Array, to: Float32Array, cols: number) {
  const rows = Math.ceil(from.length / cols);
  let order = 1;
  while (order < Math.max(cols, rows)) order <<= 1;
  const key = new Int32Array(from.length);
  const ordered = (tone: Float32Array) => {
    const cells: number[] = [];
    for (let i = 0; i < tone.length; i += 1) {
      if (tone[i] <= 0) continue;
      key[i] = hilbertIndex(order, i % cols, Math.floor(i / cols));
      cells.push(i);
    }
    return cells.sort((p, q) => key[p] - key[q]);
  };
  const a = ordered(from);
  const b = ordered(to);
  const count = Math.max(a.length, b.length);
  const src = new Int32Array(count);
  const dst = new Int32Array(count);
  for (let k = 0; k < count; k += 1) {
    dst[k] = b.length ? b[Math.floor((k * b.length) / count)] : a[k];
    src[k] = a.length ? a[Math.floor((k * a.length) / count)] : dst[k];
  }
  return { src, dst };
}

/** Shaded sphere with curved latitude/longitude lines: no image/network required. */
export function globeTone(x: number, y: number): number {
  const distance = x * x + y * y;
  if (distance >= 1) return 0;
  const z = Math.sqrt(1 - distance);
  const latitude = Math.asin(y);
  const longitude = Math.atan2(x, z);
  const mesh = Math.pow(Math.abs(Math.cos(latitude * 12)), 18)
    + Math.pow(Math.abs(Math.cos(longitude * 12)), 18);
  return Math.min(1, (0.18 + 0.36 * z + 0.42 * mesh) * Math.min(1, (1 - distance) * 16));
}
