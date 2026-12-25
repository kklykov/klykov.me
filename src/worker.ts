// Entrada del Worker (wrangler.jsonc → "main"): la de Astro más la clase que cuenta los mensajes del chat.
import astro from '@astrojs/cloudflare/entrypoints/server';

export { ChatLimits } from './lib/chat/limits';
export default astro;
