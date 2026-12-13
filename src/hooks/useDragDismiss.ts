import { useRef, type RefObject } from "react";
import { DUR, EASE } from "../motion";

/**
 * Drag a bottom panel down to dismiss it, from a grab handle.
 *
 * The panel follows the finger through the CSS `translate` property, not
 * `transform`, so it composes with whatever entrance or exit animation owns
 * the panel's transform. Released past `threshold` of its height, or flung
 * down, it's dismissed: `translate` is left where the finger let go and the
 * exit animation carries on from there. Otherwise it springs back.
 */
export function useDragDismiss({
  panelRef,
  backdropRef,
  onDismiss,
  canDismiss = () => true,
  enabled = () => true,
  threshold = 0.3,
}: {
  panelRef: RefObject<HTMLElement | null>;
  /** Faded along with the drag, if given. */
  backdropRef?: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  canDismiss?: () => boolean;
  /** Checked at the start of each drag, e.g. to allow it only on phones. */
  enabled?: () => boolean;
  threshold?: number;
}) {
  const drag = useRef<{ y0: number; dy: number; lastY: number; lastT: number; v: number } | null>(
    null,
  );

  const onPointerDown = (e: React.PointerEvent) => {
    const panel = panelRef.current;
    if (!panel || !enabled()) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y0: e.clientY, dy: 0, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
    panel.style.transition = "none";
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const panel = panelRef.current;
    if (!d || !panel) return;
    const raw = e.clientY - d.y0;
    // Downward follows the finger; upward resists, as if pulling on a hinge.
    d.dy = raw >= 0 ? raw : raw / 5;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    panel.style.translate = `0 ${d.dy}px`;
    const backdrop = backdropRef?.current;
    if (backdrop && d.dy > 0) {
      backdrop.style.transition = "none";
      backdrop.style.opacity = String(1 - Math.min(0.6, d.dy / panel.offsetHeight));
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    const panel = panelRef.current;
    drag.current = null;
    if (!d || !panel) return;
    panel.style.transition = "";
    const backdrop = backdropRef?.current;
    const far = d.dy > panel.offsetHeight * threshold;
    const flung = d.v > 0.6 && d.dy > 24;
    if ((far || flung) && canDismiss()) {
      if (backdrop) {
        backdrop.style.transition = `opacity ${DUR.exit}ms ${EASE.inQuick}`;
        backdrop.style.opacity = "0";
      }
      onDismiss();
      return;
    }
    const spring = `${DUR.enter + 40}ms ${EASE.outExpo}`;
    panel.style.transition = `translate ${spring}`;
    panel.style.translate = "";
    if (backdrop) {
      backdrop.style.transition = `opacity ${spring}`;
      backdrop.style.opacity = "";
    }
    window.setTimeout(() => {
      if (drag.current) return;
      panel.style.transition = "";
      if (backdrop) backdrop.style.transition = "";
    }, DUR.enter + 60);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
}
