import type { Metadata } from 'next';
import ChartsTab from '../components/ChartsTab';
import StructuredData from '../components/StructuredData';
import { getLatestResults } from '../lib/results';
import { getModelFamilies, withoutAttempts } from '../lib/families';
import { pageMetadata } from '../lib/seo';
import { SITE_DESCRIPTION, SITE_NAME, toAbsoluteUrl } from '../lib/site';

export async function generateMetadata(): Promise<Metadata> {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const leader = families[0];

  return pageMetadata({
    title: `${SITE_NAME}: Chess Puzzle Benchmark for Language Models`,
    absoluteTitle: true,
    path: '/',
    description: `How well can AI play chess? ChessBench tests ${families.length} language models on ${results.puzzles.length} Lichess puzzles with strict move checking${
      leader ? `. ${leader.name} leads at ${leader.best.model.score.toFixed(1)}%` : ''
    }. Compare accuracy, cost and reasoning effort.`,
  });
}

export default async function Home() {
  const results = await getLatestResults();
  const families = getModelFamilies(results);

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      alternateName: ['Chess Bench', 'chess-bench.com'],
      url: toAbsoluteUrl('/'),
      description: SITE_DESCRIPTION,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'ChessBench model leaderboard',
      itemListElement: families.slice(0, 10).map((family, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: family.name,
        url: toAbsoluteUrl(`/models/${family.slug}`),
      })),
    },
  ];

  return (
    <>
      <StructuredData data={structuredData} />
      <ChartsTab results={withoutAttempts(results)} />
    </>
  );
}
