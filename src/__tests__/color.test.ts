import { describe, expect, test } from "bun:test";
import { labToSrgb, placeholderColor } from "../utils/color";

describe("labToSrgb", () => {
  test("black and white", () => {
    expect(labToSrgb(0, 0, 0)).toEqual([0, 0, 0]);
    expect(labToSrgb(100, 0, 0)).toEqual([255, 255, 255]);
  });

  test("known colours within a step", () => {
    // sRGB red is roughly L 53.24, a 80.09, b 67.20.
    const [r, g, b] = labToSrgb(53.24, 80.09, 67.2);
    expect(r).toBeGreaterThanOrEqual(254);
    expect(g).toBeLessThanOrEqual(2);
    expect(b).toBeLessThanOrEqual(2);
    // Mid grey.
    const grey = labToSrgb(53.585, 0, 0);
    for (const c of grey) expect(Math.abs(c - 128)).toBeLessThanOrEqual(1);
  });

  test("out-of-gamut values clamp", () => {
    for (const c of labToSrgb(50, 200, -200)) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(255);
    }
  });
});

describe("placeholderColor", () => {
  test("missing data gives undefined", () => {
    expect(placeholderColor(undefined)).toBeUndefined();
    expect(placeholderColor([])).toBeUndefined();
    expect(placeholderColor([[1, 2]])).toBeUndefined();
  });

  test("blends the first cluster toward the surface", () => {
    expect(placeholderColor([[0, 0, 0]])).toBe("rgb(11, 21, 13)");
    expect(placeholderColor([[100, 0, 0], [0, 0, 0]])).toBe("rgb(100, 110, 102)");
  });
});
