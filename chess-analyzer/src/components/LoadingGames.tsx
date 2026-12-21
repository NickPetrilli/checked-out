/** Shown in place of a page while the last session's games are being restored. */
export default function LoadingGames() {
  return (
    <div
      role="status"
      className="wood-grain flex items-center justify-center text-sm min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-secondary)' }}
    >
      Loading your games…
    </div>
  );
}
