// Qué se pide al modelo y qué se hace con su respuesta, contra el build de producción: `npm run build` antes.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { startChat } from './chat-server.ts';

describe('modelo del chat', () => {
  let chat: Awaited<ReturnType<typeof startChat>>;
  before(async () => {
    chat = await startChat();
  });
  beforeEach(() => {
    chat.server.clearLogs();
    chat.calls.length = 0;
  });
  after(() => chat.close());

  it('usa Haiku 5.5 con poco razonamiento y sitio para él en max_tokens', async () => {
    chat.state.reply = { text: ['Hola, ', 'soy una IA.'], stop: 'end_turn' };
    const { status, body } = await chat.ask('192.0.2.1');
    assert.equal(status, 200);
    assert.equal(body, 'Hola, soy una IA.');
    const [call] = chat.calls;
    assert.equal(call?.model, 'claude-haiku-5-5');
    assert.equal(call.output_config?.effort, 'low');
    assert.ok(call.max_tokens >= 1024, `max_tokens: ${call.max_tokens}`);
    assert.deepEqual(chat.outcomes(), ['ok']);
  });

  it('si el modelo se niega a contestar, lo que haya escrito no llega como respuesta y consta en el log', async () => {
    chat.state.reply = { text: ['Empiezo y '], stop: 'refusal' };
    assert.ok(!(await chat.ask('192.0.2.1')).body); // sin texto, el cliente muestra su mensaje de error
    assert.deepEqual(chat.outcomes(), ['refusal']);
  });
});
