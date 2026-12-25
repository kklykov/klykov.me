// Tipos mínimos del Worker para /api/chat (sin el runtime completo de Workers, que choca con el DOM).
// Si cambian los bindings o las clases de wrangler.jsonc, actualiza también esto.

declare namespace Cloudflare {
  interface Env {
    /** Secreto de Cloudflare. En local, en .dev.vars. */
    ANTHROPIC_API_KEY?: string;
    /** Archivos estáticos del build (lo añade el adaptador). */
    ASSETS: { fetch(request: Request): Promise<Response> };
  }
}

interface DurableObjectState {
  storage: {
    sql: { exec<Row = unknown>(query: string, ...values: (string | number)[]): { toArray(): Row[] } };
    setAlarm(time: number): Promise<void>;
  };
}

declare module 'cloudflare:workers' {
  export const env: Cloudflare.Env;
  /** Las clases que exporta src/worker.ts. */
  export const exports: {
    ChatLimits: { getByName(name: string): Pick<import('./lib/chat/limits').ChatLimits, 'consume'> };
  };
  export class DurableObject {
    constructor(ctx: DurableObjectState, env: Cloudflare.Env);
    protected ctx: DurableObjectState;
  }
}
