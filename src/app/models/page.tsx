import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import PageHero from '../components/PageHero';
import StructuredData from '../components/StructuredData';
import { getModelLogoClass } from '../components/utils';
import { getLatestResults } from '../lib/results';
import { getModelFamilies, type ModelFamily } from '../lib/families';
import { breadcrumbList, pageMetadata } from '../lib/seo';
import { formatCurrency, formatEffort, formatInteger, toAbsoluteUrl } from '../lib/site';

const RANK_COLORS = ['var(--accent)', 'var(--rank-2)', 'var(--rank-3)'];

export async function generateMetadata(): Promise<Metadata> {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const labs = new Set(families.map((family) => family.providerLabel));

  return pageMetadata({
    title: 'Language Models Tested at Chess',
    path: '/models',
    description: `Chess results for ${families.length} language models from ${labs.size} labs, including ${families
      .slice(0, 3)
      .map((family) => family.name)
      .join(', ')}. Accuracy at each reasoning level, cost and per-tactic scores.`,
  });
}

function ModelCard({ family }: { family: ModelFamily }) {
  const { best } = family;
  const medal = family.rank <= 3;

  return (
    <Link
      href={`/models/${family.slug}`}
      className="group flex h-full flex-col rounded-xl border border-[var(--border)] bg-[#1e1d1a] p-5 transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[var(--accent-border)] hover:bg-[#211f1b]"
    >
      <div className="flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)]">
        <span
          className="grid h-6 min-w-6 place-items-center rounded-md px-1 font-mono text-[12px] font-semibold tabular-nums"
          style={
            medal
              ? { color: RANK_COLORS[family.rank - 1], background: `color-mix(in srgb, ${RANK_COLORS[family.rank - 1]} 13%, transparent)` }
              : { background: 'var(--surface-raised)' }
          }
        >
          {family.rank}
        </span>
        {family.logo && (
          <Image src={family.logo} alt="" width={16} height={16} unoptimized className={`size-4 ${getModelLogoClass(family.logo)}`} />
        )}
        <span>{family.providerLabel}</span>
        <ArrowUpRight className="ml-auto size-4 text-[var(--text-tertiary)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </div>

      <h2 className="mt-3 text-[18px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">{family.name}</h2>

      <p className="mt-1 flex items-baseline gap-2">
        <span className="text-[34px] font-semibold leading-none tracking-[-0.05em] tabular-nums text-[var(--accent-strong)]">
          {best.model.score.toFixed(1)}%
        </span>
        <span className="text-[13px] text-[var(--text-secondary)]">
          best{best.effort ? `, ${best.effort} effort` : ''}
        </span>
      </p>

      <ul className="mt-5 space-y-2" aria-label="Accuracy by reasoning effort">
        {family.runs.map((run) => {
          const isBest = run === best;
          return (
            <li key={run.model.id} className="grid grid-cols-[58px_1fr_44px] items-center gap-3 text-[12.5px] tabular-nums">
              <span className="text-[var(--text-secondary)]">{formatEffort(run.effort)}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden="true">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${run.model.score}%`,
                    background: isBest ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 42%, var(--border))',
                  }}
                />
              </span>
              <span className={`text-right ${isBest ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
                {run.model.score.toFixed(1)}
              </span>
            </li>
          );
        })}
      </ul>

      <span className="min-h-5 flex-1" aria-hidden="true" />
      <p className="flex justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5 text-[12.5px] text-[var(--text-secondary)]">
        <span>
          {formatInteger(best.model.summary.correct)} of {formatInteger(best.model.summary.total)} solved
        </span>
        <span className="tabular-nums">{formatCurrency(best.model.summary.totalCost)} per run</span>
      </p>
    </Link>
  );
}

export default async function ModelsPage() {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const labs = new Set(families.map((family) => family.providerLabel));
  const runCount = families.reduce((sum, family) => sum + family.runs.length, 0);

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Models tested on ChessBench',
      url: toAbsoluteUrl('/models'),
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: families.length,
        itemListElement: families.map((family, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: family.name,
          url: toAbsoluteUrl(`/models/${family.slug}`),
        })),
      },
    },
    breadcrumbList([{ name: 'Models', path: '/models' }]),
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1180px] pb-12">
      <StructuredData data={structuredData} />
      <PageHero eyebrow="Models" title="Every model we've put through the puzzles">
        <p>
          <strong>{families.length} models</strong> from {labs.size} labs, {runCount} runs in all. Each one gets the same{' '}
          {formatInteger(results.puzzles.length)} Lichess puzzles at every reasoning level it offers. Open a model to see which
          tactics it finds and which it misses.
        </p>
      </PageHero>

      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {families.map((family) => (
          <li key={family.slug}>
            <ModelCard family={family} />
          </li>
        ))}
      </ol>
    </div>
  );
}
