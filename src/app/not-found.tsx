import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="grid flex-1 place-items-center py-24 text-center">
      <div>
        <p className="font-mono text-[13px] uppercase tracking-[0.18em] text-[var(--accent)]">404</p>
        <h1 className="mt-3 text-[32px] font-semibold tracking-[-0.04em]">No such square on this board</h1>
        <p className="mt-2 text-[15px] text-[var(--text-secondary)]">The page you were looking for doesn&rsquo;t exist.</p>
        <div className="mt-6 flex justify-center gap-5 text-sm font-medium">
          <Link href="/" className="rounded-lg bg-[var(--accent-strong)] px-4 py-2.5 text-[var(--on-accent)] hover:bg-[var(--accent)]">
            Back to the charts
          </Link>
          <Link href="/models" className="self-center hover:text-[var(--accent-strong)]">
            Browse models →
          </Link>
        </div>
      </div>
    </div>
  );
}
