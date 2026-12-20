import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ChevronRight } from 'lucide-react';
import PageHero from '../../components/PageHero';
import StructuredData from '../../components/StructuredData';
import { getModelLogoClass } from '../../components/utils';
import { getLatestResults } from '../../lib/results';
import { getModelFamilies, type ModelFamily } from '../../lib/families';
import { breadcrumbList, pageMetadata } from '../../lib/seo';
import {
  formatCurrency,
  formatDay,
  formatDuration,
  formatEffort,
  formatInteger,
  formatTrackLabel,
  getTrackDescription,
  toAbsoluteUrl,
} from '../../lib/site';
import type { ExplorerResults } from '../../lib/results.types';
import styles from './ModelPage.module.css';

export const dynamicParams = false;

const TRACK_ORDER = ['mateIn1', 'mateIn2', 'fork', 'pin', 'hangingPiece'];
const RANK_COLORS = ['var(--accent)', 'var(--rank-2)', 'var(--rank-3)'];

export async function generateStaticParams() {
  const results = await getLatestResults();
  return getModelFamilies(results).map((family) => ({ slug: family.slug }));
}

async function loadFamily(slug: string) {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const family = families.find((entry) => entry.slug === slug);
  return family ? { results, families, family } : null;
}

type TacticRow = {
  track: string;
  label: string;
  score: number;
  solved: number;
  total: number;
  fieldAverage: number | null;
  cells: { puzzleId: string; index: number; rating: number | null; mark: string }[];
};

/** Per-tactic results for one run, with every puzzle's mark and the field's average for comparison. */
function tacticRows(results: ExplorerResults, families: ModelFamily[], family: ModelFamily): TacticRow[] {
  const { model } = family.best;
  const tracks = [...new Set(results.puzzles.map((puzzle) => puzzle.level))].sort(
    (a, b) => (TRACK_ORDER.indexOf(a) + 1 || 99) - (TRACK_ORDER.indexOf(b) + 1 || 99)
  );
  return tracks.map((track) => {
    const cells = results.puzzles.flatMap((puzzle, index) =>
      puzzle.level === track ? [{ puzzleId: puzzle.id, index, rating: puzzle.rating, mark: model.marks[index] ?? '.' }] : []
    );
    const solved = cells.filter((cell) => cell.mark === '1').length;
    const peers = families
      .map((entry) => entry.best.model.breakdown[track])
      .filter((value): value is number => typeof value === 'number');
    return {
      track,
      label: formatTrackLabel(track),
      score: model.breakdown[track] ?? (cells.length ? (solved / cells.length) * 100 : 0),
      solved,
      total: cells.length,
      fieldAverage: peers.length ? peers.reduce((sum, value) => sum + value, 0) / peers.length : null,
      cells,
    };
  });
}

function summarySentence(family: ModelFamily, total: number, tactics: TacticRow[]): string {
  const { model, effort } = family.best;
  const ranked = [...tactics].sort((a, b) => b.score - a.score);
  const strongest = ranked[0];
  const weakest = ranked[ranked.length - 1];
  const standing = family.rank === 1 ? 'the top score on ChessBench' : `#${family.rank} of ${total} models on ChessBench`;
  let text = `${family.name} solved ${model.summary.correct} of ${model.summary.total} Lichess chess puzzles (${model.score.toFixed(1)}%)${
    effort ? ` at ${effort} reasoning effort` : ''
  }, ${standing}.`;
  if (strongest && weakest && strongest !== weakest) {
    text += ` It is strongest at ${strongest.label.toLowerCase()} (${strongest.score.toFixed(0)}%) and weakest at ${weakest.label.toLowerCase()} (${weakest.score.toFixed(0)}%).`;
  }
  return text;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadFamily(slug);
  if (!loaded) return {};
  const { results, families, family } = loaded;
  const tactics = tacticRows(results, families, family);

  return pageMetadata({
    title: `${family.name} Chess Benchmark Results`,
    path: `/models/${family.slug}`,
    description: `${summarySentence(family, families.length, tactics)} Accuracy by reasoning effort, cost and every answer.`,
  });
}

