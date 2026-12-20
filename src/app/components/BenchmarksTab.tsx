'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { getModelLogoPath, getModelLogoClass } from './utils';
import ModelFilterDropdown from './ModelFilterDropdown';
import { countBaseModels, familySlug, parseModelFamily } from '../lib/models';
import styles from './Standings.module.css';
import type { ExplorerResults } from '../lib/results.types';

type BenchModel = {
  id: string;
  name: string;
  score: number;
  breakdown?: Record<string, number>;
};

const RANK_COLORS = ['var(--accent)', 'var(--rank-2)', 'var(--rank-3)'];

function trackCellStyle(value: number) {
  const pct = 4 + 32 * (value / 100) ** 4;
  return {
    background: `color-mix(in srgb, var(--success) ${pct}%, transparent)`,
  };
}

type SortDir = 'asc' | 'desc';
type SortKey = string;

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <ChevronDown className="size-3.5 opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60" />;
  return dir === 'asc' ? (
    <ChevronUp className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
  ) : (
    <ChevronDown className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
  );
}

export default function BenchmarksTab({
  results,
}: {
  results: ExplorerResults;
}) {
  const models = useMemo<BenchModel[]>(
    () =>
      results.models.map((model) => ({
        id: model.id,
        name: model.name,
        score: model.score,
        breakdown: model.breakdown,
      })),
    [results.models]
  );
  const puzzles = useMemo<Array<{ level: string }>>(
    () => results.puzzles.map((puzzle) => ({ level: puzzle.level })),
    [results.puzzles]
  );
  const [selectedModels, setSelectedModels] = useState<Set<string>>(
    () => new Set([...results.models].sort((a, b) => b.score - a.score).map((model) => model.id))
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const modelFilterOptions = useMemo(() => {
    return [...models]
      .sort((a, b) => b.score - a.score)
      .filter((m) =>
        normalizedQuery.length === 0
          ? true
          : m.name.toLowerCase().includes(normalizedQuery) || m.id.toLowerCase().includes(normalizedQuery)
      )
      .map((m) => ({ id: m.id, label: m.name }));
  }, [models, normalizedQuery]);

  // Rank by accuracy across every model, so it stays put when the table is sorted or filtered.
  // Ties share a rank (1, 2, 2, 4).
  const rankById = useMemo(() => {
    const sorted = [...models].sort((a, b) => b.score - a.score);
    const ranks = new Map<string, number>();
    sorted.forEach((m, i) => {
      const prev = sorted[i - 1];
      ranks.set(m.id, prev && prev.score === m.score ? ranks.get(prev.id)! : i + 1);
    });
    return ranks;
  }, [models]);

  const modelsByScore = useMemo(() => {
    return [...models]
      .filter((m) => selectedModels.has(m.id))
      .filter((m) =>
        normalizedQuery.length === 0
          ? true
          : m.name.toLowerCase().includes(normalizedQuery) || m.id.toLowerCase().includes(normalizedQuery)
      )
      .sort((a, b) => b.score - a.score);
  }, [models, normalizedQuery, selectedModels]);

  const costByModel = useMemo(() => {
    return new Map(
      results.models.map((model) => [
        model.id,
        {
          totalCost: model.summary.totalCost,
          totalPromptTokens: model.summary.totalPromptTokens,
          totalCompletionTokens: model.summary.totalCompletionTokens,
        },
      ])
    );
  }, [results.models]);

  const trackIds = useMemo(() => {
    const ids = new Set<string>();
    puzzles.forEach((p) => {
      ids.add(p.level);
    });
    const order = ['mateIn1', 'mate1', 'mateIn2', 'mate2', 'fork', 'pin', 'hangingPiece'];
    const rank = (id: string) => (order.indexOf(id) + 1) || order.length + 1;
    return Array.from(ids).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }, [puzzles]);

  const trackDescription = (id: string) => {
    switch (id) {
      case 'mateIn1':
      case 'mate1': return 'Force checkmate in one move.';
      case 'mateIn2':
      case 'mate2': return 'Force checkmate in two moves (3 plies).';
      case 'fork': return 'Attack two or more enemy pieces at once.';
      case 'pin': return 'A piece is stuck because moving it loses a more valuable piece.';
      case 'hangingPiece': return 'Win an undefended enemy piece.';
      default: return 'Track-level accuracy.';
    }
  };

  const trackLabel = (id: string) => {
    const mateMatch = /^(?:mateIn|mate)(\d+)$/i.exec(id);
    if (mateMatch) return `Mate in ${mateMatch[1]}`;
    if (id === 'hangingPiece') return 'Hanging';
    return id
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const trackSortKey = (id: string) => `track:${id}`;

  const leaderboardModels = useMemo(() => {
    const sorted = [...modelsByScore];

    const getNumeric = (m: BenchModel): number => {
      switch (sortKey) {
        case 'score':
          return m.score;
        case 'totalCost': {
          const row = costByModel.get(m.id);
          if (typeof row?.totalCost === 'number') return row.totalCost;
          return sortDir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
        }
        case 'totalTokens': {
          const row = costByModel.get(m.id);
          if (typeof row?.totalPromptTokens === 'number' && typeof row?.totalCompletionTokens === 'number') {
            return row.totalPromptTokens + row.totalCompletionTokens;
          }
          return sortDir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
        }
        case 'name':
          return 0;
        default:
          if (sortKey.startsWith('track:')) {
            const track = sortKey.slice('track:'.length);
            return m.breakdown?.[track] ?? (sortDir === 'asc' ? Infinity : -Infinity);
          }
          return 0;
      }
    };

    sorted.sort((a, b) => {
      if (sortKey === 'name') {
        const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const va = getNumeric(a);
      const vb = getNumeric(b);
      const cmp = va === vb ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) : va - vb;
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [costByModel, modelsByScore, sortDir, sortKey]);

  const selectedBaseModelCount = useMemo(
    () => countBaseModels(leaderboardModels),
    [leaderboardModels]
  );

  const selectedCostTotals = useMemo(() => {
    let totalCost = 0;
    let totalTokens = 0;
    for (const model of modelsByScore) {
      const row = costByModel.get(model.id);
      if (!row) continue;
      if (typeof row.totalCost === 'number') totalCost += row.totalCost;
      if (typeof row.totalPromptTokens === 'number' && typeof row.totalCompletionTokens === 'number') {
        totalTokens += row.totalPromptTokens + row.totalCompletionTokens;
      }
    }
    return { totalCost, totalTokens };
  }, [costByModel, modelsByScore]);

  const ariaSort = (key: SortKey) =>
    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined;

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    if (key === 'name' || key === 'totalCost' || key === 'totalTokens') {
      setSortDir('asc');
    } else {
      setSortDir('desc');
    }
  };

  const columns = [
    { key: 'name', label: 'Model', title: 'Sort by model name' },
    { key: 'score', label: 'Accuracy', title: 'Share of puzzles solved' },
    ...trackIds.map(id => ({ key: trackSortKey(id), label: trackLabel(id), title: trackDescription(id) })),
    { key: 'totalCost', label: 'Cost', title: 'Total run cost in USD' },
    { key: 'totalTokens', label: 'Tokens', title: 'Total prompt and completion tokens' },
  ];

  return (
    <section id="benchmarks" className={`chart-card scroll-mt-8 ${styles.panel}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2>Model standings</h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {selectedBaseModelCount} {selectedBaseModelCount === 1 ? 'model' : 'models'} · {leaderboardModels.length} of {models.length} runs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[160px] sm:flex-none sm:min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--text-secondary)' }}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search models..."
              aria-label="Search models"
              className="h-9 w-full rounded-lg pl-9 pr-3 text-[13px] transition-colors placeholder:text-[var(--text-secondary)] hover:border-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
              style={{
                background: 'var(--surface-raised)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <ModelFilterDropdown
            selected={selectedModels}
            options={modelFilterOptions}
            onChange={setSelectedModels}
            totalCount={models.length}
            label="Filter models"
          />
        </div>
      </div>

      <div className="mt-5">
        {leaderboardModels.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
            No models match this search or filter.
            <button type="button" className="text-[var(--accent)]" onClick={() => {
              setSearchQuery('');
              setSelectedModels(new Set(models.map(model => model.id)));
            }}>Show all runs</button>
          </div>
        ) : (
          <>
            <dl className={styles.summary}>
              <div>
                <dt>Best accuracy</dt>
                <dd className="text-[var(--accent-strong)]">{modelsByScore[0].score.toFixed(1)}%</dd>
              </div>
              <div>
                <dt>Average accuracy</dt>
                <dd>{(modelsByScore.reduce((sum, m) => sum + m.score, 0) / modelsByScore.length).toFixed(1)}%</dd>
              </div>
              <div>
                <dt>Total cost</dt>
                <dd>${selectedCostTotals.totalCost.toFixed(2)}</dd>
              </div>
              <div>
                <dt>Total tokens</dt>
                <dd>{selectedCostTotals.totalTokens.toLocaleString()}</dd>
              </div>
            </dl>
            <div className={styles.viewport} role="region" aria-label="Model standings" tabIndex={0}>
              <table className={styles.table}>
                <caption className="sr-only">Global accuracy ranks, tactic accuracy and usage by model run</caption>
                <thead>
                  <tr>
                    {columns.map(({ key, label, title }) => (
                      <th key={key} scope="col" aria-sort={ariaSort(key)}>
                        <button type="button" title={title} className="group" onClick={() => toggleSort(key)}>
                          {key === 'name' && <span className={styles.rank} aria-hidden="true">#</span>}
                          {label}
                          <SortIcon active={sortKey === key} dir={sortDir} />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {leaderboardModels.map(model => {
                    const cost = costByModel.get(model.id);
                    const rank = rankById.get(model.id)!;
                    const logo = getModelLogoPath(model.id);
                    const { name, effort } = parseModelFamily(model);
                    return (
                      <tr key={model.id}>
                        <th scope="row">
                          <div className={styles.identity}>
                            <span className={styles.rank} data-medal={rank <= 3 || undefined} style={{ color: RANK_COLORS[rank - 1] }}>
                              <span className="sr-only">Overall rank </span>{rank}
                            </span>
                            {logo && <Image src={logo} alt="" width={18} height={18} unoptimized className={`size-[18px] ${getModelLogoClass(logo)}`} />}
                            <Link href={`/models/${familySlug(name)}`} className={styles.name}>{name}</Link>
                            {effort && <span className={styles.effort}>{effort}</span>}
                          </div>
                        </th>
                        <td className={styles.score}>{model.score.toFixed(1)}%</td>
                        {trackIds.map(id => {
                          const value = model.breakdown?.[id];
                          return (
                            <td key={id}>
                              {value == null ? '—' : (
                                <span className={styles.heat} style={trackCellStyle(value)}>
                                  {value.toFixed(1)}%
                                </span>
                              )}
                            </td>
                          );
                        })}
                        <td>{typeof cost?.totalCost === 'number' ? `$${cost.totalCost.toFixed(2)}` : '—'}</td>
                        <td>
                          {typeof cost?.totalCompletionTokens === 'number' && typeof cost.totalPromptTokens === 'number'
                            ? (cost.totalPromptTokens + cost.totalCompletionTokens).toLocaleString()
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-[13px] text-[var(--text-secondary)]">
              Ranks reflect overall accuracy across all runs. Brighter green means more puzzles solved within a tactic.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
