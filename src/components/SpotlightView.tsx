import { useEffect, useMemo, useRef, useState, useCallback, type CSSProperties } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";
import type { Organism, Zone, ZonePic } from "../types";
import { organismTitle } from "../utils/display";
import { isOrganismRemoved } from "../utils/removed";
import { imageSrc, isWritable } from "../data/source";
import { deleteOrganism, deleteZone } from "../data/mutations";
import RevealImg from "./RevealImg";

const DOUBLE_CLICK_DELAY = 400;
const MOUSE_TOLERANCE = 20;
const TOUCH_TOLERANCE = 30;

export type SpotlightKind = "plant" | "zone";

interface Props {
  kind: SpotlightKind;
  subjectCode: string;
  allOrganisms: Organism[];
  /** Removed plant+zone combos; flagged with a Removed badge in the plant view. */
  removedSet?: Set<string>;
  zonePics: ZonePic[];
  zones: Zone[];
  onOpenViewer: (organism: Organism) => void;
  /** Drive mode: called after this whole plant/zone is deleted. */
  onDeleted?: () => void;
}

interface OrganismItem {
  kind: "plant";
  id: string;
  image: string;
  addedAt: string;
  width: number;
  height: number;
  organism: Organism;
}

interface ZoneItem {
  kind: "zone";
  id: string;
  image: string;
  addedAt: string;
  zoneCode: string;
}

type SpotlightItem = OrganismItem | ZoneItem;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function toOrganismItem(p: Organism): OrganismItem {
  return {
    kind: "plant",
    id: p.id,
    image: p.image,
    addedAt: p.addedAt,
    width: p.width,
    height: p.height,
    organism: p,
  };
}

function toZoneItem(z: ZonePic): ZoneItem {
  return {
    kind: "zone",
    id: z.id,
    image: z.image,
    addedAt: z.addedAt,
    zoneCode: z.zoneCode,
  };
}

