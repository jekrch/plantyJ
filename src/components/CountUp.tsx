import { useEffect, useRef, useState } from "react";
import { easeOutGlide, prefersReducedMotion } from "../motion";

/**
 * A number that counts to its value instead of swapping: up from zero when it
 * first appears (with `fromZero`), and from the old value to the new one when it
 * changes. Set it in a `tabular-nums` element so the digits don't jostle.
 */
export default function CountUp({
  value,
  duration = 600,
  fromZero = false,
}: {
  value: number;
  duration?: number;
  fromZero?: boolean;
}) {
  const [shown, setShown] = useState(() => (fromZero && !prefersReducedMotion() ? 0 : value));
  const shownRef = useRef(shown);
  shownRef.current = shown;

  useEffect(() => {
    const from = shownRef.current;
    if (from === value || prefersReducedMotion()) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      setShown(from + (value - from) * easeOutGlide(t));
      if (t < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <>{Math.round(shown)}</>;
}
