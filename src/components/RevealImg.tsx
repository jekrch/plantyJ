import { useLayoutEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import { useLazyBackstop } from "../hooks/useLazyBackstop";

// Faster than any network fetch: the picture came out of the cache.
const CACHED_MS = 120;

/**
 * An <img> that arrives instead of popping in: it stays transparent until the
 * picture is loaded and decoded, then fades up out of a slight blur (see
 * `.img-reveal` in index.css). An image already in the cache (a card scrolled
 * back into the window, a revisited spotlight) shows at once, without the fade:
 * complete at mount, or for a lazy one, which the browser holds back until it
 * has placed it, loaded within `CACHED_MS` of mounting.
 *
 * For a dimmed image, set `--reveal-opacity` rather than an opacity class: the
 * reveal owns opacity.
 *
 * A lazy image gets `useLazyBackstop`, so one WebKit leaves deferred still
 * loads once it is on screen.
 */
export default function RevealImg({
  className = "",
  onLoad,
  loading,
  ...props
}: ImgHTMLAttributes<HTMLImageElement>) {
  const ref = useRef<HTMLImageElement>(null);
  const lazyLoading = useLazyBackstop(ref, loading === "lazy");
  const [state, setState] = useState<"pending" | "instant" | "loaded">("pending");
  const mountedAt = useRef(0);

  // Before first paint: a cached image is already complete.
  useLayoutEffect(() => {
    mountedAt.current = performance.now();
    const img = ref.current;
    setState(img && img.complete && img.naturalWidth > 0 ? "instant" : "pending");
  }, [props.src]);

  return (
    <img
      ref={ref}
      {...props}
      loading={lazyLoading ?? loading}
      className={`img-reveal ${className}`}
      data-loaded={state}
      onLoad={(e) => {
        onLoad?.(e);
        const img = e.currentTarget;
        const cached = performance.now() - mountedAt.current < CACHED_MS;
        // Wait for decode, or the fade starts on a picture that isn't painted yet.
        const decoded = typeof img.decode === "function" ? img.decode() : Promise.resolve();
        decoded
          .catch(() => {})
          .then(() => setState((s) => (s === "pending" ? (cached ? "instant" : "loaded") : s)));
      }}
    />
  );
}