function ScoreRing({ value }: { value: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="relative size-[148px] shrink-0">
      <svg viewBox="0 0 128 128" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="var(--border)" strokeWidth="9" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${(circumference * value) / 100} ${circumference}`}
          className={styles.ring}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="text-[30px] font-semibold leading-none tracking-[-0.05em] tabular-nums">{value.toFixed(1)}%</span>
        <span className="mt-1.5 text-[12px] text-[var(--text-secondary)]">accuracy</span>
      </div>
    </div>
  );
}

function Section({ id, title, lede, aside, children }: { id: string; title: string; lede?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="border-t border-[var(--border)] py-10 lg:py-12">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id={`${id}-title`} className="text-[22px] font-semibold tracking-[-0.035em] sm:text-[26px]">
            {title}
          </h2>
          {lede && <p className="mt-1.5 max-w-2xl text-[14.5px] leading-6 text-[var(--text-secondary)]">{lede}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

function answersHref(modelId: string, puzzleId?: string) {
  const params = new URLSearchParams({ model: modelId });
  if (puzzleId) params.set('puzzle', puzzleId);
  return `/puzzles?${params.toString()}`;
}

export default async function ModelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const loaded = await loadFamily(slug);
  if (!loaded) notFound();
  const { results, families, family } = loaded;
  const { model: best, effort: bestEffort } = family.best;
  const tactics = tacticRows(results, families, family);
  const position = families.indexOf(family);
  const neighbors = families.slice(Math.max(0, position - 2), Math.max(0, position - 2) + 5);
  const fieldTop = families[0]?.best.model.score ?? 100;

  const facts = [
    { label: 'Solved', value: `${formatInteger(best.summary.correct)} / ${formatInteger(best.summary.total)}` },
    { label: 'Cost per run', value: formatCurrency(best.summary.totalCost) },
    { label: 'Time per puzzle', value: formatDuration(best.summary.avgLatencyMs) },
    { label: 'Output tokens per puzzle', value: formatInteger(Math.round(best.summary.avgCompletionTokens)) },
  ];

  const structuredData = [
    breadcrumbList([
      { name: 'Models', path: '/models' },
      { name: family.name, path: `/models/${family.slug}` },
    ]),
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: `${family.name} chess benchmark results`,
      url: toAbsoluteUrl(`/models/${family.slug}`),
      dateModified: family.updatedAt ?? undefined,
      about: {
        '@type': 'SoftwareApplication',
        name: family.name,
        applicationCategory: 'Large language model',
        author: { '@type': 'Organization', name: family.providerLabel },
      },
    },
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1180px] pb-12">
      <StructuredData data={structuredData} />

      <nav aria-label="Breadcrumb" className="mt-1 text-[13px] text-[var(--text-secondary)]">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/models" className="hover:text-[var(--text-primary)]">
              Models
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="size-3.5 text-[var(--text-tertiary)]" />
          </li>
          <li aria-current="page" className="text-[var(--text-primary)]">
            {family.name}
          </li>
        </ol>
      </nav>

      <PageHero
        eyebrow={
          <span className="flex items-center gap-2">
            {family.logo && (
              <Image src={family.logo} alt="" width={14} height={14} unoptimized className={`size-3.5 ${getModelLogoClass(family.logo)}`} />
            )}
            {family.providerLabel}
          </span>
        }
        title={family.name}
        actions={
          <>
            <Link
              href={answersHref(best.id)}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-strong)] px-4 py-2.5 text-[var(--on-accent)] hover:bg-[var(--accent)]"
            >
              Read its answers
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/leaderboard" className="hover:text-[var(--accent-strong)]">
              Full leaderboard →
            </Link>
          </>
        }
        aside={
          <div className="flex items-center gap-6 rounded-2xl border border-[var(--border)] bg-[#1e1d1a] p-5 pr-7">
            <ScoreRing value={best.score} />
            <dl className="space-y-4">
              <div>
                <dt className="text-[12px] text-[var(--text-secondary)]">Rank</dt>
                <dd
                  className="text-[28px] font-semibold leading-tight tracking-[-0.04em] tabular-nums"
                  style={{ color: RANK_COLORS[family.rank - 1] ?? 'var(--text-primary)' }}
                >
                  #{family.rank}
                  <span className="ml-1.5 text-[13px] font-normal tracking-normal text-[var(--text-secondary)]">
                    of {families.length}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--text-secondary)]">Best run</dt>
                <dd className="text-[15px] font-medium">{formatEffort(bestEffort)} effort</dd>
              </div>
            </dl>
          </div>
        }
      >
        <p>{summarySentence(family, families.length, tactics)}</p>
        <p className="mt-2 text-[13px] text-[var(--text-tertiary)]">Last run {formatDay(family.updatedAt)}</p>
      </PageHero>

      <dl className={styles.facts}>
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>

      <Section
        id="effort"
        title="Reasoning effort"
        lede={
          family.runs.length > 1
            ? `The same puzzles at ${family.runs.length} reasoning levels. More thinking usually buys accuracy, at a price.`
            : 'This model was run at one setting.'
        }
      >
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Effort</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Solved</th>
                <th scope="col">Cost</th>
                <th scope="col">Time / puzzle</th>
                <th scope="col">Tokens / puzzle</th>
                <th scope="col">
                  <span className="sr-only">Answers</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {family.runs.map((run) => {
                const { summary } = run.model;
                const isBest = run === family.best;
                return (
                  <tr key={run.model.id} data-best={isBest || undefined}>
                    <th scope="row">
                      {formatEffort(run.effort)}
                      {isBest && <span className={styles.badge}>Best</span>}
                    </th>
                    <td>
                      <span className={styles.bar}>
                        <span className={styles.barTrack} aria-hidden="true">
                          <span style={{ width: `${run.model.score}%` }} />
                        </span>
                        <span className="w-12 text-right font-semibold text-[var(--text-primary)]">{run.model.score.toFixed(1)}%</span>
                      </span>
                    </td>
                    <td>
                      {summary.correct} / {summary.total}
                    </td>
                    <td>{formatCurrency(summary.totalCost)}</td>
                    <td>{formatDuration(summary.avgLatencyMs)}</td>
                    <td>{formatInteger(Math.round(summary.avgCompletionTokens))}</td>
                    <td>
                      <Link href={answersHref(run.model.id)} className={styles.rowLink}>
                        Answers
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        id="tactics"
        title="Puzzle by puzzle"
        lede={`Every puzzle from the ${formatEffort(bestEffort).toLowerCase()}-effort run, grouped by tactic and ordered by rating. Click a square to open that position and read the answer.`}
        aside={
          <ul className="flex items-center gap-4 text-[12.5px] text-[var(--text-secondary)]">
            <li className="flex items-center gap-1.5">
              <span className={styles.cell} data-mark="1" aria-hidden="true" /> Solved
            </li>
            <li className="flex items-center gap-1.5">
              <span className={styles.cell} data-mark="0" aria-hidden="true" /> Missed
            </li>
            <li className="flex items-center gap-1.5">
              <span className={styles.fieldSwatch} aria-hidden="true" /> Field average
            </li>
          </ul>
        }
      >
        <div className={styles.tactics}>
          {tactics.map((row) => {
            const delta = row.fieldAverage === null ? null : row.score - row.fieldAverage;
            const cells = [...row.cells].sort((a, b) => (a.rating ?? 0) - (b.rating ?? 0));
            return (
              <div key={row.track} className={styles.tactic}>
                <div>
                  <h3 className="font-semibold">{row.label}</h3>
                  <p className="mt-0.5 text-[13px] leading-5 text-[var(--text-secondary)]">{getTrackDescription(row.track)}</p>
                </div>
                <ol className={styles.cells} aria-label={`${row.label}: ${row.solved} of ${row.total} solved`}>
                  {cells.map((cell) => (
                    <li key={cell.puzzleId}>
                      <Link
                        href={answersHref(best.id, cell.puzzleId)}
                        rel="nofollow"
                        prefetch={false}
                        className={styles.cell}
                        data-mark={cell.mark}
                        title={`Puzzle ${cell.index + 1}${cell.rating ? `, rated ${cell.rating}` : ''}: ${
                          cell.mark === '1' ? 'solved' : cell.mark === '0' ? 'missed' : 'no result'
                        }`}
                      >
                        <span className="sr-only">
                          Puzzle {cell.index + 1}, {cell.mark === '1' ? 'solved' : cell.mark === '0' ? 'missed' : 'no result'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
                <div className={styles.tacticScore}>
                  <p className="text-[22px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{row.score.toFixed(1)}%</p>
                  <div className={styles.miniBar} aria-hidden="true">
                    <span style={{ width: `${row.score}%` }} />
                    {row.fieldAverage !== null && <i style={{ left: `${row.fieldAverage}%` }} />}
                  </div>
                  {delta !== null && (
                    <p
                      className="text-[12.5px] tabular-nums"
                      style={{ color: Math.abs(delta) < 0.05 ? 'var(--text-secondary)' : delta > 0 ? 'var(--success)' : 'var(--danger)' }}
                    >
                      {delta > 0 ? '+' : ''}
                      {delta.toFixed(1)} vs field
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        id="neighbors"
        title="On the leaderboard"
        lede="Models just above and below, by their best run."
        aside={
          <Link href="/models" className="text-sm font-medium hover:text-[var(--accent-strong)]">
            All models →
          </Link>
        }
      >
        <ol className="overflow-hidden rounded-xl border border-[var(--border)] bg-[#1e1d1a]">
          {neighbors.map((entry) => {
            const current = entry === family;
            const row = (
              <>
                <span
                  className="w-7 text-center font-mono text-[13px] font-semibold tabular-nums"
                  style={{ color: RANK_COLORS[entry.rank - 1] ?? 'var(--text-secondary)' }}
                >
                  {entry.rank}
                </span>
                <span className="flex min-w-0 items-center gap-2.5">
                  {entry.logo && (
                    <Image src={entry.logo} alt="" width={18} height={18} unoptimized className={`size-[18px] ${getModelLogoClass(entry.logo)}`} />
                  )}
                  <span className="truncate font-medium">{entry.name}</span>
                  {current && <span className={styles.badge}>This model</span>}
                </span>
                <span className="hidden h-1.5 overflow-hidden rounded-full bg-[var(--border)] sm:block" aria-hidden="true">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${(entry.best.model.score / fieldTop) * 100}%`,
                      background: current ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 45%, var(--border))',
                    }}
                  />
                </span>
                <span className="text-right font-semibold tabular-nums">{entry.best.model.score.toFixed(1)}%</span>
                <span className="hidden text-right text-[13px] tabular-nums text-[var(--text-secondary)] md:block">
                  {formatCurrency(entry.best.model.summary.totalCost)}
                </span>
              </>
            );
            return (
              <li key={entry.slug} className="border-b border-[var(--border-subtle)] last:border-b-0">
                {current ? (
                  <div className={`${styles.neighbor} bg-[var(--accent-light)]`} aria-current="true">
                    {row}
                  </div>
                ) : (
                  <Link href={`/models/${entry.slug}`} className={`${styles.neighbor} hover:bg-[var(--surface-raised)]`}>
                    {row}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </Section>
    </div>
  );
}
