import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { easeInOut, prefersReducedMotion } from "../motion";

export interface Transform {
  x: number;
  y: number;
  k: number;
}

export interface PanZoomOptions {
  layoutWidth: number;
  layoutHeight: number;
  dataReady: boolean;
  minK?: number;
  maxK?: number;
  // Optional field to explicitly set the starting zoom scale
  initialZoom?: number;
  // Compute the initial transform once layout + container are measured.
  // Defaults to a centered fit-to-view, or uses initialZoom if provided.
  initialTransform?: (cw: number, ch: number, lw: number, lh: number, zoom?: number) => Transform;
  // Optional resize hook. Receives previous and current container sizes plus
  // the current transform and may return a partial transform to merge in.
  onContainerResize?: (
    prev: { w: number; h: number },
    next: { w: number; h: number },
    current: Transform,
  ) => Partial<Transform> | null | void;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * A point on the camera move from `a` to `b` at progress `t` (0–1). Zoom is
 * interpolated in log space so each step feels the same size whether zooming
 * in or out, and the move is made by the point at the centre of the view
 * (in layout coordinates), so the camera travels in a straight line over the
 * content rather than swinging around a corner of it.
 */
export function interpolateTransform(
  a: Transform,
  b: Transform,
  t: number,
  cw: number,
  ch: number,
): Transform {
  const k = Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t);
  const ax = (cw / 2 - a.x) / a.k;
  const ay = (ch / 2 - a.y) / a.k;
  const bx = (cw / 2 - b.x) / b.k;
  const by = (ch / 2 - b.y) / b.k;
  const cx = ax + (bx - ax) * t;
  const cy = ay + (by - ay) * t;
  return { k, x: cw / 2 - cx * k, y: ch / 2 - cy * k };
}

// Pan inertia: velocity kept per 60 Hz frame, stopping below this speed.
const INERTIA_DECAY = 0.92;
const INERTIA_MIN_SPEED = 0.05;

const defaultInitial = (
  cw: number,
  ch: number,
  lw: number,
  lh: number,
  initialZoom?: number,
): Transform => {
  if (!cw || !ch) return { x: 0, y: 0, k: 1 };

  // Use the provided initialZoom, otherwise default to a fit-to-view scale
  const k = initialZoom !== undefined ? initialZoom : Math.min(cw / lw, ch / lh, 1);

  return {
    x: (cw - lw * k) / 2,
    y: (ch - lh * k) / 2,
    k,
  };
};

