import { useEffect, useState, type CSSProperties } from "react";
import { DUR } from "../motion";

/** How long the outgoing panel takes to leave before the new one comes in. */
const OUT_MS = DUR.micro + 20;

/**
 * Out-then-in switching for tab panels. The tab strip follows `tab` at once;
 * the panels follow `shown`, which lags by the length of the exit: the old
 * panel slides a little toward the tab you left and fades, then the new one
 * comes in from the side you're heading to (`.tab-exit` / `.tab-enter` in
 * index.css).
 *
 * Put `className`, `style` and `onAnimationEnd` on the element that holds the
 * visible panel, and render panels from `shown`, not `tab`.
 */
export function useTabTransition<T extends string>(tab: T, order: readonly T[]) {
  const [shown, setShown] = useState(tab);
  const [phase, setPhase] = useState<"idle" | "out" | "in">("idle");
  const [dir, setDir] = useState(1);

  useEffect(() => {
    if (tab === shown) {
      // Clicked back to the panel that was on its way out: bring it back.
      setPhase((p) => (p === "out" ? "in" : p));
      return;
    }
    setDir(order.indexOf(tab) >= order.indexOf(shown) ? 1 : -1);
    setPhase("out");
    const t = setTimeout(() => {
      setShown(tab);
      setPhase("in");
    }, OUT_MS);
    return () => clearTimeout(t);
    // `order` is a fixed list per call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, shown]);

  return {
    shown,
    className: phase === "out" ? "tab-exit" : phase === "in" ? "tab-enter" : "",
    style: { "--tab-dir": dir } as CSSProperties,
    onAnimationEnd: (e: React.AnimationEvent) => {
      if (e.target === e.currentTarget && phase === "in") setPhase("idle");
    },
  };
}
