// Fixed destinations keep imported credentials away from arbitrary URLs in a file.
export const poolProviders = {
  openrouter: {url:'https://openrouter.ai/api/v1/chat/completions', model:'openrouter/free'},
  groq: {url:'https://api.groq.com/openai/v1/chat/completions', model:'openai/gpt-oss-120b'},
  google: {url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model:'gemini-3.1-flash-lite'},
  cloudflare: {url:'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions', model:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'},
  cohere: {url:'https://api.cohere.ai/compatibility/v1/chat/completions', model:'command-a-03-2025'},
  nara: {url:'https://router.bynara.id/v1/chat/completions', model:'glm-5.3-flash-free'},
  blockrun: {url:'https://api.blockrun.ai/v1/chat/completions', model:'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'},
  bazaarlink: {url:'https://bazaarlink.ai/api/v1/chat/completions', model:'qwen/qwen3.7-flash:free'},
  routeway: {url:'https://api.routeway.ai/v1/chat/completions', model:'gemma-4-26b-a4b-it-chimerax:free'},
  sealion: {url:'https://api.sea-lion.ai/v1/chat/completions', model:'aisingapore/Qwen-SEA-LION-v4.5-27B-IT'},
  septor: {url:'https://api.septorlabs.com/v1/chat/completions', model:'hermes-3-llama-3.1-405b-free'},
  xkiro: {url:'https://api.xkiro.com/v1/chat/completions', model:'sensenova/sensenova-6.8-flash-lite'},
  agnes: {url:'https://apihub.agnes-ai.com/v1/chat/completions', model:'agnes-2.5-flash'},
  gizmo: {url:'https://api.gizmoplatforms.com/api/v1/chat/completions', model:'nvidia/nemotron-3.5-lightning:free'},
  unorouter: {url:'https://api.unorouter.com/v1/chat/completions', model:'glm-5.3-flash:free'},
  tokenreply: {url:'https://api.tokenreply.com/v1/chat/completions', model:'nemotron-3.5-super-vl-free'},
  typhoon: {url:'https://api.opentyphoon.ai/v1/chat/completions', model:'typhoon-v2.5-30b-a3b-instruct'},
  plugsky: {url:'https://plugsky.com/v1/chat/completions', model:'plugsky-micro'},
  zro: {url:'https://zro.moonmath.ai/v1/chat/completions', model:'deepseek-v4.1-flash'},
  freemodel: {url:'https://freemodel.in/v1/chat/completions', model:'glm-5.3-flash'},
  powertokens: {url:'https://api.powertokens.ai/v1/chat/completions', model:'glm-4.7-flash'},
  llmtr: {url:'https://llmtr.com/v1/chat/completions', model:'nvidia/nemotron-3-ultra-550b-a55b'},
  nvidia: {url:'https://integrate.api.nvidia.com/v1/chat/completions', model:'nvidia/nemotron-3-ultra-550b-a55b'},
  requesty: {url:'https://router.requesty.ai/v1/chat/completions', model:'nvidia/nemotron-3-ultra-550b-a55b'},
  dreamprompting: {url:'https://dreamprompting.com/api/v1/chat/completions', model:'auto'},
  novai: {url:'https://aiapi-pro.com/v1/chat/completions', model:'glm-4.6v-flash'},
  llmkiwi: {url:'https://api.llm.kiwi/v1/chat/completions', model:'auto'},
  openai: {url:'https://api.openai.com/v1/chat/completions', model:'gpt-4o-mini'},
} as const;

export type PoolProvider = keyof typeof poolProviders;
export const freePoolProviders: PoolProvider[] = [
  'openrouter', 'groq', 'google', 'cloudflare', 'bazaarlink', 'routeway', 'sealion', 'septor', 'xkiro',
  'agnes', 'gizmo', 'unorouter', 'tokenreply', 'typhoon', 'plugsky', 'zro', 'freemodel', 'powertokens', 'llmtr',
  'nvidia', 'requesty', 'dreamprompting', 'novai', 'llmkiwi',
];
export function isPoolProvider(value: unknown): value is PoolProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(poolProviders, value);
}
export function canRouteImportedKey(provider: string, key: string): provider is PoolProvider {
  return isPoolProvider(provider) && provider !== 'openai' &&
    (provider !== 'cloudflare' || /^[a-f0-9]{32}:[^\s:]+$/i.test(key));
}
export function providerRequest(provider: PoolProvider, key: string) {
  if (provider !== 'cloudflare') return {url:poolProviders[provider].url, token:key};
  const match = /^([a-f0-9]{32}):([^\s:]+)$/i.exec(key);
  if (!match) throw new Error('Cloudflare keys require an account ID and token.');
  return {url:poolProviders.cloudflare.url.replace('{account}', match[1]), token:match[2]};
}
