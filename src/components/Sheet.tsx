import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { usePresence } from "../hooks/usePresence";
import { useDragDismiss } from "../hooks/useDragDismiss";
import { DUR } from "../motion";

/**
 * Overlays that come and go: one frame for every bottom sheet and dialog, and a
 * `Presence` wrapper that keeps it mounted long enough to animate out.
 *
 *   <Presence show={editing}>
 *     <EditEntrySheet … />        // renders a <SheetFrame>
 *   </Presence>
 *
 * A frame always animates in. It animates out only inside a `Presence`; a
 * parent that unmounts it directly still gets the entrance, just not the exit.
 */

// `visible` from the nearest Presence, or null outside one.
const PresenceContext = createContext<boolean | null>(null);

export function Presence({
  show,
  exitMs = DUR.exit + 60,
  children,
}: {
  show: boolean;
  exitMs?: number;
  children: ReactNode;
}) {
  const { mounted, visible } = usePresence(show, exitMs);
  // Hold on to what was shown: a parent often stops rendering the content (or
  // the data it reads goes away) the moment it closes, but the exit still needs
  // something to animate.
  const last = useRef(children);
  if (show) last.current = children;
  if (!mounted) return null;
  return (
    <PresenceContext.Provider value={visible}>
      {show ? children : last.current}
    </PresenceContext.Provider>
  );
}

/**
 * The frame's own visible flag: from a surrounding Presence if there is one,
 * otherwise on two frames after mount so the entrance has a start to run from.
 */
export function usePresenceVisible(): boolean {
  const ctx = useContext(PresenceContext);
  const [self, setSelf] = useState(false);
  useEffect(() => {
    if (ctx !== null) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setSelf(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [ctx]);
  return ctx ?? self;
}

// ── The open-frame stack ────────────────────────────────────────────────────
// (Frames are never nested in one another's panel: a receded panel's transform
// would become the containing block of a fixed overlay inside it.)
// Escape closes only the top frame, and frames under it recede a little so the
// stacking reads as depth.
let stack: string[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getTop = () => stack[stack.length - 1] ?? null;

function useStackEntry(id: string, active: boolean) {
  useEffect(() => {
    if (!active) return;
    stack = [...stack, id];
    emit();
    return () => {
      stack = stack.filter((s) => s !== id);
      emit();
    };
  }, [id, active]);
  return useSyncExternalStore(subscribe, getTop, getTop) === id;
}

const isNarrow = () => window.matchMedia("(max-width: 639px)").matches;

export function SheetFrame({
  onClose,
  dismissible = true,
  variant = "sheet",
  z = "z-50",
  panelClassName,
  panelRef: externalPanelRef,
  label,
  closeOnEscape = true,
  children,
}: {
  onClose: () => void;
  /** False while busy: backdrop, Escape and drag won't close it. */
  dismissible?: boolean;
  /** `sheet` rises from the bottom on phones; `dialog` is centred everywhere. */
  variant?: "sheet" | "dialog";
  /** Tailwind z-index class for the whole overlay. */
  z?: string;
  panelClassName: string;
  panelRef?: RefObject<HTMLDivElement | null>;
  label?: string;
  closeOnEscape?: boolean;
  children: ReactNode;
}) {
  const visible = usePresenceVisible();
  const id = useId();
  const isTop = useStackEntry(id, visible);
  const ownPanelRef = useRef<HTMLDivElement>(null);
  const panelRef = externalPanelRef ?? ownPanelRef;
  const backdropRef = useRef<HTMLDivElement>(null);

  const dismissRef = useRef({ onClose, dismissible });
  dismissRef.current = { onClose, dismissible };

  useEffect(() => {
    if (!closeOnEscape || !isTop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !dismissRef.current.dismissible) return;
      e.stopPropagation();
      dismissRef.current.onClose();
    };
    // Capture phase, so the frame closes before anything underneath (the
    // viewer, a drawer) sees the same Escape.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closeOnEscape, isTop]);

  // Take focus on open (unless a field inside already has it via autoFocus) and
  // hand it back to whatever opened the frame when it goes.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    return () => {
      if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drag down to dismiss: phones, sheet variant.
  const dragHandlers = useDragDismiss({
    panelRef,
    backdropRef,
    onDismiss: () => dismissRef.current.onClose(),
    canDismiss: () => dismissRef.current.dismissible,
    enabled: () => variant === "sheet" && isNarrow(),
  });

  return (
    <div
      className={`fixed inset-0 ${z} flex ${
        variant === "sheet" ? "items-end sm:items-center" : "items-center p-4"
      } justify-center`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div
        ref={backdropRef}
        className="sheet-backdrop absolute inset-0 bg-black/70 backdrop-blur-sm"
        data-state={visible ? "open" : "closed"}
        onClick={dismissible ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`sheet-panel relative z-10 outline-none ${panelClassName}`}
        data-variant={variant}
        data-state={visible ? "open" : "closed"}
        data-receded={visible && !isTop ? "true" : undefined}
      >
        {variant === "sheet" && (
          <div
            className="sm:hidden absolute top-0 inset-x-0 h-5 flex justify-center pt-1.5 z-20 touch-none cursor-grab"
            {...dragHandlers}
            aria-hidden="true"
          >
            <span className="block h-1 w-9 rounded-full bg-white/15" />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
