/**
 * Colour helpers for the wall's image placeholders: a card's dominant CIELAB
 * colour (from pic-metadata.json) turned into a muted sRGB fill, so the wall
 * shows its real colouring before the photos arrive.
 */

/** CIELAB (D65) → sRGB, each channel 0–255, clamped. Inverse of imageMetadata's srgbToLab. */
export function labToSrgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const e = 216 / 24389;
  const k = 24389 / 27;
  const finv = (t: number) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  const X = 0.95047 * finv(fx);
  const Y = L > k * e ? fy ** 3 : L / k;
  const Z = 1.08883 * finv(fz);

  const rl = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  const gl = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
  const bl = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  const to255 = (c: number) => Math.round(Math.min(1, Math.max(0, gamma(c))) * 255);
  return [to255(rl), to255(gl), to255(bl)];
}

// --color-surface-raised: the card's own background, which the placeholder
// is blended into so it reads as a tint of the wall rather than a swatch.
const BASE: [number, number, number] = [0x11, 0x20, 0x14];
const STRENGTH = 0.35;

/**
 * A card's placeholder fill from its dominant colours (largest cluster first),
 * or undefined when there are none.
 */
export function placeholderColor(dominantColors: number[][] | undefined): string | undefined {
  const lab = dominantColors?.[0];
  if (!lab || lab.length < 3) return undefined;
  const rgb = labToSrgb(lab[0], lab[1], lab[2]);
  const mix = rgb.map((c, i) => Math.round(BASE[i] * (1 - STRENGTH) + c * STRENGTH));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}