export default function SpotlightView({
  kind,
  subjectCode,
  allOrganisms,
  removedSet,
  zonePics,
  zones,
  onOpenViewer,
  onDeleted,
}: Props) {
  const writable = isWritable();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Reset the delete affordance whenever the spotlight subject changes.
  useEffect(() => {
    setConfirmDelete(false);
    setDeleting(false);
    setDeleteError(null);
  }, [subjectCode, kind]);

  const handleDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    const run = kind === "plant" ? deleteOrganism(subjectCode) : deleteZone(subjectCode);
    run
      .then(() => onDeleted?.())
      .catch((err: unknown) => {
        setDeleteError(err instanceof Error ? err.message : "Delete failed");
        setConfirmDelete(false);
        setDeleting(false);
      });
  };

  const itemRemoved = useCallback(
    (it: SpotlightItem) =>
      it.kind === "plant" && !!removedSet && isOrganismRemoved(it.organism, removedSet),
    [removedSet],
  );
  const items = useMemo<SpotlightItem[]>(() => {
    if (kind === "plant") {
      const list: SpotlightItem[] = allOrganisms
        .filter((p) => p.shortCode === subjectCode)
        .map(toOrganismItem);
      return list.sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
    }
    const byAddedDesc = (a: SpotlightItem, b: SpotlightItem) =>
      new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
    const zoneItems: SpotlightItem[] = zonePics
      .filter((z) => z.zoneCode === subjectCode)
      .map(toZoneItem)
      .sort(byAddedDesc);
    const organismItems: SpotlightItem[] = allOrganisms
      .filter((p) => p.zoneCode === subjectCode)
      .map(toOrganismItem)
      .sort(byAddedDesc);
    return [...zoneItems, ...organismItems];
  }, [allOrganisms, zonePics, kind, subjectCode]);

  // A zone can only be deleted once it holds no journal entries — deleteZone
  // refuses otherwise so entries never dangle on a missing zone. Surface that
  // as a hint instead of a button that would always error.
  const zoneEntryCount = useMemo(
    () => (kind === "zone" ? items.filter((it) => it.kind === "plant").length : 0),
    [kind, items],
  );
  const canDeleteSubject = writable && (kind === "plant" || zoneEntryCount === 0);

  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);

  useEffect(() => {
    setSelectedId(items[0]?.id ?? null);
  }, [subjectCode, kind, items]);

  const hero = useMemo(
    () => items.find((p) => p.id === selectedId) ?? items[0] ?? null,
    [items, selectedId],
  );

  const headline = useMemo(() => {
    if (kind === "plant") {
      return hero?.kind === "plant" ? organismTitle(hero.organism) : subjectCode;
    }
    const z = zones.find((z) => z.code === subjectCode);
    return z?.name ?? subjectCode;
  }, [kind, hero, subjectCode, zones]);

  const subline = useMemo(() => {
    if (!hero) return null;
    if (kind === "plant" && hero.kind === "plant") {
      const z = zones.find((z) => z.code === hero.organism.zoneCode);
      return z?.name ?? hero.organism.zoneCode;
    }
    if (kind === "zone") {
      if (hero.kind === "plant") return organismTitle(hero.organism);
      return "zone photo";
    }
    return null;
  }, [hero, kind, zones]);

  // How this subject arrived, decided once when it mounts. Through a view
  // transition (a tab switch, a step through subjects, a thumbnail morphing
  // into the hero) the transition's crossfade and slide are the arrival: a rise
  // on top would land the crossfade on a near-empty view, which then fills in
  // a beat later, and the page blinks dark and shifts. This has to stick to the
  // element: an animation switched off only for the length of the transition
  // starts over when it's switched back on.
  const arrival = useMemo(() => {
    const root = document.documentElement.dataset;
    return "vtShared" in root ? "morphed" : "vt" in root ? "slid" : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, subjectCode]);

  if (items.length === 0 || !hero) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <p className="text-ink-muted text-sm font-display tracking-wide">NO IMAGES</p>
      </div>
    );
  }

  const heroSrc = imageSrc(hero.image);
  const heroTitle = hero.kind === "plant" ? organismTitle(hero.organism) : headline;
  const heroOpensViewer = hero.kind === "plant";

  // Keyed on the subject so moving to another plant or zone replays the
  // arrival (`.spotlight-rise` in index.css); picking a thumbnail doesn't.
  return (
    <div key={`${kind}:${subjectCode}`} className="pt-3 pb-6" data-arrival={arrival ?? undefined}>
      <div className="flex flex-col items-center">
        <div className="w-full max-w-[420px] mx-auto">
          <div
            className={`spotlight-rise vt-hero relative rounded-sm overflow-hidden bg-surface-raised flex items-center justify-center w-full ${
              heroOpensViewer ? "cursor-zoom-in" : "cursor-default"
            }`}
            style={{ height: "min(45vh, 360px)" }}
            onClick={() => {
              if (hero.kind === "plant") onOpenViewer(hero.organism);
            }}
            title={heroOpensViewer ? "Open in viewer" : undefined}
          >
            <RevealImg
              src={heroSrc}
              alt=""
              aria-hidden
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl brightness-50"
              draggable={false}
            />
            <RevealImg
              src={heroSrc}
              alt={heroTitle}
              className="relative z-10 block w-full h-full object-contain"
              draggable={false}
            />
            {itemRemoved(hero) && (
              <span className="absolute top-2 left-2 z-20 flex items-center gap-1 rounded-sm bg-amber-900/80 px-1.5 py-0.5 text-[10px] font-display uppercase tracking-wider text-amber-100 backdrop-blur-sm pointer-events-none">
                <Trash2 size={11} strokeWidth={1.75} />
                Removed
              </span>
            )}
          </div>

          <div
            className="spotlight-rise mt-3 px-1 flex items-baseline justify-between gap-3"
            style={{ "--i": 1 } as CSSProperties}
          >
            <div className="min-w-0">
              <h2
                className={`font-display text-ink leading-tight text-base sm:text-lg truncate ${
                  kind === "zone" ? "capitalize" : ""
                }`}
              >
                {headline}{" "}
                <span className="text-accent text-xs font-mono ml-1 align-middle">
                  {subjectCode}
                </span>
              </h2>
              {subline && <p className="text-xs text-ink-muted mt-0.5 leading-snug">{subline}</p>}
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <p className="text-[10px] text-ink-faint whitespace-nowrap font-mono">
                {formatDate(hero.addedAt)}
              </p>
              {canDeleteSubject && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-display uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 ${
                    confirmDelete
                      ? "bg-rose-900/60 text-rose-200 hover:bg-rose-900/80"
                      : "text-rose-300/70 hover:text-rose-300"
                  }`}
                >
                  {deleting ? (
                    <LoaderCircle size={11} className="animate-spin" />
                  ) : (
                    <Trash2 size={11} strokeWidth={1.75} />
                  )}
                  {confirmDelete
                    ? kind === "plant"
                      ? "Delete plant?"
                      : "Delete zone?"
                    : "Delete"}
                </button>
              )}
            </div>
          </div>
          {writable && kind === "zone" && zoneEntryCount > 0 && (
            <p className="mt-2 px-1 text-[10px] text-ink-faint text-right">
              Move or delete this zone's {zoneEntryCount} entr{zoneEntryCount === 1 ? "y" : "ies"} to
              remove it.
            </p>
          )}
          {deleteError && (
            <p className="mt-2 px-1 text-[11px] text-rose-300 text-right">{deleteError}</p>
          )}
        </div>
      </div>

      {items.length > 1 && (
        <div className="mt-6">
          <p
            className="spotlight-rise text-[10px] uppercase tracking-widest text-ink-muted mb-2 px-1"
            style={{ "--i": 2 } as CSSProperties}
          >
            {items.length} photo{items.length === 1 ? "" : "s"}
          </p>
          <div className="columns-3 sm:columns-4 md:columns-5 lg:columns-6 gap-1.5">
            {items.map((it, i) => {
              let thumbLabel: string | undefined;
              if (kind === "plant" && it.kind === "plant") {
                const z = zones.find((z) => z.code === it.organism.zoneCode);
                thumbLabel = z?.name ?? it.organism.zoneCode;
              } else if (kind === "zone" && it.kind === "plant") {
                thumbLabel = organismTitle(it.organism);
              }
              return (
                <Thumb
                  key={it.id}
                  item={it}
                  index={i}
                  active={it.id === hero.id}
                  removed={itemRemoved(it)}
                  label={thumbLabel}
                  onSingleClick={() => setSelectedId(it.id)}
                  onDoubleClick={() => {
                    if (it.kind === "plant") onOpenViewer(it.organism);
                    else setSelectedId(it.id);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface ThumbProps {
  item: SpotlightItem;
  /** Position in the strip, for the arrival stagger. */
  index: number;
  active: boolean;
  removed?: boolean;
  label?: string;
  onSingleClick: () => void;
  onDoubleClick: () => void;
}

function Thumb({ item, index, active, removed, label, onSingleClick, onDoubleClick }: ThumbProps) {
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastClick = useRef<{ time: number; x: number; y: number } | null>(null);

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      const now = Date.now();
      const isTouch = e.pointerType === "touch";
      const ref = isTouch ? lastTap : lastClick;
      const tolerance = isTouch ? TOUCH_TOLERANCE : MOUSE_TOLERANCE;
      const prev = ref.current;

      if (
        prev &&
        now - prev.time < DOUBLE_CLICK_DELAY &&
        Math.abs(e.clientX - prev.x) <= tolerance &&
        Math.abs(e.clientY - prev.y) <= tolerance
      ) {
        ref.current = null;
        onDoubleClick();
      } else {
        ref.current = { time: now, x: e.clientX, y: e.clientY };
        setTimeout(() => {
          if (ref.current && ref.current.time === now) {
            ref.current = null;
            onSingleClick();
          }
        }, DOUBLE_CLICK_DELAY);
      }
    },
    [onSingleClick, onDoubleClick],
  );

  const aspect =
    item.kind === "plant" && item.width && item.height && item.width > 0 && item.height > 0
      ? `${item.width} / ${item.height}`
      : "3 / 4";

  const altText = item.kind === "plant" ? organismTitle(item.organism) : "zone photo";

  return (
    <button
      type="button"
      onPointerUp={handlePointerUp}
      title={item.kind === "plant" ? "Click to enlarge · double-click to open" : "Click to enlarge"}
      className={`spotlight-thumb-in panel-item relative overflow-hidden rounded-sm bg-surface-raised group ring-1 ring-inset transition-shadow break-inside-avoid mb-1.5 block w-full ${
        active ? "ring-accent/70" : "ring-white/5 hover:ring-accent/30"
      }`}
      style={{ aspectRatio: aspect, "--i": index } as CSSProperties}
    >
      <RevealImg
        src={imageSrc(item.image, 800)}
        alt={altText}
        loading="lazy"
        decoding="async"
        className={`block w-full h-full object-cover ${removed ? "grayscale [--reveal-opacity:0.6]" : ""}`}
        draggable={false}
      />
      {removed && (
        <span className="absolute top-1 left-1 z-10 flex items-center gap-0.5 rounded-sm bg-amber-900/80 px-1 py-0.5 text-[9px] font-display uppercase tracking-wider text-amber-100 backdrop-blur-sm pointer-events-none">
          <Trash2 size={9} strokeWidth={1.75} />
          Removed
        </span>
      )}
      {label && (
        <span className="absolute bottom-0 inset-x-0 px-1.5 py-0.5 text-[12px] text-white/80 bg-linear-to-t from-black/80 to-black/20 leading-tight truncate pointer-events-none">
          {label}
        </span>
      )}
      {active && (
        <span className="absolute inset-0 ring-2 ring-inset ring-accent/80 rounded-sm pointer-events-none" />
      )}
    </button>
  );
}