export function usePanZoom({
  layoutWidth,
  layoutHeight,
  dataReady,
  minK = 0.1,
  maxK = 4,
  initialZoom,
  initialTransform = defaultInitial,
  onContainerResize,
}: PanZoomOptions) {
  const [transform, setTransform] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const [ready, setReady] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef(transform);
  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  // ── Camera motion ──────────────────────────────────────────────────────────
  // One rAF loop at a time, for either a tween (buttons, fit, focusing a node)
  // or a glide after a flung pan. Any new touch, wheel or move stops it.
  const motionRef = useRef(0);
  // Where a zoom-button tween is heading, so quick repeated taps compound.
  const zoomTargetRef = useRef<Transform | null>(null);
  const stopMotion = useCallback(() => {
    if (motionRef.current) cancelAnimationFrame(motionRef.current);
    motionRef.current = 0;
    zoomTargetRef.current = null;
  }, []);
  useEffect(() => stopMotion, [stopMotion]);

  const animateTo = useCallback(
    (target: Transform, duration: number) => {
      stopMotion();
      const el = containerRef.current;
      if (!el || duration <= 0 || prefersReducedMotion()) {
        setTransform(target);
        return;
      }
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      const from = transformRef.current;
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const next = t >= 1 ? target : interpolateTransform(from, target, easeInOut(t), cw, ch);
        transformRef.current = next;
        setTransform(next);
        motionRef.current = t < 1 ? requestAnimationFrame(tick) : 0;
      };
      motionRef.current = requestAnimationFrame(tick);
    },
    [stopMotion],
  );

  // Recent pan samples, for the release velocity.
  const panSamplesRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const glide = useCallback(
    (vx: number, vy: number) => {
      stopMotion();
      if (prefersReducedMotion()) return;
      let last = performance.now();
      const tick = (now: number) => {
        const frames = Math.min(4, (now - last) / 16.67);
        last = now;
        const decay = Math.pow(INERTIA_DECAY, frames);
        vx *= decay;
        vy *= decay;
        if (Math.hypot(vx, vy) < INERTIA_MIN_SPEED) {
          motionRef.current = 0;
          return;
        }
        setTransform((t) => {
          const next = { ...t, x: t.x + vx * frames, y: t.y + vy * frames };
          transformRef.current = next;
          return next;
        });
        motionRef.current = requestAnimationFrame(tick);
      };
      motionRef.current = requestAnimationFrame(tick);
    },
    [stopMotion],
  );

  const pointersRef = useRef<Map<number, { cx: number; cy: number }>>(new Map());
  const panRef = useRef<{
    pointerId: number;
    startCX: number;
    startCY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startMidCX: number;
    startMidCY: number;
    startK: number;
    startTx: number;
    startTy: number;
  } | null>(null);
  // Survives pointerup (panRef is nulled there) so the post-gesture `click`
  // event can tell a pan/pinch apart from a real click. Reset on pointerdown.
  const gestureMovedRef = useRef(false);
  const lastTouchTapRef = useRef<{ time: number; cx: number; cy: number } | null>(null);

  const clientToContainer = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { cx: clientX, cy: clientY };
    const rect = el.getBoundingClientRect();
    return { cx: clientX - rect.left, cy: clientY - rect.top };
  }, []);

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return false;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    if (!cw || !ch) return false;
    const k = Math.min(cw / layoutWidth, ch / layoutHeight, 1);
    animateTo(
      {
        k,
        x: (cw - layoutWidth * k) / 2,
        y: (ch - layoutHeight * k) / 2,
      },
      420,
    );
    return true;
  }, [layoutWidth, layoutHeight, animateTo]);

  const applyInitial = useCallback(() => {
    const el = containerRef.current;
    if (!el) return false;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    if (!cw || !ch) return false;
    setTransform(initialTransform(cw, ch, layoutWidth, layoutHeight, initialZoom));
    return true;
  }, [initialTransform, layoutWidth, layoutHeight, initialZoom]);

  // Whether the view had to wait before it could be shown (data still loading,
  // container not laid out yet). Only then does it fade in: a view that's
  // ready on its first layout pass appears at once, rather than starting
  // transparent and fading up over whatever transition brought it in.
  const [fadeIn, setFadeIn] = useState(false);
  const firstPassRef = useRef(true);
  const readyRef = useRef(false);
  useLayoutEffect(() => {
    const firstPass = firstPassRef.current;
    firstPassRef.current = false;
    if (!dataReady) return;
    if (applyInitial()) {
      if (!readyRef.current && !firstPass) setFadeIn(true);
      readyRef.current = true;
      setReady(true);
    }
  }, [applyInitial, dataReady]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let prev = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      if (next.w === prev.w && next.h === prev.h) return;
      if (onContainerResize) {
        const update = onContainerResize(prev, next, transformRef.current);
        if (update) setTransform((t) => ({ ...t, ...update }));
      }
      prev = next;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [onContainerResize]);

  const zoomBy = useCallback(
    (factor: number) => {
      const el = containerRef.current;
      if (!el) return;
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      const t = zoomTargetRef.current && motionRef.current ? zoomTargetRef.current : transformRef.current;
      const k = clamp(t.k * factor, minK, maxK);
      const ratio = k / t.k;
      const target = {
        k,
        x: cw / 2 - (cw / 2 - t.x) * ratio,
        y: ch / 2 - (ch / 2 - t.y) * ratio,
      };
      animateTo(target, 220);
      zoomTargetRef.current = target;
    },
    [minK, maxK, animateTo],
  );

  // Center the viewport on a point in layout coordinates, preserving zoom.
  const centerOn = useCallback((svgX: number, svgY: number) => {
    const el = containerRef.current;
    if (!el) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const k = transformRef.current.k;
    animateTo({ k, x: cw / 2 - svgX * k, y: ch / 2 - svgY * k }, 420);
  }, [animateTo]);

  const setTransformDirect = useCallback((updater: (t: Transform) => Transform) => {
    setTransform(updater);
  }, []);

  const onWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      stopMotion();
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      setTransform((t) => {
        const k = clamp(t.k * factor, minK, maxK);
        const ratio = k / t.k;
        return { k, x: mx - (mx - t.x) * ratio, y: my - (my - t.y) * ratio };
      });
    },
    [minK, maxK, stopMotion],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // Catch the camera where it is, mid-glide or mid-tween.
      stopMotion();
      const transform = transformRef.current;
      panSamplesRef.current = [];
      const { cx, cy } = clientToContainer(e.clientX, e.clientY);
      pointersRef.current.set(e.pointerId, { cx, cy });

      if (pointersRef.current.size === 1) {
        pinchRef.current = null;
        gestureMovedRef.current = false;
        panRef.current = {
          pointerId: e.pointerId,
          startCX: cx,
          startCY: cy,
          origX: transform.x,
          origY: transform.y,
          moved: false,
        };
      } else if (pointersRef.current.size === 2) {
        panRef.current = null;
        const target = e.currentTarget as HTMLElement;
        for (const id of pointersRef.current.keys()) {
          try {
            target.setPointerCapture(id);
          } catch {}
        }
        const pts = Array.from(pointersRef.current.values());
        const dx = pts[1].cx - pts[0].cx;
        const dy = pts[1].cy - pts[0].cy;
        pinchRef.current = {
          startDist: Math.max(1, Math.hypot(dx, dy)),
          startMidCX: (pts[0].cx + pts[1].cx) / 2,
          startMidCY: (pts[0].cy + pts[1].cy) / 2,
          startK: transform.k,
          startTx: transform.x,
          startTy: transform.y,
        };
      }
    },
    [clientToContainer, stopMotion],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      const { cx, cy } = clientToContainer(e.clientX, e.clientY);
      pointersRef.current.set(e.pointerId, { cx, cy });

      const pinch = pinchRef.current;
      if (pinch && pointersRef.current.size >= 2) {
        const pts = Array.from(pointersRef.current.values()).slice(0, 2);
        const dx = pts[1].cx - pts[0].cx;
        const dy = pts[1].cy - pts[0].cy;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const midCX = (pts[0].cx + pts[1].cx) / 2;
        const midCY = (pts[0].cy + pts[1].cy) / 2;
        const rawK = pinch.startK * (dist / pinch.startDist);
        const k = clamp(rawK, minK, maxK);
        const ratio = k / pinch.startK;
        const x = midCX - (pinch.startMidCX - pinch.startTx) * ratio;
        const y = midCY - (pinch.startMidCY - pinch.startTy) * ratio;
        gestureMovedRef.current = true;
        setTransform({ x, y, k });
        return;
      }

      const p = panRef.current;
      if (!p || p.pointerId !== e.pointerId) return;
      const dx = cx - p.startCX;
      const dy = cy - p.startCY;
      if (!p.moved && Math.hypot(dx, dy) > 4) {
        p.moved = true;
        gestureMovedRef.current = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {}
      }
      if (!p.moved) return;
      const samples = panSamplesRef.current;
      samples.push({ x: cx, y: cy, t: e.timeStamp });
      if (samples.length > 5) samples.shift();
      setTransform((t) => ({ ...t, x: p.origX + dx, y: p.origY + dy }));
    },
    [clientToContainer, minK, maxK],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(e.pointerId);
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}

      // Capture before cleanup for double-tap detection
      const wasSingleNonMovedTouch =
        e.pointerType === "touch" &&
        pointersRef.current.size === 0 &&
        !pinchRef.current &&
        panRef.current?.pointerId === e.pointerId &&
        !panRef.current?.moved;

      // A pan let go while still moving carries on and slows to a stop.
      const releasedPan =
        panRef.current?.pointerId === e.pointerId &&
        panRef.current.moved &&
        !pinchRef.current &&
        pointersRef.current.size === 0;
      if (releasedPan) {
        const samples = panSamplesRef.current;
        const first = samples[0];
        const last = samples[samples.length - 1];
        // Only if the finger was still moving when it lifted.
        if (first && last && last.t - first.t > 0 && e.timeStamp - last.t < 60) {
          const dt = (last.t - first.t) / 16.67;
          glide((last.x - first.x) / dt, (last.y - first.y) / dt);
        }
      }
      panSamplesRef.current = [];

      if (pointersRef.current.size < 2) pinchRef.current = null;
      if (panRef.current?.pointerId === e.pointerId) panRef.current = null;

      if (pointersRef.current.size === 1) {
        let remId = -1;
        let remPos = { cx: 0, cy: 0 };
        for (const [id, pos] of pointersRef.current) {
          remId = id;
          remPos = pos;
        }
        panRef.current = {
          pointerId: remId,
          startCX: remPos.cx,
          startCY: remPos.cy,
          origX: transformRef.current.x,
          origY: transformRef.current.y,
          moved: true,
        };
      }

      if (wasSingleNonMovedTouch) {
        const now = Date.now();
        const last = lastTouchTapRef.current;
        const { cx, cy } = clientToContainer(e.clientX, e.clientY);
        const isNode = (e.target as Element).closest?.("[data-node]");

        if (
          !isNode &&
          last &&
          now - last.time < 300 &&
          Math.hypot(cx - last.cx, cy - last.cy) < 40
        ) {
          const t = transformRef.current;
          const k = clamp(t.k * 1.25, minK, maxK);
          const ratio = k / t.k;
          animateTo({ k, x: cx - (cx - t.x) * ratio, y: cy - (cy - t.y) * ratio }, 220);
          lastTouchTapRef.current = null;
        } else {
          lastTouchTapRef.current = { time: now, cx, cy };
        }
      }
    },
    [clientToContainer, minK, maxK, glide, animateTo],
  );

  return {
    containerRef,
    panRef,
    gestureMovedRef,
    transform,
    ready,
    fadeIn,
    fitToView,
    applyInitial,
    zoomBy,
    centerOn,
    animateTo,
    getTransform: () => transformRef.current,
    setTransform: setTransformDirect,
    onWheel,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };
}
