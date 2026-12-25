// Sin contador no hay gasto (docs/chat-ia.md → "Límites"), contra el build de producción: `npm run build` antes.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { it } from 'node:test';
import { startChat } from './chat-server.ts';

it('si no se puede contar el mensaje, no llama a la API', async () => {
  // Mismo Worker sin la clase del contador: cualquier fallo al contar acaba igual.
  const config = JSON.parse(await readFile('dist/server/wrangler.json', 'utf8'));
  const path = 'dist/server/wrangler.sin-contador.json';
  await writeFile(path, JSON.stringify({ ...config, migrations: [] }));
  const chat = await startChat(path);
  try {
    const result = await chat.ask('192.0.2.1');
    assert.equal(result.status, 502);
    assert.equal(result.code, 'upstream');
    assert.equal(chat.calls.length, 0);
    assert.deepEqual(chat.outcomes(), ['limit_error']);
  } finally {
    await chat.close();
    await rm(path);
  }
});
