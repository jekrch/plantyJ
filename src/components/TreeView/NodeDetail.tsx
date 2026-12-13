import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ExternalLink, Leaf, LoaderCircle, Pencil, Sprout, Trash2, X } from "lucide-react";
import type { HierarchyPointNode } from "d3-hierarchy";
import type { Organism, Species, TaxaInfo, Zone } from "../../types";
import type { RawNode } from "./types";
import { RANK_LABEL } from "./types";
import { organismTitle } from "../../utils/display";
import { safeHref } from "../../utils/safeUrl";
import { imageSrc, isWritable } from "../../data/source";
import { deleteOrganism, updatePlantNames, updateSpecies, updateTaxon } from "../../data/mutations";
import { speciesPicsFor } from "./treeUtils";
import { TabBtn } from "./CtrlBtn";
import type { AIAnalysis, AIVerdict } from "../OrganismInfoDrawer";
import { ModelAttribution } from "../ModelAttribution";
import { RelationsSubgraph } from "./RelationsSubgraph";
import type { RelationshipsData } from "../../hooks/useRelationships";
import { useDragDismiss } from "../../hooks/useDragDismiss";
import { useTabTransition } from "../../hooks/useTabTransition";
import { useLazyBackstop } from "../../hooks/useLazyBackstop";
import TabIndicator from "../TabIndicator";

interface Props {
  node: HierarchyPointNode<RawNode>;
  organisms: Organism[];
  taxa: Record<string, TaxaInfo>;
  zones: Zone[];
  speciesByShortCode: Map<string, Species>;
  aiAnalyses?: AIAnalysis[];
  relationships?: RelationshipsData;
  isClosing?: boolean;
  onAnimationEnd?: () => void;
  onClose: () => void;
  onOpenOrganismInList: (organism: Organism, list: Organism[]) => void;
  onSpotlightOrganism: (shortCode: string) => void;
}

const VERDICT_COLOR: Record<AIVerdict, { color: string; filled: number }> = {
  GOOD: { color: "text-accent", filled: 3 },
  MIXED: { color: "text-amber-300", filled: 2 },
  BAD: { color: "text-rose-300", filled: 1 },
};

const analysisId = (a: AIAnalysis) => `${a.shortCode}::${a.zoneCode}`;

function VerdictBadge({ verdict }: { verdict: AIVerdict }) {
  const { color, filled } = VERDICT_COLOR[verdict];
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
              size={11}
              strokeWidth={1.5}
              className={active ? color : "text-white/15"}
              fill={active ? "currentColor" : "none"}
              style={{ transform: `rotate(${-20 + i * 12}deg)` }}
            />
          );
        })}
      </div>
      <span className={`text-[9px] uppercase tracking-widest font-mono ${color}`}>{verdict}</span>
    </div>
  );
}

const TAB_ORDER = ["info", "images", "relations"] as const;

