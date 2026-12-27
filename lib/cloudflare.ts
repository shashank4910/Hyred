import 'server-only';

export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface ResumeDatabase {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown[]>;
}
interface Bindings {
  DB: ResumeDatabase;
  RESUMES?: {
    put(key: string, bytes: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream } | null>;
  };
}

export function cloudStorage(): Bindings | null {
  if (process.env.HYRED_CF_BUILD !== '1') return null;
  const { getCloudflareContext } = require('@opennextjs/cloudflare');
  const env = getCloudflareContext().env as Bindings;
  if (!env.DB) throw new Error('Missing Hyred D1 binding');
  return env;
}
