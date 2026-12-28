import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  env: { HYRED_CF_BUILD: process.env.HYRED_CF_BUILD === '1' ? '1' : '0' },
  webpack(config) {
    // Local builds stub the Cloudflare module. Keep those chunks out of Worker bundles.
    if (config.cache && typeof config.cache === 'object' && config.cache.type === 'filesystem') {
      config.cache.version = (config.cache.version || '') + (process.env.HYRED_CF_BUILD === '1' ? ':worker' : ':node');
    }
    if (process.env.HYRED_CF_BUILD !== '1') {
      config.resolve.alias['@opennextjs/cloudflare'] = false;
    }
    return config;
  },
  // Keep Node-only resume parsers out of the webpack graph (API routes only).
  serverExternalPackages: ['word-extractor', 'mammoth', 'pdf-parse-fork', 'unpdf'],
  experimental: {
    ...(process.env.HYRED_BUILD_THREADS === '1'
      ? { webpackBuildWorker: false, workerThreads: true, cpus: 1 }
      : { webpackBuildWorker: true }),
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
};

export default nextConfig;
