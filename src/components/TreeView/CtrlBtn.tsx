export function CtrlBtn({
  label,
  onClick,
  children,
  active,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`press flex items-center justify-center h-7 w-7 rounded ${
        active ? "text-accent bg-white/5" : "text-ink-muted hover:text-accent hover:bg-white/5"
      }`}
    >
      {children}
    </button>
  );
}

export function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-tab-active={active}
      onClick={onClick}
      // The underline is the strip's sliding TabIndicator; the transparent
      // border keeps the strip's height as it was.
      className={`relative -mb-px py-1.5 text-[11px] font-display tracking-wider uppercase transition-colors duration-200 border-b border-transparent ${
        active ? "text-accent" : "text-ink-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
