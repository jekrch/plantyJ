import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ExternalLink, Leaf, Pencil, Trash2 } from "lucide-react";
import type {
  AIAnalysis,
  AIVerdict,
  Annotation,
  Organism,
  Species,
  SpeciesTaxonomy,
  Zone,
  ZonePic,
} from "../types";
import { organismTitle } from "../utils/display";
import { safeHref } from "../utils/safeUrl";
import { imageSrc, isWritable } from "../data/source";
// Only writers ever open the edit sheet, and only after the drawer is already
// on screen — no reason for it to ride along with the viewer chunk.
const EditEntrySheet = lazy(() => import("./EditEntrySheet"));
import { ConservationStatus } from "./ConservationStatus";
import { ModelAttribution } from "./ModelAttribution";
import { PhenologyStrip } from "./PhenologyStrip";
import { TabBtn } from "./TreeView/CtrlBtn";
import TabIndicator from "./TabIndicator";
import { useTabTransition } from "../hooks/useTabTransition";
import { RelationsSubgraph } from "./TreeView/RelationsSubgraph";
import type { RelationshipsData } from "../hooks/useRelationships";
import { Presence } from "./Sheet";
import { EASE } from "../motion";

export type { AIAnalysis, AIVerdict };

const VERDICT_METER: Record<AIVerdict, { filled: number; color: string }> = {
  GOOD: { filled: 3, color: "text-accent" },
  MIXED: { filled: 2, color: "text-amber-300" },
  BAD: { filled: 1, color: "text-rose-300" },
};

function VerdictMeter({ verdict }: { verdict: AIVerdict }) {
  const { filled, color } = VERDICT_METER[verdict];
  return (
    <div
      className="inline-flex items-center gap-1.5"
      title={`${verdict} fit`}
      aria-label={`Ecological fit: ${verdict}`}
    >
      <div className="inline-flex items-center gap-0.5">
        {[0, 1, 2].map((i) => {
          const active = i < filled;
          return (
            <Leaf
              key={i}
              size={12}
              strokeWidth={1.5}
              className={active ? color : "text-white/15"}
              fill={active ? "currentColor" : "none"}
              style={{
                transform: `rotate(${-20 + i * 12}deg)`,
              }}
            />
          );
        })}
      </div>
      <span className={`text-[9px] uppercase tracking-widest font-mono ${color}`}>{verdict}</span>
    </div>
  );
}

interface Props {
  open: boolean;
  organism: Organism;
  allOrganisms: Organism[];
  zones: Zone[];
  zonePics: ZonePic[];
  annotations: Annotation[];
  speciesByShortCode: Map<string, Species>;
  aiAnalyses?: AIAnalysis[];
  relationships?: RelationshipsData;
  onSelectOrganism: (organism: Organism, group?: Organism[]) => void;
  onSelectTaxon: (name: string) => void;
  /** Drive mode: called after this entry is edited or deleted. */
  onEntryChanged?: () => void;
  topOffset?: number;
  bottomOffset?: number;
  closing?: boolean;
  slideDir?: "left" | "right" | null;
}

const TAXONOMY_RANKS: Array<keyof SpeciesTaxonomy> = [
  "kingdom",
  "phylum",
  "class",
  "order",
  "family",
  "genus",
  "species",
];

const DESCRIPTION_PREVIEW_CHARS = 260;

function firstSentenceOrTrim(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const lastBoundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
  );
  if (lastBoundary > max * 0.5) return slice.slice(0, lastBoundary + 1);
  const lastSpace = slice.lastIndexOf(" ");
  return `${slice.slice(0, lastSpace > 0 ? lastSpace : max).trimEnd()}…`;
}

interface TaxonomyRow {
  rank: keyof SpeciesTaxonomy;
  value: string;
  matchingShortCodes: string[];
}

const DRAWER_TABS = ["info", "web"] as const;

