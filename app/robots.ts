import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/free-tools/ats-score-checker', '/resume-job-description-match'],
      disallow: [
        '/api/', '/auth/', '/admin', '/stats', '/import', '/onboarding',
        '/apply-profile', '/ats-checker', '/settings', '/jobs/', '/debug', '/explore',
      ],
    },
    sitemap: 'https://www.hyred.in/sitemap.xml',
  };
}
