// Límites del chat (docs/chat-ia.md → "Límites") contra el build de producción: `npm run build` antes.
import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { startChat } from './chat-server.ts';

const USER_DAILY = 20;
const GLOBAL_DAILY = 300;

describe('límites del chat', () => {
  let chat: Awaited<ReturnType<typeof startChat>>;
  before(async () => {
    chat = await startChat();
  });
  afterEach(async () => {
    await chat.server.reset(); // contadores a cero
    chat.calls.length = 0;
  });
  after(() => chat.close());

  const burst = (ips: string[]) => Promise.all(ips.map((ip) => chat.ask(ip)));
  const count = (results: { code?: string }[], code: string) => results.filter((r) => r.code === code).length;

  it('corta al visitante que llega a su límite, de uno en uno', async () => {
    const results = [];
    for (let i = 0; i < USER_DAILY + 5; i++) results.push(await chat.ask('192.0.2.1'));
    assert.equal(chat.calls.length, USER_DAILY);
    assert.equal(count(results, 'limit_user'), 5);
  });

  it('corta al visitante que manda una ráfaga', async () => {
    const results = await burst(Array(60).fill('192.0.2.1'));
    assert.equal(chat.calls.length, USER_DAILY);
    assert.equal(count(results, 'limit_user'), 60 - USER_DAILY);
  });

  it('cuenta como un solo visitante todas las IPv6 del mismo /64', async () => {
    const results = await burst([...Array(40).keys()].map((i) => `2001:db8:1:2::${(i + 1).toString(16)}`));
    assert.equal(chat.calls.length, USER_DAILY);
    assert.equal(count(results, 'limit_user'), 40 - USER_DAILY);
    // La misma red, escrita sin abreviar, sigue cortada; la de al lado, no.
    assert.equal((await chat.ask('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd')).code, 'limit_user');
    assert.equal((await chat.ask('2001:db8:1:3::1')).status, 200);
  });

  it('no pasa del límite global con ráfagas de visitantes distintos', async () => {
    const results = [];
    for (let i = 0; i < 6; i++) results.push(...(await burst([...Array(60).keys()].map((j) => `198.51.${i}.${j}`))));
    assert.equal(chat.calls.length, GLOBAL_DAILY);
    assert.equal(count(results, 'limit_global'), 360 - GLOBAL_DAILY);
  });

  it('no guarda la IP y borra los contadores de días anteriores', async () => {
    const storage = await chat.server.getWorker().getDurableObjectStorage('ChatLimits', { name: 'global' });
    await chat.ask('192.0.2.1'); // crea las tablas
    await storage.exec('DELETE FROM salts');
    await storage.exec("INSERT INTO salts VALUES ('2020-01-01', 'x')");
    await storage.exec("INSERT INTO counts VALUES ('2020-01-01', 'x', 5)");
    await chat.ask('192.0.2.1');
    const rows = [...(await storage.exec('SELECT * FROM counts')), ...(await storage.exec('SELECT * FROM salts'))];
    assert.ok(rows.length > 0);
    assert.doesNotMatch(JSON.stringify(rows), /2020-01-01|192\.0\.2\.1/);
  });
});
