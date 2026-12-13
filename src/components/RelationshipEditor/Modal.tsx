import { X } from "lucide-react";
import { SheetFrame } from "../Sheet";

/** Shared modal shell for the composer and edge editor. */
export default function Modal({
  title,
  busy,
  onClose,
  children,
}: {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <SheetFrame
      z="z-90"
      onClose={onClose}
      dismissible={!busy}
      panelClassName="w-full sm:max-w-sm bg-surface border border-ink-faint/30 rounded-t-lg sm:rounded-lg p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-sm uppercase tracking-widest text-ink">{title}</h2>
        <button
          onClick={onClose}
          disabled={busy}
          className="text-ink-muted hover:text-ink transition-colors"
          aria-label="Close"
        >
          <X size={18} strokeWidth={1.5} />
        </button>
      </div>
      {children}
    </SheetFrame>
  );
}
