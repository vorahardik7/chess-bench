import Link from 'next/link';
import { getLatestResults } from '../lib/results';
import { getModelFamilies, latestUpdate } from '../lib/families';
import { formatDay } from '../lib/site';

const EXPLORE = [
  { href: '/', label: 'Charts' },
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/puzzles', label: 'Puzzle browser' },
  { href: '/models', label: 'All models' },
  { href: '/methodology', label: 'Methodology' },
];

function LinkColumn({ title, links }: { title: string; links: { href: string; label: string; external?: boolean }[] }) {
  return (
    <div>
      <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)]">{title}</h2>
      <ul className="mt-3 space-y-2 text-[13.5px]">
        {links.map((link) => (
          <li key={link.href}>
            {link.external ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                {link.label}
              </a>
            ) : (
              <Link href={link.href} className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                {link.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function SiteFooter() {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const updated = latestUpdate(results);

  return (
    <footer className="mt-16 border-t border-[var(--border)] pt-10 pb-4">
      <div className="grid gap-10 sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="max-w-xs">
          <Link href="/" className="inline-flex items-center gap-2.5" aria-label="ChessBench home">
            <span aria-hidden="true" className="grid h-6 w-6 grid-cols-2 grid-rows-2 overflow-hidden rounded-[4px] ring-1 ring-[var(--accent-border)]">
              <span className="bg-[var(--accent)]" />
              <span className="bg-[var(--surface-raised)]" />
              <span className="bg-[var(--surface-raised)]" />
              <span className="bg-[var(--accent)]" />
            </span>
            <span className="text-[16px] font-semibold tracking-[-0.02em]">ChessBench</span>
          </Link>
          <p className="mt-3 text-[13.5px] leading-6 text-[var(--text-secondary)]">
            An open benchmark of how language models play chess, on {results.puzzles.length} Lichess puzzles with strict
            move checking.
          </p>
          {updated && <p className="mt-3 text-[12.5px] text-[var(--text-tertiary)]">Results updated {formatDay(updated)}</p>}
        </div>
        <LinkColumn title="Explore" links={EXPLORE} />
        <LinkColumn
          title="Top models"
          links={families.slice(0, 5).map((family) => ({ href: `/models/${family.slug}`, label: family.name }))}
        />
        <LinkColumn
          title="Project"
          links={[
            { href: 'https://github.com/vorahardik7/chess-bench', label: 'Source on GitHub', external: true },
            { href: 'https://database.lichess.org/#puzzles', label: 'Lichess puzzle database', external: true },
          ]}
        />
      </div>
    </footer>
  );
}
