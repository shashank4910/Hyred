import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://www.hyred.in';
  return [
    { url: base + '/', changeFrequency: 'weekly', priority: 1 },
    { url: base + '/free-tools/ats-score-checker', changeFrequency: 'monthly', priority: 0.9 },
    { url: base + '/resume-job-description-match', changeFrequency: 'monthly', priority: 0.9 },
    { url: base + '/login', priority: 0.3 },
    { url: base + '/privacy', priority: 0.2 },
    { url: base + '/terms', priority: 0.2 },
    { url: base + '/contact', priority: 0.4 },
  ];
}
