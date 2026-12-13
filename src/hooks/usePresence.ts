import { useEffect, useState } from "react";
import { DUR } from "../motion";

/**
 * Keeps an overlay mounted through its exit animation.
 *
 * `mounted` latches true when `open` turns on and stays true until `exitMs`
 * after it turns off. `visible` flips on two frames after mounting (one frame
 * to paint the hidden start state, one to be sure it landed, or the browser
 * skips the transition) and off the moment `open` does. Style the element's
 * rest state on `visible` and its start/exit state on `!visible`.
 */
export function usePresence(open: boolean, exitMs: number = DUR.exit) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setVisible(false);
    if (!mounted) return;
    const t = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(t);
  }, [open, mounted, exitMs]);

  return { mounted, visible };
}
