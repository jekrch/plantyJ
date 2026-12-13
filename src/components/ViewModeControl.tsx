import { useMemo, useState, useRef, useEffect, useLayoutEffect } from "react";
import type { Organism, OrganismRecord, Zone } from "../types";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Sprout,
  Map as MapIcon,
  Share2,
  TreeDeciduous,
} from "lucide-react";
import MenuPanel from "./MenuPanel";
import { markStepDirection } from "../viewTransition";
import { imageSrc } from "../data/source";

export type ViewMode = "gallery" | "plant" | "zone" | "tree" | "web";

interface Props {
  mode: ViewMode;
  subjectCode: string | null;
  organisms: Organism[];
  organismRecords: OrganismRecord[];
  zones: Zone[];
  onChange: (mode: ViewMode, subjectCode: string | null) => void;
}

interface Option {
  code: string;
  label: string;
  count: number;
}

export default function ViewModeControl({
  mode,
  subjectCode,
  organisms,
  organismRecords,
  zones,
  onChange,
}: Props) {
  const plantOptions = useMemo<Option[]>(() => {
    const countByCode = new Map<string, number>();
    const animalCodes = new Set<string>();
    for (const p of organisms) {
      if (p.kind === "animal") {
        animalCodes.add(p.shortCode);
      } else {
        countByCode.set(p.shortCode, (countByCode.get(p.shortCode) ?? 0) + 1);
      }
    }
    const recordByCode = new Map<string, OrganismRecord>();
    for (const r of organismRecords) recordByCode.set(r.shortCode, r);
    const codes = new Set<string>([
      ...organismRecords.map((r) => r.shortCode),
      ...organisms.map((p) => p.shortCode),
    ]);
    return Array.from(codes)
      .filter((code) => !animalCodes.has(code))
      .map((code) => {
        const rec = recordByCode.get(code);
        const label = rec?.commonName ?? rec?.fullName ?? code;
        return {
          code,
          label,
          count: countByCode.get(code) ?? 0,
        };
      })
      .filter((o) => o.count > 0)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }, [organisms, organismRecords]);

  const zoneOptions = useMemo<Option[]>(() => {
    const countByZone = new Map<string, number>();
    for (const p of organisms) {
      countByZone.set(p.zoneCode, (countByZone.get(p.zoneCode) ?? 0) + 1);
    }
    return zones
      .map((z) => ({
        code: z.code,
        label: z.name ?? z.code,
        count: countByZone.get(z.code) ?? 0,
      }))
      .filter((o) => o.count > 0)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }, [zones, organisms]);

  const setMode = (next: ViewMode) => {
    if (next === "gallery" || next === "tree" || next === "web") {
      onChange(next, null);
      return;
    }
    const options = next === "plant" ? plantOptions : zoneOptions;
    const keep =
      subjectCode && options.some((o) => o.code === subjectCode)
        ? subjectCode
        : (options[0]?.code ?? null);
    onChange(next, keep);
  };

  // Warm the hero photos either side of the current plant, so a step with the
  // arrows slides onto a picture that's already there rather than one that
  // fades in after the slide has finished. (The hero is the plant's newest
  // pic, as in SpotlightView.)
  useEffect(() => {
    if (mode !== "plant" || !subjectCode || plantOptions.length < 2) return;
    const i = plantOptions.findIndex((o) => o.code === subjectCode);
    if (i < 0) return;
    const n = plantOptions.length;
    for (const code of new Set([plantOptions[(i + 1) % n].code, plantOptions[(i - 1 + n) % n].code])) {
      let newest: Organism | null = null;
      for (const o of organisms) {
        if (o.shortCode !== code) continue;
        if (!newest || new Date(o.addedAt).getTime() > new Date(newest.addedAt).getTime()) newest = o;
      }
      if (newest) {
        const img = new Image();
        img.decoding = "async";
        img.src = imageSrc(newest.image);
      }
    }
  }, [mode, subjectCode, plantOptions, organisms]);

  const hasSubject = mode === "plant" || mode === "zone";
  const activeOptions = mode === "plant" ? plantOptions : mode === "zone" ? zoneOptions : [];
  const activeOption =
    hasSubject && subjectCode ? activeOptions.find((o) => o.code === subjectCode) : null;

  const segments: { key: ViewMode; label: string; Icon: typeof LayoutGrid }[] = [
    { key: "gallery", label: "Wall", Icon: LayoutGrid },
    { key: "tree", label: "Tree", Icon: TreeDeciduous },
    { key: "web", label: "Web", Icon: Share2 },
    { key: "zone", label: "Zone", Icon: MapIcon },
    { key: "plant", label: "Plant", Icon: Sprout },
  ];

  return (
    <div className="view-mode-control flex flex-col items-center px-1">
      <SegmentedControl segments={segments} active={mode} onSelect={(next) => setMode(next)} />

      {hasSubject && (
        <div className="mt-4 self-center -mb-3">
          <SubjectPicker
            mode={mode as "plant" | "zone"}
            options={activeOptions}
            value={subjectCode}
            activeLabel={activeOption?.label ?? subjectCode ?? "Select"}
            capitalize={mode === "zone"}
            onChange={(code) => onChange(mode, code)}
          />
        </div>
      )}
    </div>
  );
}

