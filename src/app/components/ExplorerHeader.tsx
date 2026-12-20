'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { ChartScatter, Puzzle, Trophy, type LucideIcon } from 'lucide-react';

export type ExplorerIntro = { title: string; description: string };

const TABS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Charts', icon: ChartScatter },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/puzzles', label: 'Puzzle Browser', icon: Puzzle },
];

/**
 * Page heading and view switcher for the explorer pages. Lives in the explorer layout,
 * so it stays mounted between views and the pill slides instead of jumping.
 */
export default function ExplorerHeader({ intros }: { intros: Record<string, ExplorerIntro> }) {
  const pathname = usePathname();
  const intro = intros[pathname] ?? intros['/'];

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
      <div className="min-w-0">
        <h1 className="text-balance text-[25px] font-semibold leading-[1.15] tracking-[-0.035em] sm:text-[29px]">
          {intro.title}
        </h1>
        <p className="mt-1.5 max-w-[72ch] text-pretty text-[14px] leading-6 text-[var(--text-secondary)]">
          {intro.description}
        </p>
      </div>

      <nav
        aria-label="Explorer views"
        className="relative inline-flex w-fit shrink-0 items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-1"
      >
        {TABS.map((tab) => {
          const current = pathname === tab.href;
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={current ? 'page' : undefined}
              className={`relative flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors sm:px-4 ${
                current
                  ? 'text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]'
              }`}
            >
              {current && (
                <motion.span
                  layoutId="explorer-tab-pill"
                  className="absolute inset-0 rounded-lg bg-[var(--accent)] shadow-[0_2px_10px_-3px_var(--accent)]"
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
              <Icon className="relative h-4 w-4" strokeWidth={2.25} />
              <span className="relative">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