export function NodeDetail({
  node,
  organisms,
  taxa,
  zones,
  speciesByShortCode,
  aiAnalyses = [],
  relationships,
  isClosing,
  onAnimationEnd,
  onClose,
  onOpenOrganismInList,
  onSpotlightOrganism,
}: Props) {
  const isLeaf = !!node.data.organism;

  const organismsByCode = useMemo(() => {
    const m = new Map<string, Organism>();
    for (const p of organisms) {
      const existing = m.get(p.shortCode);
      if (!existing || new Date(p.addedAt) > new Date(existing.addedAt)) {
        m.set(p.shortCode, p);
      }
    }
    return m;
  }, [organisms]);

  const relationCount = useMemo(() => {
    if (!isLeaf || !node.data.shortCode || !relationships) return 0;
    return (relationships.neighbors.get(node.data.shortCode) ?? []).length;
  }, [isLeaf, node, relationships]);

  // A species with multiple varieties is rendered as an internal node whose
  // children are the individual varieties; it carries no organism/shortCode of
  // its own. It still represents a single species, so surface that species'
  // info — every variety resolves to the same species record.
  const isVarietyParent = !isLeaf && (node.children ?? []).some((c) => c.data.rank === "variety");
  const showSpeciesInfo = isLeaf || isVarietyParent;
  const speciesShortCode = isLeaf
    ? (node.data.shortCode ?? null)
    : isVarietyParent
      ? (node.descendants().find((d) => d.data.shortCode)?.data.shortCode ?? null)
      : null;
  const species = speciesShortCode ? (speciesByShortCode.get(speciesShortCode) ?? null) : null;

  const taxaInfo = taxa[node.data.name];
  const description = showSpeciesInfo
    ? (species?.description ?? null)
    : (taxaInfo?.description ?? null);
  const references: { name: string; url: string }[] = showSpeciesInfo
    ? (species?.references ?? [])
    : taxaInfo?.url
      ? [{ name: "Wikipedia", url: taxaInfo.url }]
      : [];

  const [tab, setTab] = useState<"info" | "images" | "relations">("info");
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabT = useTabTransition(tab, TAB_ORDER);
  const shown = tabT.shown;

  // Drag the panel down by its handle to close it, as with the sheets.
  const panelRef = useRef<HTMLDivElement>(null);
  const dragHandlers = useDragDismiss({ panelRef, onDismiss: onClose });

  // The plant record (plants.json) is the source of truth for the displayed
  // scientific/common name and the link to a species entry, so name edits target
  // it; the species entry is mirrored by the mutation.
  const repOrganism = speciesShortCode ? (organismsByCode.get(speciesShortCode) ?? null) : null;

  // Drive users can edit inline. Species/variety nodes edit the plant's
  // scientific + common name and the species description; internal clade nodes
  // edit the Wikipedia-sourced taxa entry (description + source URL). A species
  // node needs a resolvable plant to key the write on.
  const canEdit = isWritable() && (showSpeciesInfo ? !!speciesShortCode : true);
  const [editing, setEditing] = useState(false);
  const [draftFullName, setDraftFullName] = useState("");
  const [draftCommonName, setDraftCommonName] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [draftUrl, setDraftUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Whole-organism delete, offered on leaf nodes (a single shortCode) only.
  const deletableCode = isWritable() && isLeaf ? (node.data.shortCode ?? null) : null;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setTab("info");
    setEditing(false);
    setConfirmDelete(false);
    setDeleting(false);
  }, [node]);

  const handleDelete = () => {
    if (!deletableCode) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setSaveError(null);
    deleteOrganism(deletableCode)
      .then(() => onClose())
      .catch((err) => {
        setSaveError(err instanceof Error ? err.message : "Delete failed");
        setConfirmDelete(false);
        setDeleting(false);
      });
  };

  const startEdit = () => {
    if (showSpeciesInfo) {
      setDraftFullName(repOrganism?.fullName ?? species?.fullName ?? "");
      setDraftCommonName(repOrganism?.commonName ?? species?.commonName ?? "");
      setDraftDesc(species?.description ?? "");
    } else {
      setDraftDesc(taxaInfo?.description ?? "");
      setDraftUrl(taxaInfo?.url ?? "");
    }
    setSaveError(null);
    setEditing(true);
  };

  const saveEdit = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      if (showSpeciesInfo) {
        const fullName = draftFullName.trim() || null;
        const commonName = draftCommonName.trim() || null;
        const description = draftDesc.trim() || null;
        const nameChanged =
          fullName !== (repOrganism?.fullName ?? null) ||
          commonName !== (repOrganism?.commonName ?? null);
        // All shortCodes under this species node share one identity.
        const targetCodes = node
          .descendants()
          .map((d) => d.data.shortCode)
          .filter((c): c is string => !!c);
        // Route through the plant mutation when names change (or when there's no
        // species entry yet to hold a description-only edit); otherwise just
        // save the description onto the existing species record.
        if (nameChanged || (!species && fullName)) {
          await updatePlantNames(targetCodes, { fullName, commonName, description });
        } else if (species) {
          await updateSpecies(species.id, { description });
        }
      } else {
        await updateTaxon(node.data.name, { description: draftDesc.trim(), url: draftUrl.trim() });
      }
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const speciesAnalyses = useMemo(() => {
    if (!showSpeciesInfo) return [] as AIAnalysis[];
    const codes = new Set(
      node
        .descendants()
        .map((d) => d.data.shortCode)
        .filter((c): c is string => !!c),
    );
    return aiAnalyses.filter((a) => codes.has(a.shortCode));
  }, [showSpeciesInfo, node, aiAnalyses]);

  const zoneNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const z of zones) if (z.name) m.set(z.code, z.name);
    return m;
  }, [zones]);

  const [selectedAnalysis, setSelectedAnalysis] = useState<string | null>(null);

  useEffect(() => {
    setSelectedAnalysis(speciesAnalyses[0] ? analysisId(speciesAnalyses[0]) : null);
  }, [speciesAnalyses]);

  const currentAnalysis = useMemo(() => {
    if (speciesAnalyses.length === 0) return null;
    return speciesAnalyses.find((a) => analysisId(a) === selectedAnalysis) ?? speciesAnalyses[0];
  }, [speciesAnalyses, selectedAnalysis]);

  const shortCodes = useMemo(() => {
    const set = new Set<string>();
    node.descendants().forEach((d) => {
      if (d.data.shortCode) set.add(d.data.shortCode);
    });
    return set;
  }, [node]);

  const items = useMemo(() => {
    if (isLeaf) {
      return organisms
        .filter((p) => p.shortCode === node.data.shortCode!)
        .sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
    }
    const repByCode = new Map<string, Organism>();
    for (const p of organisms) {
      if (!shortCodes.has(p.shortCode)) continue;
      const existing = repByCode.get(p.shortCode);
      if (!existing || new Date(p.addedAt) > new Date(existing.addedAt)) {
        repByCode.set(p.shortCode, p);
      }
    }
    return Array.from(repByCode.values()).sort((a, b) =>
      organismTitle(a).localeCompare(organismTitle(b)),
    );
  }, [isLeaf, node, organisms, shortCodes]);

  const ancestry = node
    .ancestors()
    .reverse()
    .filter((n) => n.depth > 0);
  const title = isLeaf ? organismTitle(node.data.organism!) : node.data.name;
  const subtitle = isLeaf ? node.data.organism?.fullName : RANK_LABEL[node.data.rank];

  const firstImage = items[0]?.image ?? null;

  return (
    <div
      ref={panelRef}
      className={`${isClosing ? "slide-down-out" : "slide-up-in"} relative overflow-hidden bg-surface-raised border border-ink-faint/20 rounded-t-xl h-[45vh] flex flex-col shadow-2xl`}
      onAnimationEnd={(e) => {
        // Only the panel's own slide, not the animations of what's inside it.
        if (e.target === e.currentTarget) onAnimationEnd?.();
      }}
    >
      <div
        className="absolute top-0 inset-x-0 h-4 flex justify-center pt-1 z-20 touch-none cursor-grab"
        {...dragHandlers}
        onPointerDown={(e) => {
          // Keep the tree canvas underneath from starting a pan.
          e.stopPropagation();
          dragHandlers.onPointerDown(e);
        }}
        aria-hidden="true"
      >
        <span className="block h-1 w-9 rounded-full bg-white/15" />
      </div>
      {firstImage && (
        <div
          className="absolute inset-y-0 right-0 w-3/4 pointer-events-none z-[-1]"
          style={{
            WebkitMaskImage: "linear-gradient(to right, transparent, black 45%)",
            maskImage: "linear-gradient(to right, transparent, black 45%)",
          }}
        >
          <img
            src={imageSrc(firstImage, 800)}
            alt=""
            className="w-full h-full object-cover opacity-[0.05] mix-blend-luminosity"
            draggable={false}
          />
        </div>
      )}
      <div className="shrink-0 px-3 pt-3">
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-sm font-display text-ink leading-tight">{title}</h3>
              {subtitle && (
                <span className="text-[10px] font-mono uppercase tracking-wider text-ink-faint">
                  {subtitle}
                </span>
              )}
            </div>
            {ancestry.length > 0 && (
              <p className="text-[10px] font-mono text-ink-faint mt-1 truncate">
                {ancestry.map((a) => a.data.name).join(" › ")}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="flex items-center justify-center h-7 w-7 rounded-md text-ink-muted hover:text-ink hover:bg-white/5 transition-colors"
            title="Close (Esc)"
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div
          ref={tabsRef}
          role="tablist"
          className="relative flex items-center gap-4 border-b border-ink-faint/20"
        >
          <TabIndicator containerRef={tabsRef} activeKey={tab} />
          <TabBtn active={tab === "info"} onClick={() => setTab("info")}>
            Info
          </TabBtn>
          <TabBtn active={tab === "images"} onClick={() => setTab("images")}>
            Images
            {items.length > 0 && (
              <span className="ml-1 text-ink-faint normal-case tracking-normal">
                ({items.length})
              </span>
            )}
          </TabBtn>
          {isLeaf && relationships && (
            <TabBtn active={tab === "relations"} onClick={() => setTab("relations")}>
              Web
              {relationCount > 0 && (
                <span className="ml-1 text-ink-faint normal-case tracking-normal">
                  ({relationCount})
                </span>
              )}
            </TabBtn>
          )}
        </div>
      </div>

      <div
        className={`flex-1 min-h-0 relative ${tabT.className}`}
        style={tabT.style}
        onAnimationEnd={tabT.onAnimationEnd}
      >
        <div
          aria-hidden={shown !== "info"}
          className={`h-full overflow-y-auto px-3 pt-3 pb-3 thin-scroll flex flex-col gap-3 ${shown !== "info" ? "hidden" : ""}`}
        >
          <div className="flex-1">
            {!editing && (canEdit || deletableCode) && (
              <div className="flex justify-end items-center gap-3 mb-1.5">
                {canEdit && (
                  <button
                    type="button"
                    onClick={startEdit}
                    className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-ink-muted hover:text-accent transition-colors"
                  >
                    <Pencil size={11} strokeWidth={1.5} />
                    Edit
                  </button>
                )}
                {deletableCode && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleting}
                    className={`inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider transition-colors disabled:opacity-50 ${
                      confirmDelete
                        ? "text-rose-300"
                        : "text-ink-muted hover:text-rose-300"
                    }`}
                  >
                    {deleting ? (
                      <LoaderCircle size={11} strokeWidth={1.5} className="animate-spin" />
                    ) : (
                      <Trash2 size={11} strokeWidth={1.5} />
                    )}
                    {confirmDelete ? "Delete organism?" : "Delete"}
                  </button>
                )}
              </div>
            )}
            {editing ? (
              <div className="space-y-2">
                {showSpeciesInfo && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <label className="flex-1">
                      <span className="block text-[9px] font-mono uppercase tracking-wider text-ink-faint mb-1">
                        Species (scientific name)
                      </span>
                      <input
                        value={draftFullName}
                        onChange={(e) => setDraftFullName(e.target.value)}
                        placeholder="e.g. Viola sororia"
                        className="w-full rounded bg-white/5 border border-white/10 px-2.5 py-1.5 text-[12px] italic text-ink placeholder:text-ink-faint placeholder:not-italic focus:outline-none focus:border-accent/50"
                      />
                    </label>
                    <label className="flex-1">
                      <span className="block text-[9px] font-mono uppercase tracking-wider text-ink-faint mb-1">
                        Common name
                      </span>
                      <input
                        value={draftCommonName}
                        onChange={(e) => setDraftCommonName(e.target.value)}
                        placeholder="e.g. Common blue violet"
                        className="w-full rounded bg-white/5 border border-white/10 px-2.5 py-1.5 text-[12px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-accent/50"
                      />
                    </label>
                  </div>
                )}
                <textarea
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  rows={6}
                  placeholder={`Description for ${title}`}
                  className="w-full rounded bg-white/5 border border-white/10 px-2.5 py-1.5 text-[12px] leading-relaxed text-ink placeholder:text-ink-faint focus:outline-none focus:border-accent/50 thin-scroll resize-y"
                />
                {!showSpeciesInfo && (
                  <input
                    value={draftUrl}
                    onChange={(e) => setDraftUrl(e.target.value)}
                    placeholder="Source URL (optional)"
                    className="w-full rounded bg-white/5 border border-white/10 px-2.5 py-1.5 text-[11px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-accent/50"
                  />
                )}
                {saveError && <p className="text-[11px] text-rose-300">{saveError}</p>}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    disabled={saving}
                    className="text-[11px] px-2.5 py-1 rounded-sm text-ink-muted hover:text-ink hover:bg-white/5 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={saveEdit}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-sm bg-accent/20 text-accent ring-1 ring-inset ring-accent/40 hover:bg-accent/30 transition-colors disabled:opacity-50"
                  >
                    {saving ? (
                      <LoaderCircle size={12} strokeWidth={1.5} className="animate-spin" />
                    ) : (
                      <Check size={12} strokeWidth={1.5} />
                    )}
                    Save
                  </button>
                </div>
              </div>
            ) : description ? (
              <p className="text-[12px] leading-relaxed text-ink/90 max-w-[60em] whitespace-pre-line">
                {description.replace(/(?<!\n)\n(?!\n)/g, "\n\n")}
              </p>
            ) : (
              <p className="text-[11px] text-ink-faint italic">
                No description available for {title}.
              </p>
            )}
          </div>
          {references.length > 0 && (
            <div className="pt-2 border-t border-ink-faint/15">
              <div className="text-[9px] font-mono uppercase tracking-wider text-ink-faint mb-1.5">
                Sources
              </div>
              <div className="flex flex-wrap gap-1.5">
                {references.map((r) => (
                  <a
                    key={r.url}
                    href={safeHref(r.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-accent transition-colors px-2 py-1 rounded-sm bg-white/5 hover:bg-white/8"
                  >
                    {r.name}
                    <ExternalLink size={10} strokeWidth={1.5} />
                  </a>
                ))}
              </div>
            </div>
          )}
          {currentAnalysis && (
            <div className="pt-2 border-t border-ink-faint/15">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="text-[9px] font-mono uppercase tracking-wider text-ink-faint inline-flex items-center gap-1.5">
                  Ecological Fit Analysis (AI-generated)
                  <ModelAttribution iconSize={10} />
                </div>
                <VerdictBadge verdict={currentAnalysis.verdict} />
              </div>
              {speciesAnalyses.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1 mb-1.5">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-ink-faint mr-1">
                    {isVarietyParent ? "Variety" : "Zone"}
                  </span>
                  {speciesAnalyses.map((a) => {
                    const active = analysisId(a) === analysisId(currentAnalysis);
                    const org = organismsByCode.get(a.shortCode);
                    const zoneName = zoneNameByCode.get(a.zoneCode) ?? a.zoneCode;
                    const label = isVarietyParent && org ? organismTitle(org) : zoneName;
                    return (
                      <button
                        key={analysisId(a)}
                        type="button"
                        onClick={() => setSelectedAnalysis(analysisId(a))}
                        className={`text-[10px] leading-none px-2 py-1 rounded-sm transition-colors cursor-pointer ${
                          active
                            ? "bg-accent/20 text-accent ring-1 ring-inset ring-accent/40"
                            : "bg-white/5 text-ink-muted hover:bg-white/10 hover:text-ink"
                        }`}
                        title={isVarietyParent ? `${label} · ${zoneName}` : label}
                      >
                        {label}
                        <span className="ml-1 text-[9px] font-mono opacity-60">{a.zoneCode}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[10px] text-ink-faint mb-1.5">
                  {(() => {
                    const org =
                      isVarietyParent ? organismsByCode.get(currentAnalysis.shortCode) : undefined;
                    const zoneName =
                      zoneNameByCode.get(currentAnalysis.zoneCode) ?? currentAnalysis.zoneCode;
                    return (
                      <>
                        {org ? (
                          <>
                            <span className="text-ink-muted">{organismTitle(org)}</span> in{" "}
                          </>
                        ) : (
                          "Zone: "
                        )}
                        <span className="text-ink-muted">{zoneName}</span>{" "}
                        <span className="font-mono opacity-60">{currentAnalysis.zoneCode}</span>
                      </>
                    );
                  })()}
                </div>
              )}
              <p className="text-[12px] leading-relaxed text-ink/85 whitespace-pre-line">
                {currentAnalysis.analysis}
              </p>
              {currentAnalysis.references && currentAnalysis.references.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {currentAnalysis.references.map((url) => {
                    let label = url;
                    try {
                      label = new URL(url).hostname.replace("www.", "");
                    } catch {
                      // keep raw URL
                    }
                    return (
                      <a
                        key={url}
                        href={safeHref(url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-ink-muted hover:text-accent transition-colors px-1.5 py-0.5 rounded-sm bg-white/5 hover:bg-white/8"
                      >
                        {label}
                        <ExternalLink size={9} strokeWidth={1.5} />
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div
          aria-hidden={shown !== "images"}
          className={`h-full overflow-y-auto px-3 pt-3 pb-3 thin-scroll ${shown !== "images" ? "hidden" : ""}`}
        >
          {items.length === 0 ? (
            <p className="text-[11px] text-ink-faint">No images yet.</p>
          ) : (
            <div className="columns-3 sm:columns-4 md:columns-5 lg:columns-6 gap-1.5">
              {items.map((p) => {
                const aspect = p.width && p.height ? `${p.width} / ${p.height}` : "3 / 4";
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenOrganismInList(p, speciesPicsFor(organisms, p.shortCode))}
                    className="panel-item relative overflow-hidden rounded-sm bg-surface ring-1 ring-inset ring-white/5 hover:ring-accent/40 transition-shadow break-inside-avoid mb-1.5 block w-full"
                    style={{ aspectRatio: aspect }}
                  >
                    <PanelImg src={imageSrc(p.image, 800)} alt={organismTitle(p)} />
                    {!isLeaf && (
                      <span className="absolute bottom-0 inset-x-0 px-1.5 py-0.5 text-[10px] text-white/85 bg-linear-to-t from-black/80 to-black/20 leading-tight truncate pointer-events-none">
                        {organismTitle(p)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {isLeaf && node.data.shortCode && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => onSpotlightOrganism(node.data.shortCode!)}
                className="flex items-center gap-1.5 text-[11px] font-display tracking-wider uppercase text-accent hover:text-accent-dim transition-colors"
              >
                <Sprout size={12} strokeWidth={1.5} />
                Spotlight this organism
              </button>
            </div>
          )}
        </div>

        {isLeaf && relationships && node.data.shortCode && (
          <div
            aria-hidden={shown !== "relations"}
            className={`h-full overflow-y-auto px-3 pt-3 pb-3 thin-scroll ${shown !== "relations" ? "hidden" : ""}`}
          >
            <RelationsSubgraph
              centerCode={node.data.shortCode}
              centerLabel={title}
              organisms={organisms}
              relationships={relationships.relationships}
              neighbors={relationships.neighbors}
              typeById={relationships.typeById}
              organismsByCode={organismsByCode}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** A lazy thumbnail in the images grid; see `useLazyBackstop` for why. */
function PanelImg({ src, alt }: { src: string; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const loading = useLazyBackstop(ref, true);
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      className="block w-full h-full object-cover"
      draggable={false}
    />
  );
}
