import type { ReactNode } from 'react';
import ExplorerHeader, { type ExplorerIntro } from '../components/ExplorerHeader';
import { getLatestResults } from '../lib/results';
import { getModelFamilies } from '../lib/families';
import { formatInteger } from '../lib/site';

export default async function ExplorerLayout({ children }: { children: ReactNode }) {
  const results = await getLatestResults();
  const families = getModelFamilies(results);
  const leader = families[0];
  const puzzleCount = formatInteger(results.puzzles.length);

  const intros: Record<string, ExplorerIntro> = {
    '/': {
      title: 'How well do language models play chess?',
      description: `${families.length} models solve the same ${puzzleCount} Lichess puzzles, one move at a time.${
        leader ? ` ${leader.name} leads with ${leader.best.model.score.toFixed(1)}%.` : ''
      }`,
    },
    '/leaderboard': {
      title: 'LLM chess leaderboard',
      description: `Every run ranked by the share of ${puzzleCount} puzzles it solved, with accuracy by tactic, cost and tokens.`,
    },
    '/puzzles': {
      title: 'Puzzle browser',
      description: `Step through all ${puzzleCount} positions and read what each model answered, move by move.`,
    },
  };

  return (
    <div className="mt-3 flex flex-1 flex-col gap-5">
      <ExplorerHeader intros={intros} />
      {children}
    </div>
  );
}
