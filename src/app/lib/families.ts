import 'server-only';

import { familySlug, parseModelFamily } from './models';
import { getModelLogoPath, getProviderLabel } from '../components/utils';
import type { ExplorerResults, ModelView } from './results.types';

const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export type ModelRun = {
  model: ModelView;
  /** Reasoning effort from the bracketed suffix, e.g. "high"; null when the run has none. */
  effort: string | null;
};

/** One base model with all of its reasoning-effort runs. */
export type ModelFamily = {
  slug: string;
  name: string;
  providerLabel: string;
  logo: string | null;
  /** Rank by best run among all base models; ties share a rank. */
  rank: number;
  best: ModelRun;
  /** Runs ordered from least to most reasoning. */
  runs: ModelRun[];
  updatedAt: string | null;
};

function effortRank(effort: string | null): number {
  if (!effort) return -1;
  const index = EFFORT_ORDER.indexOf(effort.toLowerCase());
  return index === -1 ? EFFORT_ORDER.length : index;
}

/** Groups runs into base models, best first. Ties on accuracy break on the cheaper best run. */
export function getModelFamilies(results: ExplorerResults): ModelFamily[] {
  const groups = new Map<string, { name: string; runs: ModelRun[] }>();
  for (const model of results.models) {
    const { key, name, effort } = parseModelFamily(model);
    const group = groups.get(key) ?? { name, runs: [] };
    group.runs.push({ model, effort });
    groups.set(key, group);
  }

  const families = [...groups.values()].map(({ name, runs }) => {
    runs.sort((a, b) => effortRank(a.effort) - effortRank(b.effort));
    const best = runs.reduce((top, run) =>
      run.model.score > top.model.score ||
      (run.model.score === top.model.score && run.model.summary.totalCost < top.model.summary.totalCost)
        ? run
        : top
    );
    const updatedAt =
      runs
        .map((run) => run.model.updatedAt)
        .filter((value): value is string => Boolean(value))
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
    return {
      slug: familySlug(name),
      name,
      providerLabel: getProviderLabel(best.model.id),
      logo: getModelLogoPath(best.model.id),
      rank: 0,
      best,
      runs,
      updatedAt,
    } satisfies ModelFamily;
  });

  families.sort(
    (a, b) =>
      b.best.model.score - a.best.model.score ||
      a.best.model.summary.totalCost - b.best.model.summary.totalCost ||
      a.name.localeCompare(b.name)
  );
  families.forEach((family, index) => {
    const prev = families[index - 1];
    family.rank = prev && prev.best.model.score === family.best.model.score ? prev.rank : index + 1;
  });
  return families;
}

/** Results without per-puzzle attempts, for pages that only show summaries. */
export function withoutAttempts(results: ExplorerResults): ExplorerResults {
  return {
    ...results,
    models: results.models.map((model) => ({ ...model, attemptsByPuzzleId: {} })),
  };
}

/** Results with full attempts for one model only; the puzzle browser fetches the rest on demand. */
export function withAttemptsFor(results: ExplorerResults, modelId: string | undefined): ExplorerResults {
  const keepId = modelId ?? results.models[0]?.id;
  return {
    ...results,
    models: results.models.map((model) => (model.id === keepId ? model : { ...model, attemptsByPuzzleId: {} })),
  };
}

export function latestUpdate(results: ExplorerResults): string | null {
  return (
    results.models
      .map((model) => model.updatedAt)
      .filter((value): value is string => Boolean(value))
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ??
    results.generatedAt ??
    null
  );
}