function SubjectPicker({
  mode,
  options,
  value,
  activeLabel,
  capitalize,
  onChange,
}: {
  mode: Exclude<ViewMode, "gallery">;
  options: Option[];
  value: string | null;
  activeLabel: string;
  capitalize: boolean;
  onChange: (code: string) => void;
}) {
  const currentIndex = value ? options.findIndex((o) => o.code === value) : -1;
  const canStep = options.length > 1;

  const step = (delta: number) => {
    if (!canStep) return;
    const base = currentIndex >= 0 ? currentIndex : 0;
    const next = (base + delta + options.length) % options.length;
    markStepDirection(delta > 0 ? 1 : -1);
    onChange(options[next].code);
  };

  return (
    <div className="flex items-center gap-1.5">
      <ArrowBtn direction="prev" enabled={canStep} onClick={() => step(-1)} />
      <SubjectDropdown
        mode={mode}
        options={options}
        value={value}
        activeLabel={activeLabel}
        capitalize={capitalize}
        onChange={onChange}
      />
      <ArrowBtn direction="next" enabled={canStep} onClick={() => step(1)} />
    </div>
  );
}

function ArrowBtn({
  direction,
  enabled,
  onClick,
}: {
  direction: "prev" | "next";
  enabled: boolean;
  onClick: () => void;
}) {
  const Icon = direction === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!enabled}
      aria-label={direction === "prev" ? "Previous" : "Next"}
      className={`flex items-center justify-center h-9 w-9 rounded-md bg-surface-raised ring-1 ring-inset ring-white/5 transition-[color,box-shadow,transform] ${
        enabled
          ? "text-ink-muted hover:text-accent hover:ring-accent/40 active:scale-95"
          : "text-ink-faint/30 cursor-not-allowed"
      }`}
    >
      <Icon size={16} strokeWidth={1.5} />
    </button>
  );
}

// Tree/Web render the control in the header while the other modes render it in
// <main>, so switching between those groups remounts it. Remembering the last
// active segment lets the new instance start the indicator there and slide over.
let lastActive: ViewMode | null = null;

