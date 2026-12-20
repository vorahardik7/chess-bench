import 'server-only';

import type { Metadata } from 'next';
import { SITE_NAME, toAbsoluteUrl } from './site';

/** The root `opengraph-image.png`. Pages that set `openGraph` drop the file-based image, so it's named here too. */
const SHARE_IMAGE = {
  url: '/opengraph-image.png',
  width: 1280,
  height: 720,
  alt: 'ChessBench knight and rising bars logo',
};

/**
 * Title, description, canonical URL and share tags for one page.
 * Next replaces nested objects like `openGraph` per segment instead of merging them,
 * so every page sets the full set here rather than inheriting the home page's.
 */
export function pageMetadata({
  title,
  description,
  path,
  absoluteTitle = false,
}: {
  title: string;
  description: string;
  path: string;
  /** Use the title as-is instead of appending " | ChessBench". */
  absoluteTitle?: boolean;
}): Metadata {
  const fullTitle = absoluteTitle ? title : `${title} | ${SITE_NAME}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_US',
      url: path,
      title: fullTitle,
      description,
      images: [SHARE_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description,
      images: [SHARE_IMAGE],
    },
  };
}

/** schema.org BreadcrumbList from the home page down to the current page. */
export function breadcrumbList(trail: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [{ name: 'Home', path: '/' }, ...trail].map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: toAbsoluteUrl(crumb.path),
    })),
  };
}
