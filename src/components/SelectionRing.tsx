/**
 * A selected node's mark: a ring that draws itself round from the top, one
 * ripple outward, then a slow breath (`.sel-ring` / `.sel-ripple`). Keyed on
 * the selection by its caller, so a fresh selection draws it again.
 */
export default function SelectionRing({ r, color, thin }: { r: number; color: string; thin?: boolean }) {
  return (
    <g pointerEvents="none">
      <circle r={r} fill="none" stroke={color} strokeWidth={thin ? 1 : 1.4} className="sel-ripple" />
      <circle
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={thin ? 1 : 1.4}
        pathLength={1}
        className="sel-ring"
      />
    </g>
  );
}
