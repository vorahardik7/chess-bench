import type { Metadata } from 'next';
import PuzzlesTab from '../../components/PuzzlesTab';
import StructuredData from '../../components/StructuredData';
import { getLatestResults } from '../../lib/results';
import { withAttemptsFor } from '../../lib/families';
import { breadcrumbList, pageMetadata } from '../../lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  const results = await getLatestResults();

  return pageMetadata({
    title: 'Chess Puzzle Browser',
    path: '/puzzles',
    description: `Browse all ${results.puzzles.length} ChessBench positions (mates in one and two, forks, pins and hanging pieces) and read every language model's answer, move by move.`,
  });
}

export default async function PuzzlesPage() {
  const results = await getLatestResults();

  return (
    <>
      <StructuredData data={breadcrumbList([{ name: 'Puzzle Browser', path: '/puzzles' }])} />
      <div className="flex flex-col xl:h-[calc(100dvh-14rem)] xl:min-h-[640px]">
        <PuzzlesTab results={withAttemptsFor(results, undefined)} />
      </div>
    </>
  );
}
