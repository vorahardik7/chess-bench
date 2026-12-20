import type { Metadata } from 'next';
import BenchmarksTab from '../../components/BenchmarksTab';
import StructuredData from '../../components/StructuredData';
import { getLatestResults } from '../../lib/results';
import { getModelFamilies, withoutAttempts } from '../../lib/families';
import { breadcrumbList, pageMetadata } from '../../lib/seo';
import { toAbsoluteUrl } from '../../lib/site';

export async function generateMetadata(): Promise<Metadata> {
  const results = await getLatestResults();
  const top = getModelFamilies(results)
    .slice(0, 3)
    .map((family) => `${family.name} ${family.best.model.score.toFixed(1)}%`);

  return pageMetadata({
    title: 'LLM Chess Leaderboard',
    path: '/leaderboard',
    description: `Language models ranked by accuracy on ${results.puzzles.length} Lichess chess puzzles${
      top.length ? `: ${top.join(', ')}` : ''
    }. Accuracy by tactic, cost and tokens for every run.`,
  });
}

export default async function LeaderboardPage() {
  const results = await getLatestResults();
  const families = getModelFamilies(results);

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'ChessBench LLM chess leaderboard',
      numberOfItems: families.length,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      itemListElement: families.map((family, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: family.name,
        url: toAbsoluteUrl(`/models/${family.slug}`),
      })),
    },
    breadcrumbList([{ name: 'Leaderboard', path: '/leaderboard' }]),
  ];

  return (
    <>
      <StructuredData data={structuredData} />
      <BenchmarksTab results={withoutAttempts(results)} />
    </>
  );
}
