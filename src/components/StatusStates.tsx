import { useState } from "react";
import { usePresence } from "../hooks/usePresence";
import { CloudOff, EyeOff, HardDrive, LoaderCircle, Lock, Monitor } from "lucide-react";
import { signIn } from "../data/googleAuth";
import { setSourceMode } from "../data/source";

// Block heights for the wall's stand-in, in the wall's own rough proportions:
// a few portrait photos, a landscape or two, and a filler band.
const SKELETON_COLUMNS = [
  [62, 34, 48, 40],
  [40, 56, 30, 52],
  [50, 28, 60, 36],
];

/**
 * The wall before its photos are in: a few shimmering blocks laid out like the
 * masonry, over the space the wall will take. It fades in only if loading takes
 * longer than a moment, and fades out as the wall arrives underneath.
 */
export function WallSkeleton({ show }: { show: boolean }) {
  const { mounted, visible } = usePresence(show, 500);
  if (!mounted) return null;
  return (
    <div className="relative h-0" aria-hidden="true">
      <div
        className="wall-skeleton absolute inset-x-0 top-0 flex gap-1 pointer-events-none"
        data-state={visible ? "open" : "closed"}
      >
        {SKELETON_COLUMNS.map((col, c) => (
          <div key={c} className={`flex-1 flex flex-col gap-1 ${c === 2 ? "max-[620px]:hidden" : ""}`}>
            {col.map((h, i) => (
              <div
                key={i}
                className="shimmer rounded-sm"
                style={{ height: `${h}vw`, maxHeight: `${h * 4}px`, animationDelay: `${(c + i) * 120}ms` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Stand-in while the tree or food web chunk loads: a root with two branches
 * drawing themselves out, over and over, in the tree view's own line work.
 */
export function GraphSkeleton() {
  return (
    <div className="flex items-center justify-center py-32" aria-label="Loading" role="status">
      <svg
        width="96"
        height="64"
        viewBox="0 0 96 64"
        fill="none"
        className="graph-skeleton text-accent"
        aria-hidden="true"
      >
        <path pathLength={1} d="M8 32 C 32 32, 40 12, 64 12" />
        <path pathLength={1} d="M8 32 C 32 32, 40 52, 64 52" style={{ animationDelay: "160ms" }} />
        <circle cx="8" cy="32" r="3" />
        <circle cx="68" cy="12" r="3" style={{ animationDelay: "420ms" }} />
        <circle cx="68" cy="52" r="3" style={{ animationDelay: "580ms" }} />
      </svg>
    </div>
  );
}

export function SpinnerState() {
  return (
    <div className="flex items-center justify-center py-32">
      <LoaderCircle className="animate-spin h-8 w-8 text-ink-muted" />
    </div>
  );
}

export function ErrorState() {
  return (
    <div className="flex flex-col items-center justify-center py-32 text-center">
      <p className="text-ink-muted text-sm">Couldn't load the gallery.</p>
      <button
        onClick={() => window.location.reload()}
        className="mt-3 text-xs text-accent hover:text-accent-dim transition-colors"
      >
        Try again
      </button>
    </div>
  );
}

export function EmptyState({ onAdd }: { onAdd?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-32 text-center">
      {onAdd ? (
        <>
          <p className="text-ink-muted text-sm">Your garden is empty.</p>
          <button
            onClick={onAdd}
            className="mt-3 text-xs text-accent hover:text-accent-dim transition-colors font-display tracking-wider uppercase cursor-pointer"
          >
            Add your first plant
          </button>
        </>
      ) : (
        <p className="text-ink-muted text-sm">
          No organisms yet. Send a photo to the Telegram bot to get started.
        </p>
      )}
    </div>
  );
}

/**
 * Shown in Drive mode when there is no (or an expired) Google session.
 * Signing in re-triggers the data load via the auth-changed event.
 */
export function SignInState({ headerHeight = 0 }: { headerHeight?: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = () => {
    setBusy(true);
    setError(null);
    signIn()
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Sign-in failed");
      })
      .finally(() => setBusy(false));
  };

  return (
    <div
      // Center in the viewport space left below the sticky header. Uses min-height so
      // the content grows (and the page scrolls) only when it can't fit; the extra
      // 3rem matches <main>'s pb-12 so a fitting screen produces no scrollbar.
      className="flex flex-col items-center justify-center py-8 text-center px-6"
      style={{ minHeight: `calc(100dvh - ${headerHeight}px - 3rem)` }}
    >
      <CloudOff size={28} strokeWidth={1.25} className="text-ink-muted mb-4" />
      <p className="text-ink text-sm font-display">Your garden, in your Google Drive</p>
      <ul className="text-ink-muted text-xs mt-4 max-w-xs text-left leading-relaxed space-y-3">
        <li className="flex gap-2.5">
          <HardDrive size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" />
          <span>
            Build your journal using your own Google Drive for storage. Everything is saved to and
            read from a <span className="text-ink">PlantyJ</span> folder in your Drive. Nothing is
            stored on our servers.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Monitor size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" />
          <span>
            The site can only reach that data while you're signed in, and it only ever shows up in
            your browser. We don't collect it or use it for anything else.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Lock size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" />
          <span>
            Google only lets the site touch the files it creates. It can't see anything else in your
            Drive.
          </span>
        </li>
        <li className="flex gap-2.5">
          <EyeOff size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" />
          <span>
            Private by default — no one else can see your journal, and you'll only see your garden
            when you're signed in. If you ever want to, you can publish a read-only link to share
            it, and unpublish to make it private again at any time.
          </span>
        </li>
      </ul>
      <button
        onClick={handleSignIn}
        disabled={busy}
        className="mt-6 px-4 py-2 rounded-md bg-white/10 hover:bg-white/15 text-ink text-sm font-display tracking-wide transition-colors disabled:opacity-50 cursor-pointer"
      >
        {busy ? "Signing in…" : "Sign in with Google"}
      </button>
      {error && <p className="mt-3 text-xs text-rose-300">{error}</p>}
      <button
        onClick={() => setSourceMode("static")}
        className="mt-4 text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer"
      >
        ← Back to the founder's garden
      </button>
    </div>
  );
}
