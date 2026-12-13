/**
 * The app's motion vocabulary, mirrored from the `--ease-*` / `--dur-*` tokens
 * in index.css for inline styles and WAAPI calls. Keep the two in step.
 *
 * Arrivals decelerate (out curves), departures accelerate (in curve) and are
 * shorter, so opening feels like settling and closing feels responsive.
 */
export const EASE = {
  /** Arrivals and staggers: a soft deceleration. */
  outSoft: "cubic-bezier(0.2, 0.7, 0.2, 1)",
  /** Modals and sheets: a long, settling tail. */
  outExpo: "cubic-bezier(0.16, 1, 0.3, 1)",
  /** Indicators and popovers: quick start, gentle landing. */
  outGlide: "cubic-bezier(0.22, 1, 0.36, 1)",
  /** Exits: accelerate away. */
  inQuick: "cubic-bezier(0.4, 0, 1, 1)",
  /** Things moving from one resting place to another: reflow, camera. */
  inOut: "cubic-bezier(0.65, 0, 0.35, 1)",
} as const;

export const DUR = {
  micro: 120,
  fast: 180,
  base: 280,
  /** Modal and sheet entrances. */
  enter: 320,
  /** Modal and sheet exits. */
  exit: 200,
  slow: 420,
} as const;

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A `transition` value for several properties sharing one duration and curve. */
export function transition(props: string[], ms: number, ease: string, delayMs = 0): string {
  return props.map((p) => `${p} ${ms}ms ${ease}${delayMs ? ` ${delayMs}ms` : ""}`).join(", ");
}

/** Enter/exit transition for an overlay driven by `usePresence`'s `visible`. */
export function presenceTransition(visible: boolean, props: string[] = ["opacity", "transform"]) {
  return visible
    ? transition(props, DUR.enter, EASE.outExpo)
    : transition(props, DUR.exit, EASE.inQuick);
}

/** cubic-bezier(x1, y1, x2, y2) as a JS easing function, for rAF tweens. */
export function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dsx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-6) return t;
      const d = dsx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    // Fall back to bisection where Newton stalls.
    let lo = 0;
    let hi = 1;
    t = x;
    while (hi - lo > 1e-6) {
      if (sx(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  };
  return (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : sy(solve(x)));
}

export const easeInOut = bezier(0.65, 0, 0.35, 1);
export const easeOutGlide = bezier(0.22, 1, 0.36, 1);