export default function OrganismInfoDrawer({
  open,
  organism,
  allOrganisms,
  zones,
  zonePics,
  annotations,
  speciesByShortCode,
  aiAnalyses = [],
  relationships,
  onSelectOrganism,
  onSelectTaxon,
  onEntryChanged,
  topOffset = 0,
  bottomOffset = 0,
  closing = false,
  slideDir = null,
}: Props) {
  const [descExpanded, setDescExpanded] = useState(false);
  const [expandedRank, setExpandedRank] = useState<keyof SpeciesTaxonomy | null>(null);
  const [tab, setTab] = useState<"info" | "web">("info");
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabT = useTabTransition(tab, DRAWER_TABS);
  const shown = tabT.shown;
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setDescExpanded(false);
    setExpandedRank(null);
    setTab("info");
    setEditing(false);
  }, [organism.id]);

  const species = speciesByShortCode.get(organism.shortCode) ?? null;

  const sameOrganismTimeline = allOrganisms
    .filter((p) => p.shortCode === organism.shortCode && p.id !== organism.id)
    .sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());

  const zoneNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const z of zones) if (z.name) m.set(z.code, z.name);
    return m;
  }, [zones]);

  const zoneDescByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const z of zones) if (z.description) m.set(z.code, z.description);
    return m;
  }, [zones]);

  const matchingZonePic = useMemo(() => {
    const candidates = zonePics.filter((z) => z.zoneCode === organism.zoneCode);
    if (candidates.length === 0) return null;
    const target = new Date(organism.addedAt).getTime();
    let best = candidates[0];
    let bestDelta = Math.abs(new Date(best.addedAt).getTime() - target);
    for (let i = 1; i < candidates.length; i++) {
      const delta = Math.abs(new Date(candidates[i].addedAt).getTime() - target);
      if (delta < bestDelta) {
        best = candidates[i];
        bestDelta = delta;
      }
    }
    return best;
  }, [zonePics, organism.zoneCode, organism.addedAt]);

  const sharingZone = allOrganisms
    .filter((p) => p.shortCode !== organism.shortCode && p.zoneCode === organism.zoneCode)
    .reduce<Organism[]>((acc, p) => {
      if (!acc.some((existing) => existing.shortCode === p.shortCode)) acc.push(p);
      return acc;
    }, []);

  const sharingHeader = `Others in ${zoneNameByCode.get(organism.zoneCode) ?? organism.zoneCode}`;

  // Groups that scope the viewer's prev/next when a related image is clicked,
  // so paging stays within the group instead of the whole gallery. Sorted
  // newest-first to match the spotlight views.
  const byAddedDesc = (a: Organism, b: Organism) =>
    new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
  const plantGroup = useMemo(
    () => allOrganisms.filter((p) => p.shortCode === organism.shortCode).sort(byAddedDesc),
    [allOrganisms, organism.shortCode],
  );
  const zoneGroup = useMemo(
    () => allOrganisms.filter((p) => p.zoneCode === organism.zoneCode).sort(byAddedDesc),
    [allOrganisms, organism.zoneCode],
  );

  const otherVernaculars = useMemo(() => {
    if (!species?.vernacularNames?.length) return [] as string[];
    const known = new Set(
      [organism.commonName, species.commonName]
        .filter((s): s is string => !!s)
        .map((s) => s.toLowerCase()),
    );
    const seen = new Set<string>();
    return species.vernacularNames.filter((n) => {
      const key = n.toLowerCase();
      if (known.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [species, organism.commonName]);

  const organismByShortCode = useMemo(() => {
    const m = new Map<string, Organism>();
    for (const p of allOrganisms) if (!m.has(p.shortCode)) m.set(p.shortCode, p);
    return m;
  }, [allOrganisms]);

  const taxonomyRows: TaxonomyRow[] = useMemo(() => {
    if (!species?.taxonomy) return [];
    return TAXONOMY_RANKS.flatMap((rank) => {
      const value = species.taxonomy?.[rank];
      if (!value) return [];
      const matching: string[] = [];
      for (const [code, sp] of speciesByShortCode) {
        if (sp.taxonomy?.[rank] === value) matching.push(code);
      }
      return [{ rank, value: value as string, matchingShortCodes: matching }];
    });
  }, [species, speciesByShortCode]);

  const relationCount = useMemo(() => {
    if (!relationships?.loaded) return 0;
    return (relationships.neighbors.get(organism.shortCode) ?? []).length;
  }, [relationships, organism.shortCode]);

  const hasRelations = relationCount > 0;

  const bioclipSpeciesId = organism.bioclipSpeciesId?.trim() || null;
  const bioclipCommonName = organism.bioclipCommonName?.trim() || null;
  const bioclipWikiUrl = organism.bioclipWikiUrl?.trim() || null;
  const bioclipScore = typeof organism.bioclipScore === "number" ? organism.bioclipScore : null;
  const recordedSpecies = species?.fullName?.trim() || organism.fullName?.trim() || null;
  const bioclipMatch: "match" | "genus" | "mismatch" | null = (() => {
    if (!bioclipSpeciesId || !recordedSpecies) return null;
    const a = bioclipSpeciesId.toLowerCase();
    const b = recordedSpecies.toLowerCase();
    if (a === b) return "match";
    const genusA = a.split(/\s+/)[0];
    const genusB = b.split(/\s+/)[0];
    if (genusA && genusA === genusB) return "genus";
    return "mismatch";
  })();

  const description = species?.description?.trim().replace(/(?<!\n)\n(?!\n)/g, "\n\n") || null;
  const needsTruncation = !!description && description.length > DESCRIPTION_PREVIEW_CHARS;
  const visibleDescription = description
    ? descExpanded || !needsTruncation
      ? description
      : firstSentenceOrTrim(description, DESCRIPTION_PREVIEW_CHARS)
    : null;

  const note = organism.description?.trim() || null;
  const tags = organism.tags ?? [];

  const organismAnnotation =
    annotations.find((a) => a.shortCode === organism.shortCode && a.zoneCode === null) ?? null;
  const zoneAnnotation =
    annotations.find(
      (a) => a.shortCode === organism.shortCode && a.zoneCode === organism.zoneCode,
    ) ?? null;
  const zoneName = zoneNameByCode.get(organism.zoneCode) ?? organism.zoneCode;

  const annotationSections: Array<
    { key: string; label: string } & (
      | { kind: "note"; text: string }
      | { kind: "tags"; tags: string[] }
    )
  > = [];
  const addAnnotation = (
    keyBase: string,
    labelPrefix: string,
    description: string | null | undefined,
    tagList: string[] | undefined,
  ) => {
    if (description) {
      annotationSections.push({
        key: `${keyBase}-note`,
        label: `${labelPrefix} notes`,
        kind: "note",
        text: description,
      });
    }
    if (tagList && tagList.length > 0) {
      annotationSections.push({
        key: `${keyBase}-tags`,
        label: `${labelPrefix} tags`,
        kind: "tags",
        tags: tagList,
      });
    }
  };
  addAnnotation("plant", "Plant", organismAnnotation?.description, organismAnnotation?.tags);
  addAnnotation("zone", zoneName, zoneAnnotation?.description, zoneAnnotation?.tags);
  addAnnotation("photo", "Photo", note, tags);
  // Tags first (compact chips), notes after — stable within each group.
  annotationSections.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "tags" ? -1 : 1));

  const currentAnalysis = useMemo(() => {
    return (
      aiAnalyses.find(
        (a) => a.shortCode === organism.shortCode && a.zoneCode === organism.zoneCode,
      ) ?? null
    );
  }, [aiAnalyses, organism.shortCode, organism.zoneCode]);

  const show = open && !closing;

  let transform = show ? "translateY(0)" : "translateY(100vh)";
  if (slideDir && !show) {
    transform = `translateX(${slideDir === "left" ? "-100%" : "100%"})`;
  }
  // When the viewer closes with the drawer up, it fades where it is instead of
  // sliding away. Only while it's open: a drawer already put away stays
  // off-screen, or it would snap into view for the length of the fade.
  if (closing && open) transform = "translateY(0)";

  return (
    <div
      className="absolute inset-x-0 z-15 flex flex-col overflow-hidden"
      style={{
        top: topOffset,
        bottom: bottomOffset,
        transform,
        opacity: closing ? 0 : 1,
        transition: closing
          ? `opacity 250ms ${EASE.inQuick}`
          : slideDir
            ? `transform 280ms ${EASE.outGlide}`
            : show
              ? `transform 380ms ${EASE.outExpo}`
              : `transform 260ms ${EASE.inQuick}`,
        pointerEvents: show ? "auto" : "none",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="flex-1 min-h-0 flex flex-col"
        style={{
          opacity: show ? 1 : 0,
          transform: show ? "translateY(0)" : "translateY(12px)",
          transition: `opacity 250ms ${EASE.outSoft} 150ms, transform 250ms ${EASE.outSoft} 150ms`,
        }}
      >
        {/* ── Tab strip — fixed, only when this organism has relationships ── */}
        {hasRelations && (
          <div className="shrink-0 px-6 pt-0 sm:px-10 sm:pt-0">
            <div className="max-w-lg lg:max-w-xl mx-auto w-full">
              <div
                ref={tabsRef}
                role="tablist"
                className="relative flex items-center gap-4 border-b border-white/10"
              >
                <TabIndicator containerRef={tabsRef} activeKey={tab} />
                <TabBtn active={tab === "info"} onClick={() => setTab("info")}>
                  Info
                </TabBtn>
                <TabBtn active={tab === "web"} onClick={() => setTab("web")}>
                  Web
                  <span className="ml-1 text-ink-faint normal-case tracking-normal">
                    ({relationCount})
                  </span>
                </TabBtn>
              </div>
            </div>
          </div>
        )}

        {/* ── Info tab — scrollable content ── */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto info-modal-scroll thin-scroll ${shown !== "info" ? "hidden" : tabT.className}`}
          style={tabT.style}
          onAnimationEnd={tabT.onAnimationEnd}
        >
          <div className="px-6 py-6 sm:px-10 sm:py-8 space-y-5 max-w-lg lg:max-w-xl mx-auto w-full">
            {/* Organism identity */}
            <div
              className="relative overflow-hidden rounded px-4 py-3"
              style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
            >
              {organism.image && (
                <div
                  className="absolute inset-y-0 right-0 w-2/3 sm:w-1/2 pointer-events-none z-0"
                  style={{
                    WebkitMaskImage: "linear-gradient(to right, transparent, black 80%)",
                    maskImage: "linear-gradient(to right, transparent, black 80%)",
                  }}
                >
                  <img
                    src={imageSrc(organism.image, 800)}
                    alt=""
                    className="w-full h-full object-cover opacity-40 mix-blend-luminosity"
                  />
                </div>
              )}
              <div className="relative z-10 pointer-events-none">
                <p className="text-[10px] uppercase tracking-widest text-white/50 mb-1.5">
                  {organism.kind === "animal" ? "Animal" : "Plant"}
                </p>
                <p className="font-display text-sm text-white/90 leading-snug">
                  {organismTitle(organism)}{" "}
                  <span className="text-accent text-xs">{organism.shortCode}</span>
                </p>
                {organism.fullName && organism.commonName && (
                  <p className="text-[11px] text-white/50 italic mt-0.5">
                    {organism.fullName}
                    {organism.variety && ` '${organism.variety}'`}
                  </p>
                )}
                {!organism.commonName && organism.variety && (
                  <p className="text-[11px] text-white/40 mt-0.5">'{organism.variety}'</p>
                )}
                {zoneAnnotation?.removed && (
                  <span className="mt-2 inline-flex items-center gap-1.5 rounded-sm bg-amber-900/60 px-2 py-1 text-[10px] font-display uppercase tracking-wider text-amber-100">
                    <Trash2 size={11} strokeWidth={1.75} />
                    Removed from {zoneName}
                  </span>
                )}
              </div>
            </div>

            {/* Drive mode: manage this entry */}
            {isWritable() && (
              <button
                onClick={() => setEditing(true)}
                className="flex items-center gap-1.5 text-[10px] font-display uppercase tracking-wider text-accent hover:text-accent-dim transition-colors cursor-pointer"
              >
                <Pencil size={11} strokeWidth={1.75} />
                Edit entry
              </button>
            )}

            {/* Organism, zone, and photo annotations — each note/tags section
                flows side by side, wrapping only when it runs out of room */}
            {annotationSections.length > 0 && (
              <>
                <div className="border-t border-white/8" />
                <div className="flex flex-wrap gap-x-4 gap-y-3 items-start">
                  {annotationSections.map((s) =>
                    s.kind === "note" ? (
                      <div key={s.key} className="grow basis-40 min-w-40">
                        <p className={`${LABEL_CLS} mb-1.5`}>{s.label}</p>
                        <p className="text-xs text-white/55 leading-relaxed whitespace-pre-line">
                          {s.text}
                        </p>
                      </div>
                    ) : (
                      <div key={s.key} className="shrink-0 max-w-56">
                        <p className={`${LABEL_CLS} mb-1.5`}>{s.label}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {s.tags.map((t) => (
                            <span key={t} className={TAG_CHIP}>
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </>
            )}

            {/* Same organism timeline */}
            {sameOrganismTimeline.length > 0 && (
              <>
                <div className="border-t border-white/8" />
                <div>
                  <div className="flex items-center gap-1.5 mb-2 text-[10px] uppercase tracking-widest text-white/50">
                    <span>
                      More photos of this {organism.kind === "animal" ? "animal" : "plant"}
                    </span>
                    <span className="text-white/20 normal-case tracking-normal">
                      · {sameOrganismTimeline.length}
                    </span>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1 info-related-scroll">
                    {sameOrganismTimeline.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectOrganism(p, plantGroup)}
                        className="relative shrink-0 h-24 rounded-sm overflow-hidden bg-white/5 ring-1 ring-inset ring-white/5 hover:ring-white/25 transition-colors"
                        style={{ aspectRatio: `${p.width} / ${p.height}` }}
                        title={new Date(p.addedAt).toLocaleDateString()}
                      >
                        <img
                          src={imageSrc(p.image, 400)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <span className="absolute bottom-0 inset-x-0 px-1.5 py-0.5 text-[9px] text-white/80 bg-gradient-to-t from-black/80 to-transparent leading-tight">
                          {new Date(p.addedAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Zone */}
            <div
              className="relative overflow-hidden rounded px-4 py-5"
              style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
            >
              {matchingZonePic && (
                <div
                  className="absolute inset-y-0 right-0 w-4/5 sm:w-1/2 pointer-events-none z-0"
                  style={{
                    WebkitMaskImage: "linear-gradient(to right, transparent, black 20%)",
                    maskImage: "linear-gradient(to right, transparent, black 20%)",
                  }}
                >
                  <img
                    src={imageSrc(matchingZonePic.image, 800)}
                    alt=""
                    className="w-full h-full object-cover opacity-40 mix-blend-luminosity"
                  />
                </div>
              )}

              <div className="relative z-10 pointer-events-none">
                <p className="text-[10px] uppercase tracking-widest text-white/50 mb-1.5">Zone</p>
                <p className="font-display text-sm text-white/90 leading-snug">
                  {zoneNameByCode.get(organism.zoneCode) ?? organism.zoneCode}{" "}
                  <span className="text-accent text-xs">{organism.zoneCode}</span>
                </p>
                {zoneDescByCode.get(organism.zoneCode) && (
                  <p className="text-xs text-white/60 leading-snug mt-1 w-3/5 sm:w-1/2">
                    {zoneDescByCode.get(organism.zoneCode)}
                  </p>
                )}
              </div>
            </div>

            {/* Other organisms sharing a zone */}
            {sharingZone.length > 0 && (
              <>
                <div className="border-t border-white/8" />
                <div>
                  <div className="flex items-center gap-1.5 mb-2 text-[10px] uppercase tracking-widest text-white/50">
                    <span>{sharingHeader}</span>
                    <span className="text-white/20 normal-case tracking-normal">
                      · {sharingZone.length}
                    </span>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1 info-related-scroll">
                    {sharingZone.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectOrganism(p, zoneGroup)}
                        className="relative shrink-0 h-24 rounded-sm overflow-hidden bg-white/5 ring-1 ring-inset ring-white/5 hover:ring-white/25 transition-colors"
                        style={{ aspectRatio: `${p.width} / ${p.height}` }}
                        title={p.commonName ?? p.shortCode}
                      >
                        <img
                          src={imageSrc(p.image, 400)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <span className="absolute bottom-0 inset-x-0 px-1.5 py-0.5 text-[9px] text-white/80 bg-gradient-to-t from-black/80 to-transparent leading-tight">
                          {p.commonName ?? p.shortCode}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Species overview */}
            {description && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/50 mb-1.5">
                  About this species
                </p>
                <p className="text-xs text-white/55 leading-relaxed whitespace-pre-line">
                  {visibleDescription}
                </p>
                {needsTruncation && (
                  <button
                    type="button"
                    onClick={() => setDescExpanded((v) => !v)}
                    className="mt-1.5 text-[10px] uppercase tracking-widest text-accent/80 hover:text-accent transition-colors cursor-pointer"
                  >
                    {descExpanded ? "Show less" : "Read more"}
                  </button>
                )}
              </div>
            )}

            {/* Vernacular names */}
            {otherVernaculars.length > 0 && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/50 mb-1.5">
                  Also known as
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {otherVernaculars.map((name) => (
                    <span
                      key={name}
                      className="text-[11px] leading-none px-2 py-1 rounded-sm bg-white/5 text-white/55 italic"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Taxonomic lineage */}
            {taxonomyRows.length > 0 && (
              <div>
                <div className="flex items-baseline justify-between mb-2">
                  <p className="text-[10px] uppercase tracking-widest text-white/50">
                    Classification
                  </p>
                  <p className="text-[9px] uppercase tracking-widest text-white/20">
                    tap to view in tree
                  </p>
                </div>
                <ol className="space-y-1">
                  {taxonomyRows.map((row, idx) => {
                    const isLast = idx === taxonomyRows.length - 1;
                    const siblingCodes = row.matchingShortCodes.filter(
                      (c) => c !== organism.shortCode,
                    );
                    const total = row.matchingShortCodes.length;
                    const isExpandable = siblingCodes.length > 0;
                    const isExpanded = expandedRank === row.rank;
                    return (
                      <li key={row.rank} style={{ paddingLeft: `${idx * 10}px` }}>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[9px] uppercase tracking-widest text-white/35 w-14 shrink-0 font-mono">
                            {row.rank}
                          </span>
                          <button
                            type="button"
                            onClick={() => onSelectTaxon(row.value)}
                            className={`text-left hover:text-accent transition-colors cursor-pointer ${
                              isLast ? "text-accent italic" : "text-white/65"
                            }`}
                            title={`View ${row.value} in tree (${total} organism${total === 1 ? "" : "s"})`}
                          >
                            {row.value}
                          </button>
                          {isExpandable && (
                            <button
                              type="button"
                              onClick={() => setExpandedRank(isExpanded ? null : row.rank)}
                              className="ml-auto inline-flex items-center gap-0.5 text-[10px] text-white/35 hover:text-white/70 transition-colors cursor-pointer px-1.5 py-0.5 rounded-sm hover:bg-white/5"
                              title={
                                isExpanded
                                  ? "Hide siblings"
                                  : `Show ${siblingCodes.length} other${siblingCodes.length === 1 ? "" : "s"}`
                              }
                              aria-expanded={isExpanded}
                            >
                              <span className="tabular-nums">+{siblingCodes.length}</span>
                              <ChevronDown
                                size={11}
                                strokeWidth={1.5}
                                style={{
                                  transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                                  transition: "transform 0.2s ease-out",
                                }}
                              />
                            </button>
                          )}
                        </div>
                        {isExpandable && isExpanded && (
                          <div
                            className="flex flex-wrap gap-1.5 mt-1.5 mb-1"
                            style={{ paddingLeft: "calc(3.5rem + 0.5rem)" }}
                          >
                            {siblingCodes.map((code) => {
                              const sibOrganism = organismByShortCode.get(code);
                              const sibSpecies = speciesByShortCode.get(code);
                              const label =
                                sibOrganism?.commonName ??
                                sibOrganism?.fullName ??
                                sibSpecies?.commonName ??
                                sibSpecies?.fullName ??
                                code;
                              const focusName = sibSpecies?.taxonomy?.species ?? null;
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => focusName && onSelectTaxon(focusName)}
                                  disabled={!focusName}
                                  className="text-[11px] leading-none px-2 py-1 rounded-sm bg-white/5 text-white/60 hover:bg-accent/15 hover:text-accent transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default"
                                  title={sibSpecies?.fullName ?? sibOrganism?.fullName ?? code}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {/* Native range */}
            {species?.nativeRange && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/50 mb-1.5">
                  Native range
                </p>
                <p className="text-xs text-white/55 leading-relaxed">{species.nativeRange}</p>
              </div>
            )}

            {/* Conservation status */}
            {species?.conservation && (
              <ConservationStatus
                conservation={species.conservation}
                url={species.references.find((r) => r.name === "NatureServe Explorer")?.url}
              />
            )}

            {/* Seasonal timeline */}
            {species?.phenology && species.phenology.stages.length > 0 && (
              <PhenologyStrip
                phenology={species.phenology}
                url={species.references.find((r) => r.name === "iNaturalist")?.url}
              />
            )}

            {/* BioCLIP prediction */}
            {bioclipSpeciesId && (
              <>
                <div className="border-t border-white/8" />
                <div>
                  <div className="flex items-baseline justify-between mb-2">
                    <p className="text-[10px] uppercase tracking-widest text-white/50">
                      BioCLIP prediction
                    </p>
                    {bioclipScore !== null && (
                      <p className="text-[9px] uppercase tracking-widest text-white/35 tabular-nums">
                        {(bioclipScore * 100).toFixed(1)}% confidence
                      </p>
                    )}
                  </div>
                  <div
                    className="rounded px-4 py-3 space-y-2"
                    style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
                  >
                    <div>
                      {bioclipMatch !== "match" ? (
                        <a
                          href={
                            safeHref(bioclipWikiUrl) ||
                            `https://www.google.com/search?q=${encodeURIComponent(bioclipSpeciesId ?? "")}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-display text-sm text-white/70 italic leading-snug hover:text-accent transition-colors inline-flex items-center gap-1"
                        >
                          {bioclipSpeciesId}
                          <ExternalLink
                            size={10}
                            strokeWidth={1.5}
                            className="shrink-0 not-italic"
                          />
                        </a>
                      ) : (
                        <p className="font-display text-sm text-white/70 italic leading-snug">
                          {bioclipSpeciesId}
                        </p>
                      )}
                      {bioclipCommonName && (
                        <p className="text-[11px] text-white/50 mt-0.5">{bioclipCommonName}</p>
                      )}
                    </div>
                    {bioclipMatch && recordedSpecies && (
                      <p
                        className={`text-[11px] leading-snug ${
                          bioclipMatch === "match"
                            ? "text-accent/90"
                            : bioclipMatch === "genus"
                              ? "text-amber-300/80"
                              : "text-rose-300/80"
                        }`}
                      >
                        {bioclipMatch === "match" &&
                          `Agrees with the recorded species (${recordedSpecies}).`}
                        {bioclipMatch === "genus" &&
                          `Same genus as the recorded species (${recordedSpecies}), but a different species.`}
                        {bioclipMatch === "mismatch" &&
                          `Disagrees with the recorded species (${recordedSpecies}).`}
                      </p>
                    )}
                  </div>
                  <a
                    href="https://imageomics.github.io/bioclip/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-white/55 hover:text-accent transition-colors mt-2 px-2 py-1 rounded-sm bg-white/5 hover:bg-white/8"
                  >
                    About BioCLIP
                    <ExternalLink size={10} strokeWidth={1.5} />
                  </a>
                </div>
              </>
            )}

            {/* Sources */}
            {((species?.references && species.references.length > 0) ||
              (organism.kind === "animal" && organism.fullName)) && (
              <>
                <div className="border-t border-white/8" />
                <div>
                  <p className="text-[10px] uppercase tracking-widest text-white/50 mb-2">
                    Sources
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {species?.references?.map((ref) => (
                      <a
                        key={ref.url}
                        href={safeHref(ref.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-white/55 hover:text-accent transition-colors px-2 py-1 rounded-sm bg-white/5 hover:bg-white/8"
                      >
                        {ref.name}
                        <ExternalLink size={10} strokeWidth={1.5} />
                      </a>
                    ))}
                    {organism.kind === "animal" && organism.fullName && (
                      <a
                        href={`https://www.inaturalist.org/taxa/search?q=${encodeURIComponent(organism.fullName)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-white/55 hover:text-accent transition-colors px-2 py-1 rounded-sm bg-white/5 hover:bg-white/8"
                      >
                        iNaturalist
                        <ExternalLink size={10} strokeWidth={1.5} />
                      </a>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* AI Ecological Fit Analysis */}
            {currentAnalysis && (
              <>
                <div className="border-t border-white/8" />
                <div>
                  <div className="flex items-center justify-between mb-2 gap-2">
                    <p className="text-[10px] uppercase tracking-widest text-white/50 inline-flex items-center gap-1.5">
                      Ecological Fit Analysis (AI-generated)
                      <ModelAttribution iconSize={11} />
                    </p>
                    <VerdictMeter verdict={currentAnalysis.verdict} />
                  </div>
                  <div
                    className="rounded px-4 py-3"
                    style={{ backgroundColor: "rgba(255,255,255,0.04)" }}
                  >
                    <p className="text-xs text-white/60 leading-relaxed whitespace-pre-line">
                      {currentAnalysis.analysis}
                    </p>
                    {currentAnalysis.references && currentAnalysis.references.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {currentAnalysis.references.map((url) => {
                          let label = url;
                          try {
                            label = new URL(url).hostname.replace("www.", "");
                          } catch (e) {
                            // Keep raw URL or fallback if parsing fails
                          }
                          return (
                            <a
                              key={url}
                              href={safeHref(url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] text-white/40 hover:text-accent transition-colors px-1.5 py-0.5 rounded-sm bg-white/5 hover:bg-white/8"
                            >
                              {label}
                              <ExternalLink size={8} strokeWidth={1.5} />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* ── Web tab — relationship graph ── */}
        {hasRelations && relationships && (
          <div
            className={`flex-1 min-h-0 flex flex-col ${shown !== "web" ? "hidden" : tabT.className}`}
            style={tabT.style}
            onAnimationEnd={tabT.onAnimationEnd}
          >
            <RelationsSubgraph
              centerCode={organism.shortCode}
              centerLabel={organismTitle(organism)}
              organisms={allOrganisms}
              relationships={relationships.relationships}
              neighbors={relationships.neighbors}
              typeById={relationships.typeById}
              organismsByCode={organismByShortCode}
              outerClassName="flex-1 min-h-0 flex flex-col gap-2 px-3 pt-3 pb-3"
              graphClassName="relative flex-1 min-h-0 overflow-hidden rounded"
            />
          </div>
        )}
      </div>

      <Presence show={editing}>
        <Suspense fallback={null}>
          <EditEntrySheet
            organism={organism}
            zones={zones}
            zonePics={zonePics}
            onClose={() => setEditing(false)}
            onChanged={() => onEntryChanged?.()}
          />
        </Suspense>
      </Presence>
    </div>
  );
}

const TAG_CHIP = "text-[10px] leading-none px-1.5 py-[3.9px] rounded-sm bg-white/8 text-white/35";
const LABEL_CLS = "text-[10px] uppercase tracking-widest text-white/50";
