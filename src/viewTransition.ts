import { flushSync } from "react-dom";
import type { ViewMode } from "./components/ViewModeControl";

/**
 * Cross-view navigation as one continuous move, via the View Transitions API
 * (feature-detected: elsewhere the switch is a plain cut, as before).
 *
 * The outgoing view slides a little toward the side it lies on in the segment
 * order and fades; the incoming one arrives from the other side. The header and
 * the view tabs are captured separately (see `::view-transition-*` in
 * index.css), so the chrome holds still while only the content moves.
 *
 * A tap on a thumbnail marked `data-vt-thumb` that leads to a spotlight morphs
 * that picture into the spotlight's hero.
 */

const ORDER: ViewMode[] = ["gallery", "tree", "web", "zone", "plant"];
const SHIFT_PX = 24;

// The element under the last press, to find the thumbnail a navigation came from.
let lastPress: Element | null = null;
if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      lastPress = e.target instanceof Element ? e.target : null;
    },
    { capture: true, passive: true },
  );
}

let running = false;

// Set by the spotlight's prev/next arrows just before they navigate, so a step
// through subjects slides the way the arrow points.
let pendingStep: 1 | -1 | null = null;
export function markStepDirection(direction: 1 | -1) {
  pendingStep = direction;
}

// Each view's code chunk, registered by App. A switch waits for the chunk
// before it starts, so the transition captures the real view rather than a
// loading fallback, with the old view left live and usable in the meantime.
const loaders = new Map<ViewMode, () => Promise<unknown>>();
export function registerViewLoader(mode: ViewMode, load: () => Promise<unknown>) {
  loaders.set(mode, load);
}
// Longest a switch waits for a chunk before going ahead with the fallback.
const LOAD_WAIT_MS = 1500;
let navToken = 0;

export function navigateView(from: ViewMode, to: ViewMode, update: () => void) {
  const step = pendingStep;
  pendingStep = null;
  const pressed = lastPress;
  lastPress = null;
  const token = ++navToken;

  const load = from !== to ? loaders.get(to) : undefined;
  if (!load) {
    run(from, to, update, step, pressed);
    return;
  }
  // Already loaded, this costs a microtask, not a frame.
  Promise.race([
    load().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, LOAD_WAIT_MS)),
  ]).then(() => {
    // A later switch has taken over; this one's view would land on top of it.
    if (token !== navToken) return;
    run(from, to, update, step, pressed);
  });
}

function run(
  from: ViewMode,
  to: ViewMode,
  update: () => void,
  step: 1 | -1 | null,
  pressed: Element | null,
) {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  const stepping = from === to && step !== null;
  if (!doc.startViewTransition || (from === to && !stepping) || running) {
    update();
    return;
  }

  const root = document.documentElement;
  const direction = stepping ? step! : Math.sign(ORDER.indexOf(to) - ORDER.indexOf(from));
  root.style.setProperty("--vt-shift", `${direction * SHIFT_PX}px`);
  // The slide carries a step on its own; the spotlight's rise would double it.
  if (stepping) root.dataset.vtStep = "";

  // Shared element: only into a spotlight, and only from somewhere that has
  // no hero of its own (a second element with the same name aborts the move).
  let thumb: HTMLElement | null = null;
  const pressedThumb = pressed
    ?.closest("button, a, [role='button']")
    ?.querySelector<HTMLElement>("[data-vt-thumb]");
  if ((to === "plant" || to === "zone") && from !== "plant" && from !== "zone" && pressedThumb) {
    thumb = pressedThumb;
    thumb.style.setProperty("view-transition-name", "spotlight-hero");
    root.dataset.vtShared = "";
  }

  running = true;
  root.dataset.vt = "";
  const t = doc.startViewTransition(() => {
    flushSync(update);
    // The source may still be on screen (a modal on its way out): unname it
    // before the new state is captured.
    thumb?.style.removeProperty("view-transition-name");
  });
  t.finished.finally(() => {
    running = false;
    delete root.dataset.vt;
    delete root.dataset.vtShared;
    delete root.dataset.vtStep;
    root.style.removeProperty("--vt-shift");
  });
}
