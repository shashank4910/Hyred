import type { PoolProvider } from './llm-provider-registry';

// Resume data can contain personal information. Unpaid Gemini is excluded.
// Each stage is tried in order, with rotation inside the stage.
export function taskRoutes(operation: string): PoolProvider[][] {
  if (/semantic_review|score|match|requirements|analy/i.test(operation)) {
    return [['groq', 'routeway'], ['cloudflare', 'cohere'], ['freemodel', 'bazaarlink', 'nara']];
  }
  if (/fix|upgrade|resume|cover|rewrite|outreach/i.test(operation)) {
    return [['groq', 'routeway'], ['cloudflare', 'cohere'], ['openrouter', 'freemodel', 'bazaarlink', 'nara']];
  }
  return [['groq', 'routeway', 'cloudflare'], ['cohere', 'freemodel', 'bazaarlink', 'nara']];
}

export const paidOpenRouterModel = 'openai/gpt-4o-mini';
