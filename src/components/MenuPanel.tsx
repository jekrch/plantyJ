import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { usePresence } from "../hooks/usePresence";
import { DUR } from "../motion";

/**
 * A dropdown, menu or search panel that grows out of its trigger and fades
 * away when dismissed (see `.menu-panel` in index.css). It stays mounted for
 * the short exit, ignoring the pointer while it goes.
 *
 * `origin` is the corner nearest the trigger, e.g. "top left" for a dropdown
 * under a left-aligned button, "top right" for a menu under a header icon.
 * `stagger` fades the first few children in one after another, for lists.
 */
export default function MenuPanel({
  open,
  origin = "top left",
  stagger = false,
  className = "",
  style,
  children,
  ...rest
}: {
  open: boolean;
  origin?: string;
  stagger?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, "children">) {
  const { mounted, visible } = usePresence(open, DUR.micro + 20);
  if (!mounted) return null;
  return (
    <div
      {...rest}
      className={`menu-panel ${stagger ? "menu-stagger" : ""} ${className}`}
      data-state={visible ? "open" : "closed"}
      style={{ transformOrigin: origin, ...style }}
    >
      {children}
    </div>
  );
}