function SegmentedControl({
  segments,
  active,
  onSelect,
}: {
  segments: { key: ViewMode; label: string; Icon: typeof LayoutGrid }[];
  active: ViewMode;
  onSelect: (next: ViewMode) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
  } | null>(null);
  const [hasMeasured, setHasMeasured] = useState(false);
  const [fromMode, setFromMode] = useState<ViewMode | null>(() =>
    lastActive !== null && lastActive !== active ? lastActive : null,
  );
  const [visible, setVisible] = useState(() => lastActive === null || lastActive !== active);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const target = fromMode ?? active;

  useEffect(() => {
    lastActive = active;
  }, [active]);

  useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current[target];
      if (!btn) return;
      setIndicator({ left: btn.offsetLeft, width: btn.offsetWidth });
      setHasMeasured(true);
    };
    measure();
    window.addEventListener("resize", measure);
    const container = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(container);
      Object.values(btnRefs.current).forEach((el) => {
        if (el) ro!.observe(el);
      });
    }
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [target]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const check = () => {
      setCanScrollLeft(el.scrollLeft > 1);
      setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      el.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);

  useLayoutEffect(() => {
    const btn = btnRefs.current[active];
    const scroll = scrollRef.current;
    if (!btn || !scroll) return;
    const btnLeft = btn.offsetLeft;
    const btnRight = btnLeft + btn.offsetWidth;
    const { scrollLeft, offsetWidth } = scroll;
    if (btnLeft < scrollLeft) {
      scroll.scrollTo({ left: btnLeft - 8, behavior: "smooth" });
    } else if (btnRight > scrollLeft + offsetWidth) {
      scroll.scrollTo({ left: btnRight - offsetWidth + 8, behavior: "smooth" });
    }
  }, [active]);

  // Wait two frames so the indicator's starting position is committed to style
  // before moving it, otherwise the browser skips the transition.
  useEffect(() => {
    if (!hasMeasured || fromMode === null) return;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setFromMode(null));
    });
    return () => cancelAnimationFrame(id);
  }, [hasMeasured, fromMode]);

  useEffect(() => {
    if (!hasMeasured || visible) return;
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, [hasMeasured, visible]);

  return (
    <div className="relative max-w-full">
      <div
        aria-hidden
        className="absolute left-0 top-0 bottom-0 w-10 pointer-events-none z-10 transition-opacity duration-300"
        style={{
          opacity: canScrollLeft ? 1 : 0,
          background: "linear-gradient(to right, var(--color-surface) 20%, transparent)",
        }}
      />
      <div
        aria-hidden
        className="absolute right-0 top-0 bottom-0 w-10 pointer-events-none z-10 transition-opacity duration-300"
        style={{
          opacity: canScrollRight ? 1 : 0,
          background: "linear-gradient(to left, var(--color-surface) 20%, transparent)",
        }}
      />
      <div ref={scrollRef} className="overflow-x-auto no-scrollbar">
        <div
          ref={containerRef}
          className="relative inline-flex items-end gap-1 border-b border-white/6 pb-0"
        >
          {segments.map(({ key, label, Icon }) => {
            const isActive = key === active;
            return (
              <button
                key={key}
                ref={(el) => {
                  btnRefs.current[key] = el;
                }}
                type="button"
                onClick={() => onSelect(key)}
                className={`press group relative flex items-center gap-2 px-4 py-2.5 font-display text-[11px] tracking-[0.18em] uppercase ${
                  isActive ? "text-accent" : "text-ink-muted/70 hover:text-ink"
                }`}
              >
                <Icon
                  size={13}
                  strokeWidth={1.5}
                  className={`transition-[opacity,scale] duration-300 ${
                    isActive ? "scale-105" : "opacity-70 group-hover:opacity-100"
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
          {indicator && (
            <span
              aria-hidden
              className="absolute -bottom-px h-[1.5px] bg-accent/80 pointer-events-none rounded-full"
              style={{
                left: indicator.left,
                width: indicator.width,
                opacity: visible ? 1 : 0,
                transition: hasMeasured
                  ? "left 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease-out"
                  : "opacity 280ms ease-out",
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SubjectDropdown({
  mode,
  options,
  value,
  activeLabel,
  capitalize,
  onChange,
}: {
  mode: Exclude<ViewMode, "gallery">;
  options: Option[];
  value: string | null;
  activeLabel: string;
  capitalize: boolean;
  onChange: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ModeIcon = mode === "plant" ? Sprout : MapIcon;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="press flex items-center justify-between gap-2 px-3 h-9 rounded-md bg-surface-raised ring-1 ring-inset ring-white/5 hover:ring-accent/40 transition-[box-shadow,transform] text-xs font-display tracking-wide text-ink min-w-56 sm:min-w-64"
      >
        <span className="flex items-center gap-2 min-w-0">
          <ModeIcon size={13} strokeWidth={1.5} className="text-accent shrink-0" />
          <span className={`truncate ${capitalize ? "capitalize" : ""}`}>{activeLabel}</span>
        </span>
        <ChevronDown
          size={14}
          className={`text-ink-faint transition-transform duration-(--dur-base) ease-out-glide shrink-0 ${open ? "rotate-180" : ""}`}
        />
      </button>

      <MenuPanel
        open={open}
        stagger
        origin="top center"
        className="absolute z-30 mt-1.5 left-0 right-0 sm:right-auto sm:min-w-full max-h-[60vh] overflow-y-auto thin-scroll rounded-md bg-surface-raised ring-1 ring-inset ring-white/10 shadow-lg shadow-black/40 py-1"
      >
        {options.length === 0 && (
          <div className="px-3 py-2 text-[11px] text-ink-faint">No options</div>
        )}
        {options.map((opt) => {
          const active = opt.code === value;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => {
                onChange(opt.code);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] transition-colors ${
                active
                  ? "text-accent bg-accent/5"
                  : "text-ink-muted hover:text-ink hover:bg-white/5"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {active && (
                  <span className="inline-block w-1 h-1 rounded-full bg-accent shrink-0" />
                )}
                <span className={`truncate font-display ${capitalize ? "capitalize" : ""}`}>
                  {opt.label}
                </span>
                <span className="text-accent/70 text-[10px] font-mono shrink-0">{opt.code}</span>
              </span>
              <span className="text-[10px] font-mono text-ink-faint shrink-0">{opt.count}</span>
            </button>
          );
        })}
      </MenuPanel>
    </div>
  );
}
