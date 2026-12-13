import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { EASE } from "../motion";

/**
 * The accent underline under a tab strip, gliding from tab to tab instead of
 * jumping. Finds the active tab in `containerRef` by `data-tab-active="true"`;
 * the container must be positioned (it's the underline's offset parent).
 *
 * `activeKey` is only a trigger to re-measure. `inset` pulls the line in from
 * each edge of the tab.
 */
export default function TabIndicator({
  containerRef,
  activeKey,
  inset = 0,
}: {
  containerRef: RefObject<HTMLElement | null>;
  activeKey: string;
  inset?: number;
}) {
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  // No transition for the first placement, or it would slide in from the left edge.
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const c = containerRef.current;
    if (!c) return;
    const measure = () => {
      const btn = c.querySelector<HTMLElement>('[data-tab-active="true"]');
      setBox(
        btn ? { left: btn.offsetLeft + inset, width: Math.max(0, btn.offsetWidth - inset * 2) } : null,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    c.querySelectorAll("[data-tab-active]").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [containerRef, activeKey, inset]);

  useEffect(() => {
    if (!box || ready) return;
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [box, ready]);

  if (!box) return null;
  return (
    <span
      aria-hidden
      className="absolute -bottom-px h-px bg-accent pointer-events-none"
      style={{
        left: box.left,
        width: box.width,
        transition: ready
          ? `left 320ms ${EASE.outGlide}, width 320ms ${EASE.outGlide}`
          : "none",
      }}
    />
  );
}
