import { describe, expect, test } from "bun:test";
import { interpolateTransform } from "../hooks/usePanZoom";
import { bezier, easeInOut } from "../motion";

describe("interpolateTransform", () => {
  const a = { x: 0, y: 0, k: 1 };
  const b = { x: -400, y: -200, k: 4 };

  test("starts and ends on the endpoints", () => {
    const s = interpolateTransform(a, b, 0, 800, 600);
    const e = interpolateTransform(a, b, 1, 800, 600);
    expect(s.k).toBeCloseTo(1);
    expect(s.x).toBeCloseTo(0);
    expect(e.k).toBeCloseTo(4);
    expect(e.x).toBeCloseTo(-400);
    expect(e.y).toBeCloseTo(-200);
  });

  test("zoom moves evenly in log space", () => {
    expect(interpolateTransform(a, b, 0.5, 800, 600).k).toBeCloseTo(2);
  });

  test("the view centre travels in a straight line over the content", () => {
    const centre = (t: { x: number; y: number; k: number }) => [(400 - t.x) / t.k, (300 - t.y) / t.k];
    const [ax, ay] = centre(a);
    const [bx, by] = centre(b);
    const [mx, my] = centre(interpolateTransform(a, b, 0.5, 800, 600));
    expect(mx).toBeCloseTo((ax + bx) / 2);
    expect(my).toBeCloseTo((ay + by) / 2);
  });
});

describe("bezier easing", () => {
  test("endpoints and symmetry", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 3);
    expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1, 3);
  });

  test("linear curve is the identity", () => {
    const lin = bezier(0, 0, 1, 1);
    for (const t of [0.1, 0.33, 0.8]) expect(lin(t)).toBeCloseTo(t, 4);
  });
});
