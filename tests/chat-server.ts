// Arranca el build de producción en local (workerd) con la API de Claude simulada: nada sale de la máquina.
import { createTestHarness, type TestHarness } from 'wrangler';

export interface ApiCall {
  model: string;
  max_tokens: number;
  output_config?: { effort?: string };
}

/** Lo que contesta el modelo simulado: trozos de texto y motivo de fin. */
export interface Reply {
  text: string[];
  stop: string;
}

const ORIGIN = 'http://klykov.test';
const OK: Reply = { text: ['Hola, ', 'soy una IA.'], stop: 'end_turn' };

export async function startChat(configPath = 'dist/server/wrangler.json') {
  const calls: ApiCall[] = [];
  const state = { reply: OK };
  const realFetch = globalThis.fetch;
  // El arnés de Wrangler pasa por aquí todas las peticiones salientes del Worker.
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return realFetch(input, init);
    if (url.href !== 'https://api.anthropic.com/v1/messages') throw new Error(`Petición no simulada: ${url.href}`);
    calls.push((await new Request(input, init).json()) as ApiCall);
    return new Response(stream(state.reply), { headers: { 'content-type': 'text/event-stream' } });
  };

  const server: TestHarness = createTestHarness({
    workers: [{ configPath, secrets: { ANTHROPIC_API_KEY: 'clave-de-prueba' } }],
  });
  await server.listen();

  return {
    server,
    calls,
    state,
    async ask(ip: string) {
      const response = await server.fetch(`${ORIGIN}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, 'cf-connecting-ip': ip },
        body: JSON.stringify({ messages: [{ role: 'user', content: '¿Cómo empezaste?' }], lang: 'es' }),
      });
      // Si el servidor cierra la conexión con error, el cuerpo llega vacío o falla al leerlo.
      const body = await response.text().catch(() => null);
      return { status: response.status, body, code: response.ok || !body ? undefined : (JSON.parse(body).code as string) };
    },
    /** Resultados del log del Worker (una línea JSON por petición). */
    outcomes: () => server.getLogs().flatMap(({ message }) => /"chat":"(\w+)"/.exec(message)?.[1] ?? []),
    async close() {
      await server.close();
      globalThis.fetch = realFetch;
    },
  };
}

/** Respuesta en streaming con el formato de la API de Claude. Empieza con un bloque de razonamiento vacío. */
function stream({ text, stop }: Reply): string {
  const events = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: {} } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'x' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...text.map((part) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: part } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}
