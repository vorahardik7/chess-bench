import type { MetadataRoute } from 'next';
import { getLatestResults } from './lib/results';
import { getModelFamilies, latestUpdate } from './lib/families';
import { getSiteUrl } from './lib/site';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const results = await getLatestResults();
  const updated = latestUpdate(results) ?? new Date().toISOString();

  const pages: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: updated, changeFrequency: 'daily', priority: 1 },
    { url: `${siteUrl}/leaderboard`, lastModified: updated, changeFrequency: 'daily', priority: 0.9 },
    { url: `${siteUrl}/models`, lastModified: updated, changeFrequency: 'daily', priority: 0.8 },
    { url: `${siteUrl}/puzzles`, lastModified: updated, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${siteUrl}/methodology`, lastModified: results.generatedAt ?? updated, changeFrequency: 'monthly', priority: 0.6 },
  ];

  const modelPages: MetadataRoute.Sitemap = getModelFamilies(results).map((family) => ({
    url: `${siteUrl}/models/${family.slug}`,
    lastModified: family.updatedAt ?? updated,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  return [...pages, ...modelPages];
}
