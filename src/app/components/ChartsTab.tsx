'use client';

import Image from 'next/image';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import CostChart, { defaultValueSelection } from './CostChart';
import ModelFilterDropdown from './ModelFilterDropdown';
import { getModelLogoClass, getModelLogoPath } from './utils';
import { parseModelFamily } from '../lib/models';
import type { ExplorerResults, ModelView } from '../lib/results.types';

const EFFORT_ORDER = ['low', 'medium', 'high'] as const;
type EffortKey = (typeof EFFORT_ORDER)[number];

const tacticNames: Record<string, string> = {
  mateIn1: 'Mate in 1', mate1: 'Mate in 1',
  mateIn2: 'Mate in 2', mate2: 'Mate in 2',
  fork: 'Fork', pin: 'Pin', hangingPiece: 'Hanging piece',
};

type EffortRow = {
  key: string;
  name: string;
  logo: string | null;
  best: number;
  scores: Partial<Record<EffortKey, number>>;
};

function ReasoningScalingCard({ models }: { models: ModelView[] }) {
  const rows = useMemo(() => {
    const families = new Map<string, EffortRow>();
    for (const model of models) {
      const { key, name, effort } = parseModelFamily(model);
      const row: EffortRow = families.get(key) ?? {
        key, name, logo: getModelLogoPath(model.id), best: model.score, scores: {},
      };
      const level = effort?.toLowerCase();
      if (level === 'low' || level === 'medium' || level === 'high') {
        row.scores[level] = model.score;
      }
      row.best = Math.max(row.best, model.score);
      families.set(key, row);
    }
    return [...families.values()].sort((a, b) => b.best - a.best);
  }, [models]);

  return (
    <section className="chart-card">
      <h2>Reasoning effort</h2>
      <p>Accuracy by effort level. Gain compares the lowest and highest available levels.</p>
      {!rows.length ? (
        <p>No models match the current filter.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="effort-table w-full text-center text-sm tabular-nums">
            <thead>
              <tr>
                <th scope="col" className="text-left">Model</th>
                <th scope="col">Low</th>
                <th scope="col">Medium</th>
                <th scope="col">High</th>
                <th scope="col" className="text-right">Gain (pp)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, name, logo, scores, best }) => {
                const values = EFFORT_ORDER.map(level => scores[level]).filter(v => v !== undefined);
                const gain = values.length > 1 ? values[values.length - 1] - values[0] : null;
                return (
                  <tr key={key}>
                    <th scope="row" className="text-left">
                      <span className="flex items-center gap-2">
                        {logo && <Image src={logo} alt="" width={16} height={16} unoptimized className={`size-[16px] ${getModelLogoClass(logo)}`} />}
                        {name}
                      </span>
                    </th>
                    {values.length === 0 ? (
                      <td colSpan={3} className="text-[var(--text-secondary)]">Unspecified · {best.toFixed(1)}%</td>
                    ) : EFFORT_ORDER.map(level => {
                      const score = scores[level];
                      return (
                        <td key={level}>
                          {score === undefined ? '—' : (
                            <span className="block rounded-md px-2 py-1.5" style={{
                              background: `color-mix(in srgb, var(--success) ${4 + 32 * (score / 100) ** 4}%, transparent)`,
                            }}>
                              {score.toFixed(1)}%
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="text-right" style={{
                      color: !gain ? 'var(--text-secondary)' : gain > 0 ? 'var(--success)' : 'var(--danger)',
                    }}>
                      {gain === null ? '—' : `${gain > 0 ? '+' : ''}${gain.toFixed(1)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function TacticBreakdownCard({ models, puzzles }: {
  models: ModelView[];
  puzzles: ExplorerResults['puzzles'];
}) {
  const rows = useMemo(() => {
    const ids = new Set(puzzles.map(puzzle => puzzle.level));
    return [...ids].flatMap(id => {
      const entries = models.flatMap(model => {
        const score = model.breakdown?.[id];
        return typeof score === 'number' ? [{ name: model.name, score }] : [];
      }).sort((a, b) => b.score - a.score);
      if (!entries.length) return [];
      return [{
        id,
        label: tacticNames[id] ?? id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' '),
        avg: entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length,
        min: entries[entries.length - 1].score,
        max: entries[0].score,
        top: entries[0].name,
      }];
    }).sort((a, b) => a.avg - b.avg);
  }, [models, puzzles]);

  return (
    <section className="chart-card">
      <h2>Tactic accuracy</h2>
      <p>Average accuracy, hardest first. Markers show the lowest and highest scores.</p>
      {!rows.length ? (
        <p>No tactic scores for this selection.</p>
      ) : (
        <div className="mt-6 flex flex-1 flex-col justify-between gap-6">
          {rows.map(row => (
            <div key={row.id} tabIndex={0} className="group relative rounded text-sm font-medium tabular-nums">
              <div className="flex items-baseline justify-between gap-3">
                <span>{row.label}</span>
                <span>{row.avg.toFixed(1)}%</span>
              </div>
              <div className="relative mt-2.5 h-2.5 rounded-full bg-[var(--border)]" aria-hidden="true">
                <div className="absolute inset-y-0 rounded-full bg-[var(--accent-border)]"
                  style={{ left: `${row.min}%`, width: `${row.max - row.min}%` }} />
                <div className="absolute inset-y-0 rounded-full bg-[var(--accent)]" style={{ width: `${row.avg}%` }} />
                {[...new Set([row.min, row.max])].map(value => (
                  <span key={value} className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-[var(--text-primary)] ring-1 ring-[var(--surface)]"
                    style={{ left: `${value}%` }} />
                ))}
              </div>
              <div className="value-tooltip pointer-events-none absolute right-0 bottom-full z-10 mb-2 rounded-lg px-3 py-2 text-[13px] opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
                <div className="text-[var(--text-secondary)]">Range: {row.min.toFixed(1)}–{row.max.toFixed(1)}%</div>
                Best: {row.top} · {row.max.toFixed(1)}%
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function ChartsTab({ results }: { results: ExplorerResults }) {
  const [selectedModels, setSelectedModels] = useState<Set<string>>(() =>
    defaultValueSelection(results.models)
  );
  const [searchQuery, setSearchQuery] = useState('');

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const modelFilterOptions = useMemo(() => {
    return [...results.models]
      .sort((a, b) => b.score - a.score)
      .filter((m) =>
        normalizedQuery.length === 0
          ? true
          : m.name.toLowerCase().includes(normalizedQuery) ||
            m.id.toLowerCase().includes(normalizedQuery)
      )
      .map((m) => ({ id: m.id, label: m.name }));
  }, [results.models, normalizedQuery]);

  const filteredModels = useMemo(() => {
    return results.models
      .filter((m) => selectedModels.has(m.id))
      .filter((m) =>
        normalizedQuery.length === 0
          ? true
          : m.name.toLowerCase().includes(normalizedQuery) ||
            m.id.toLowerCase().includes(normalizedQuery)
      )
      .sort((a, b) => b.score - a.score);
  }, [results.models, selectedModels, normalizedQuery]);

  const costInputs = useMemo(
    () =>
      filteredModels.map((m) => ({
        id: m.id,
        name: m.name,
        score: m.score,
        totalCost: m.summary.totalCost,
        avgLatencyMs: m.summary.avgLatencyMs,
        avgCompletionTokens: m.summary.avgCompletionTokens,
      })),
    [filteredModels]
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Primary Hero Chart: Efficiency Frontier */}
      <section
        id="charts"
        className="chart-card scroll-mt-8"
      >
        <div className="mb-5 flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2>Efficiency frontier</h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Higher and further left is better. Each solid line connects runs of the same model.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[160px] sm:flex-none sm:min-w-[210px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-secondary)' }}
              />
              <input
                type="text"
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
              totalCount={results.models.length}
              label="Filter models"
            />
          </div>
        </div>

        <CostChart
          models={costInputs}
          onReset={() => {
            setSearchQuery('');
            setSelectedModels(defaultValueSelection(results.models));
          }}
        />
      </section>

      {/* Secondary Analytics Grid: Effort Scaling + Tactic Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[11fr_9fr] items-stretch">
        <ReasoningScalingCard models={filteredModels} />
        <TacticBreakdownCard models={filteredModels} puzzles={results.puzzles} />
      </div>
    </div>
  );
}
