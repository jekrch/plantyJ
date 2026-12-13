import { useEffect, useState, type RefObject } from "react";

/**
 * A backstop for `loading="lazy"`. WebKit (every iOS browser) sometimes never
 * starts a lazy image that is already on screen when it mounts inside a CSS
 * multi-column layout: the first thumbnail of a column reports a box spanning
 * two columns, and the deferred load is never resumed, so the picture stays
 * blank. An IntersectionObserver still sees it correctly, so once the image
 * comes near the viewport this flips it to `eager`, which starts the load.
 * Native lazy loading stays the first line; this only catches what it drops.
 *
 * One observer is shared by every image that uses it.
 */
const MARGIN = "400px";

const callbacks = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | null = null;

function shared(): IntersectionObserver | null {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        callbacks.get(e.target)?.();
      }
    },
    { rootMargin: MARGIN },
  );
  return observer;
}

/** The `loading` value to give the image: `lazy` until it nears the viewport. */
export function useLazyBackstop(
  ref: RefObject<HTMLImageElement | null>,
  enabled: boolean,
): "lazy" | "eager" | undefined {
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = ref.current;
    const io = shared();
    if (!enabled || near || !el || !io) return;
    callbacks.set(el, () => setNear(true));
    io.observe(el);
    return () => {
      io.unobserve(el);
      callbacks.delete(el);
    };
  }, [ref, enabled, near]);

  if (!enabled) return undefined;
  return near ? "eager" : "lazy";
}
