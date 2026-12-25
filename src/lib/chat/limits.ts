// Límites del chat (docs/chat-ia.md → "Límites"). Solo contadores anónimos; nunca la IP en claro.
import { DurableObject, exports } from 'cloudflare:workers';

export const USER_DAILY = 20;
export const GLOBAL_DAILY = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

export type LimitResult = 'ok' | 'limit_user' | 'limit_global';

/** Comprueba y cuenta un mensaje. Si no se puede contar, lanza: el endpoint no llama a la API. */
export const consume = (ip: string): Promise<LimitResult> => exports.ChatLimits.getByName('global').consume(ip);

/**
 * Los contadores del día. Hay un solo objeto para toda la web y atiende los mensajes de uno en uno,
 * así que una ráfaga no puede pasarse del límite. Lo exporta src/worker.ts.
 */
export class ChatLimits extends DurableObject {
  #sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.#sql.exec('CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)');
    this.#sql.exec('CREATE TABLE IF NOT EXISTS counts (day TEXT, who TEXT, n INTEGER NOT NULL, PRIMARY KEY (day, who))');
  }

  async consume(ip: string): Promise<LimitResult> {
    const day = today();
    const user = await sha256(visitor(ip) + (await this.#salt(day)));
    // Desde aquí no hay ningún await: nadie más puede leer ni sumar entre la comprobación y la cuenta.
    if (this.#count(day, 'global') >= GLOBAL_DAILY) return 'limit_global';
    if (this.#count(day, user) >= USER_DAILY) return 'limit_user';
    this.#add(day, 'global');
    this.#add(day, user);
    return 'ok';
  }

  /** Al acabar el día, borra sus contadores y su sal aunque no llegue ningún mensaje más. */
  alarm() {
    this.#forgetBefore(today());
  }

  /** Sal aleatoria del día: sin ella no se puede rehacer el hash de una IP. */
  async #salt(day: string): Promise<string> {
    const [row] = this.#sql.exec<{ salt: string }>('SELECT salt FROM salts WHERE day = ?', day).toArray();
    if (row) return row.salt;
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.#forgetBefore(day);
    this.#sql.exec('INSERT INTO salts VALUES (?, ?)', day, salt);
    await this.ctx.storage.setAlarm(Date.parse(day) + DAY_MS);
    return salt;
  }

  #count(day: string, who: string): number {
    const [row] = this.#sql.exec<{ n: number }>('SELECT n FROM counts WHERE day = ? AND who = ?', day, who).toArray();
    return row?.n ?? 0;
  }

  #add(day: string, who: string) {
    this.#sql.exec('INSERT INTO counts VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', day, who);
  }

  #forgetBefore(day: string) {
    this.#sql.exec('DELETE FROM salts WHERE day < ?', day);
    this.#sql.exec('DELETE FROM counts WHERE day < ?', day);
  }
}

const today = () => new Date().toISOString().slice(0, 10);

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

const sha256 = async (text: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

/** Una conexión IPv6 dispone de un bloque /64 entero (los 4 primeros grupos): cuenta como un visitante. */
function visitor(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [left = '', right] = ip.split('::');
  const groups = left ? left.split(':') : [];
  if (right !== undefined) {
    const tail = right ? right.split(':') : [];
    groups.push(...Array<string>(Math.max(0, 8 - groups.length - tail.length)).fill('0'), ...tail);
  }
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
