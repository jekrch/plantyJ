import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  X,
  ExternalLink,
  Sprout,
  BugIcon,
  Building,
  Flower,
  Cpu,
  Globe,
  BookOpen,
  Database,
  Leaf,
  Trash2,
} from "lucide-react";
import type {
  AIAnalysis,
  AIVerdict,
  Organism,
  OrganismRecord,
  Species,
  Zone,
  ZonePic,
} from "../types";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { usePresence } from "../hooks/usePresence";
import { useTabTransition } from "../hooks/useTabTransition";
import { EASE, presenceTransition } from "../motion";
import { imageSrc } from "../data/source";
import StatsPanel from "./StatsPanel";
import TelegramChat from "./TelegramChat";
import RevealImg from "./RevealImg";

// lucide 1.x dropped brand icons; this keeps the old stroke-style GitHub mark.
function GithubMark({ size, strokeWidth }: { size: number; strokeWidth: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

export type Tab = "about" | "stats" | "plants" | "zones";

interface Props {
  open: boolean;
  onClose: () => void;
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
  organisms: Organism[];
  /** Active (non-removed) organisms — the Stats tab excludes removed plants. */
  activeOrganisms: Organism[];
  /** shortCodes fully removed from the garden — flagged with a Removed tag in the Plants tab. */
  removedShortCodes?: Set<string>;
  organismRecords: OrganismRecord[];
  zones: Zone[];
  zonePics: ZonePic[];
  speciesByShortCode: Map<string, Species>;
  aiAnalyses: AIAnalysis[];
  onSpotlightOrganism: (shortCode: string) => void;
  onSpotlightZone: (zoneCode: string) => void;
  onSelectTaxon: (name: string) => void;
  onShowBioclipConflicts: () => void;
  onShowEcoFit: (verdict: AIVerdict) => void;
}

interface OrganismEntry {
  shortCode: string;
  label: string;
  baseLabel: string;
  variety: string | null;
  fullName: string | null;
  image: string | null;
  count: number;
  removed: boolean;
}

interface ZoneEntry {
  zone: Zone;
  image: string | null;
  count: number;
}

const TABS: { id: Tab; label: string }[] = [
  { id: "about", label: "About" },
  { id: "stats", label: "Stats" },
  { id: "plants", label: "Plants" },
  { id: "zones", label: "Zones" },
];
const TAB_IDS = TABS.map((t) => t.id);

export default function InfoModal(props: Props) {
  const { mounted, visible } = usePresence(props.open);
  if (!mounted) return null;
  return <InfoModalContent {...props} visible={visible} />;
}

// Inset of the underline from each edge of its tab button.
const INDICATOR_INSET = 8;

function TabBar({ tab, onTabChange }: { tab: Tab; onTabChange: (tab: Tab) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current[tab];
      if (!btn) return;
      setIndicator({
        left: btn.offsetLeft + INDICATOR_INSET,
        width: btn.offsetWidth - INDICATOR_INSET * 2,
      });
    };
    measure();
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [tab]);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Info sections"
      className="relative flex items-center gap-1 px-3 pt-2 border-b border-ink-faint/20"
    >
      {TABS.map((t) => {
        const active = tab === t.id;
        return (
          <button
            key={t.id}
            ref={(el) => {
              btnRefs.current[t.id] = el;
            }}
            role="tab"
            aria-selected={active}
            onClick={() => onTabChange(t.id)}
            className={`relative px-3 py-2 text-xs font-display tracking-wide transition-colors ${
              active ? "text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        );
      })}
      {indicator && (
        <span
          aria-hidden
          className="absolute -bottom-px h-px bg-accent pointer-events-none"
          style={{
            left: indicator.left,
            width: indicator.width,
            transition: `left 320ms ${EASE.outGlide}, width 320ms ${EASE.outGlide}`,
          }}
        />
      )}
    </div>
  );
}

function InfoModalContent({
  onClose,
  activeTab,
  onTabChange,
  organisms,
  activeOrganisms,
  removedShortCodes,
  organismRecords,
  zones,
  zonePics,
  speciesByShortCode,
  aiAnalyses,
  visible,
  onSpotlightOrganism,
  onSpotlightZone,
  onSelectTaxon,
  onShowBioclipConflicts,
  onShowEcoFit,
}: Props & { visible: boolean }) {
  const tab = activeTab;
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tabT = useTabTransition(tab, TAB_IDS);
  const shown = tabT.shown;
  // Each tab starts at its top, at the moment it swaps in.
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [shown]);

  useBodyScrollLock(containerRef);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleClose]);

  const organismEntries: OrganismEntry[] = useMemo(() => {
    const countByCode = new Map<string, number>();
    const imageByCode = new Map<string, string>();
    for (const p of organisms) {
      countByCode.set(p.shortCode, (countByCode.get(p.shortCode) ?? 0) + 1);
      if (!imageByCode.has(p.shortCode)) imageByCode.set(p.shortCode, p.image);
    }
    const recordByCode = new Map<string, OrganismRecord>();
    for (const r of organismRecords) recordByCode.set(r.shortCode, r);
    const codes = new Set<string>([
      ...organismRecords.map((r) => r.shortCode),
      ...organisms.map((p) => p.shortCode),
    ]);
    const entries: OrganismEntry[] = Array.from(codes).map((code) => {
      const rec = recordByCode.get(code);
      const base = rec?.commonName ?? rec?.fullName ?? code;
      const variety = rec?.variety ?? null;
      const label = variety ? `${base} '${variety}'` : base;
      return {
        shortCode: code,
        label,
        baseLabel: base,
        variety,
        fullName: rec?.fullName ?? null,
        image: imageByCode.get(code) ?? null,
        count: countByCode.get(code) ?? 0,
        removed: removedShortCodes?.has(code) ?? false,
      };
    });
    return entries
      .filter((e) => e.image !== null)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }, [organisms, organismRecords, removedShortCodes]);

  const zoneEntries: ZoneEntry[] = useMemo(() => {
    const picByZone = new Map<string, string>();
    for (const zp of zonePics) {
      if (!picByZone.has(zp.zoneCode)) picByZone.set(zp.zoneCode, zp.image);
    }
    const fallback = new Map<string, string>();
    const countByZone = new Map<string, number>();
    for (const p of organisms) {
      if (!fallback.has(p.zoneCode)) fallback.set(p.zoneCode, p.image);
      countByZone.set(p.zoneCode, (countByZone.get(p.zoneCode) ?? 0) + 1);
    }
    return zones
      .map((z) => ({
        zone: z,
        image: picByZone.get(z.code) ?? fallback.get(z.code) ?? null,
        count: countByZone.get(z.code) ?? 0,
      }))
      .sort((a, b) => (a.zone.name ?? a.zone.code).localeCompare(b.zone.name ?? b.zone.code));
  }, [zones, zonePics, organisms]);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Site information"
    >
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        style={{
          opacity: visible ? 1 : 0,
          transition: presenceTransition(visible, ["opacity"]),
        }}
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        className="relative z-10 w-full max-w-3xl h-[min(640px,85vh)] flex flex-col rounded-lg border border-ink-faint/25 bg-surface-raised shadow-2xl shadow-black/50 overflow-hidden origin-center"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? "scale(1) translateY(0)" : "scale(0.94) translateY(12px)",
          transition: presenceTransition(visible),
          willChange: "opacity, transform",
        }}
      >
        <div
          className="absolute inset-y-0 right-0 w-3/4 pointer-events-none z-[-1]"
          style={{
            WebkitMaskImage: "linear-gradient(to right, transparent, black 45%)",
            maskImage: "linear-gradient(to right, transparent, black 45%)",
          }}
        >
          <img
            src={`${import.meta.env.BASE_URL}images/A tub/1777432564.jpg`}
            alt=""
            className="w-full h-full object-cover opacity-[0.05] mix-blend-luminosity"
            draggable={false}
          />
        </div>
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-ink-faint/20">
          <div className="flex items-center gap-2">
            <Sprout size={16} strokeWidth={1.5} className="stroke-accent" />
            <h2 className="font-display text-sm tracking-tight text-ink">PlantyJ</h2>
            <a
              href="https://github.com/jekrch/plantyJ/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[10px] font-mono text-ink-faint hover:text-accent transition-colors"
              title="Release notes"
            >
              v1.0
            </a>
          </div>
          <button
            onClick={handleClose}
            className="flex items-center justify-center h-7 w-7 rounded-md text-ink-muted hover:text-ink hover:bg-white/5 transition-colors"
            title="Close (Esc)"
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <TabBar tab={tab} onTabChange={onTabChange} />

        <div ref={scrollRef} className="flex-1 overflow-y-auto info-modal-scroll thin-scroll">
          {/* Out, then in, in the direction of travel along the tab bar; keyed
              on the shown tab so its cards replay their arrival. */}
          <div
            key={shown}
            className={tabT.className}
            style={tabT.style}
            onAnimationEnd={tabT.onAnimationEnd}
          >
            {shown === "about" && <AboutPanel />}
            {shown === "stats" && (
              <StatsPanel
                organisms={activeOrganisms}
                allOrganisms={organisms}
                zones={zones}
                speciesByShortCode={speciesByShortCode}
                aiAnalyses={aiAnalyses}
                onSelectTaxon={onSelectTaxon}
                onSpotlightZone={onSpotlightZone}
                onShowBioclipConflicts={onShowBioclipConflicts}
                onShowEcoFit={onShowEcoFit}
              />
            )}
            {shown === "plants" && (
              <OrganismsPanel entries={organismEntries} onFilter={onSpotlightOrganism} />
            )}
            {shown === "zones" && <ZonesPanel entries={zoneEntries} onFilter={onSpotlightZone} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function AboutPanel() {
  return (
    <div className="px-6 py-6 space-y-5">
      <p className="text-sm text-ink leading-relaxed">
        PlantyJ is a visual catalog of the plants growing around our house. It includes pictures,
        identifications, and the zones where they live. Tap any image for taxonomy, species
        information, related photos, and other plants from the same zone.
      </p>

      <div className="border-t border-ink-faint/20" />

      <div>
        <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-2">Links</p>
        <div className="flex flex-wrap gap-2">
          <a
            href="https://jacobkrch.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
          >
            <ExternalLink size={12} strokeWidth={1.5} />
            jacobkrch.com
          </a>
          <a
            href="https://github.com/jekrch/plantyJ"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
          >
            <GithubMark size={12} strokeWidth={1.5} />
            github.com/jekrch/plantyJ
          </a>
        </div>

        <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-2 mt-4">Resources</p>
        <div className="flex flex-wrap gap-2">
          <a
            href="https://homegrownnationalpark.org"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
          >
            <BugIcon size={12} strokeWidth={1.5} />
            homegrownnationalpark.org
          </a>
          <a
            href="https://extension.umn.edu/find-plants/native-plants"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
          >
            <Building size={12} strokeWidth={1.5} />
            UM Extension
          </a>
          <a
            href="https://www.prairiemoon.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
          >
            <Flower size={12} strokeWidth={1.5} />
            Prairie Moon Nursery
          </a>
        </div>
      </div>

      <div className="border-t border-ink-faint/20" />

      <div>
        <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-2">Data Sources</p>
        <p className="text-sm text-ink leading-relaxed mb-4">
          Where do I get all of my data? I use automation to pull it from these excellent, free,
          public data sources whenever a new image is added:
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="https://www.gbif.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="Global Biodiversity Information Facility"
          >
            <Database size={12} strokeWidth={1.5} />
            GBIF
          </a>
          <a
            href="https://powo.science.kew.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="Plants of the World Online"
          >
            <Globe size={12} strokeWidth={1.5} />
            POWO
          </a>
          <a
            href="https://www.inaturalist.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="iNaturalist API"
          >
            <Leaf size={12} strokeWidth={1.5} />
            iNaturalist
          </a>
          <a
            href="https://www.wikidata.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="Wikidata Semantic Traits"
          >
            <Database size={12} strokeWidth={1.5} />
            Wikidata
          </a>
          <a
            href="https://en.wikipedia.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="Wikipedia Descriptions"
          >
            <BookOpen size={12} strokeWidth={1.5} />
            Wikipedia
          </a>
          <a
            href="https://explorer.natureserve.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="NatureServe Conservation Status"
          >
            <Globe size={12} strokeWidth={1.5} />
            NatureServe
          </a>
          <a
            href="https://imageomics.github.io/bioclip/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent transition-colors px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/8 border border-ink-faint/20"
            title="BioCLIP Machine Learning ID"
          >
            <Cpu size={12} strokeWidth={1.5} />
            BioCLIP
          </a>
        </div>
      </div>

      <div className="border-t border-ink-faint/20" />

      <div>
        <TelegramChat className="hidden md:block w-[320px] md:float-right md:ml-5 mb-5" />
        <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-3">
          Agentic Journal
        </p>
        <div className="space-y-3">
          <p className="text-sm text-ink leading-relaxed">
            PlantyJ is an agentic garden journal we tend almost entirely from
            our phones by sending photos and short prompts to a Telegram bot.
            The bot routes each message through a small set of slash commands
            for identifying species, picking from suggestions, relating
            organisms ecologically, and asking open questions. An LLM agent
            does the research, drafts the changes, and waits for us to confirm.
          </p>
          <TelegramChat className="md:hidden w-full" />
          <p className="text-sm text-ink leading-relaxed">
            Once we confirm, the agent commits the updated data and images
            back to the repo, which automatically rebuilds and redeploys this
            site. The transcript on the right is a real evening's session: an
            identification followed by a batch of proposed relationships, all
            driven by photos and a few short replies.
          </p>
          <p className="text-sm text-ink leading-relaxed">
            When we already know what something is, we can skip the research
            step and enter species directly through simple commands, which
            saves on token cost. The agent can also draft those commands for
            us when it helps, like bulk tagging a group of species we want to
            update together, and we still approve before anything is written.
          </p>
          <p className="text-sm text-ink leading-relaxed">
            For the research itself we use Gemini 3.1 Pro with grounding to
            improve accuracy, but every change still waits on our
            confirmation, so we can verify anything we aren't sure of for
            ourselves before it lands in the journal.
          </p>
        </div>
        <div className="clear-both" />
      </div>
    </div>
  );
}

function OrganismsPanel({
  entries,
  onFilter,
}: {
  entries: OrganismEntry[];
  onFilter: (shortCode: string) => void;
}) {
  return (
    <div className="px-4 py-4 sm:px-5 sm:py-5">
      <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-3 px-1">
        Plants · {entries.length}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {entries.map((entry, i) => (
          <EntryCard
            key={entry.shortCode}
            index={i}
            image={entry.image}
            label={entry.baseLabel}
            variety={entry.variety}
            altLabel={entry.fullName ?? entry.baseLabel}
            code={entry.shortCode}
            count={entry.count}
            removed={entry.removed}
            onClick={entry.count > 0 ? () => onFilter(entry.shortCode) : null}
          />
        ))}
      </div>
    </div>
  );
}

function ZonesPanel({
  entries,
  onFilter,
}: {
  entries: ZoneEntry[];
  onFilter: (zoneCode: string) => void;
}) {
  return (
    <div className="px-4 py-4 sm:px-5 sm:py-5">
      <p className="text-[10px] uppercase tracking-widest text-ink-muted mb-3 px-1">
        Zones · {entries.length}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {entries.map(({ zone, image, count }, i) => (
          <EntryCard
            key={zone.code}
            index={i}
            image={image}
            label={zone.name ?? zone.code}
            altLabel={zone.name ?? zone.code}
            code={zone.code}
            count={count}
            capitalizeLabel
            onClick={count > 0 ? () => onFilter(zone.code) : null}
          />
        ))}
      </div>
    </div>
  );
}

interface EntryCardProps {
  /** Position in the grid, for the arrival stagger. */
  index: number;
  image: string | null;
  label: string;
  variety?: string | null;
  altLabel: string;
  code: string;
  count: number;
  removed?: boolean;
  capitalizeLabel?: boolean;
  onClick: (() => void) | null;
}

function EntryCard({
  index,
  image,
  label,
  variety,
  altLabel,
  code,
  count,
  removed,
  capitalizeLabel,
  onClick,
}: EntryCardProps) {
  const interactive = onClick !== null;
  const Tag = interactive ? "button" : "div";
  const tagProps = interactive
    ? {
        type: "button" as const,
        onClick,
        title: `Show ${count} photo${count === 1 ? "" : "s"}`,
      }
    : { "aria-disabled": true };

  return (
    <Tag
      {...tagProps}
      style={{ "--i": index } as CSSProperties}
      className={`info-card-in group flex flex-col rounded-md overflow-hidden bg-white/3 ring-1 ring-inset ring-white/5 text-left ${
        interactive
          ? "hover:ring-accent/40 hover:bg-white/5 transition-colors cursor-pointer"
          : "opacity-60"
      }`}
    >
      <div className="relative aspect-square overflow-hidden bg-surface">
        {image ? (
          <RevealImg
            src={imageSrc(image, 400)}
            alt={altLabel}
            loading="lazy"
            decoding="async"
            data-vt-thumb
            className={`absolute inset-0 w-full h-full object-cover ${
              interactive ? "group-hover:scale-[1.02]" : ""
            } ${removed ? "grayscale [--reveal-opacity:0.6]" : ""}`}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-ink-faint text-[10px] font-mono">
            no image
          </div>
        )}
        {removed && (
          <span className="absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded-sm bg-amber-900/80 px-1 py-0.5 text-[9px] font-display uppercase tracking-wider text-amber-100 backdrop-blur-sm">
            <Trash2 size={9} strokeWidth={1.75} />
            Removed
          </span>
        )}
        <span className="absolute top-1.5 right-1.5 text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-black/55 text-white/75 backdrop-blur-sm">
          {count}
        </span>
      </div>
      <div className="px-2.5 py-2 min-w-0">
        <p
          className={`text-[11px] text-ink leading-tight truncate font-display ${capitalizeLabel ? "capitalize" : ""}`}
        >
          {label}
        </p>
        {variety && (
          <p className="text-[10px] text-white/40 italic leading-tight truncate mt-0.5">
            '{variety}'
          </p>
        )}
        <p className="text-[10px] text-accent mt-0.5 font-mono tracking-wide">{code}</p>
      </div>
    </Tag>
  );
}
