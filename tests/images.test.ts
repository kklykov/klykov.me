// Cada imagen generada debe tener el formato de su extensión, contra el build de producción: `npm run build` antes.
// Si el servicio de imágenes falla, Astro copia el original con otro nombre y el build no avisa.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const DIR = 'dist/client/_astro/';

/** Formato real según los primeros bytes del archivo. */
function realFormat(data: Buffer): string {
  if (data.toString('latin1', 4, 12) === 'ftypavif') return 'avif';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (data.toString('hex', 0, 3) === 'ffd8ff') return 'jpg';
  if (data.toString('hex', 0, 4) === '89504e47') return 'png';
  return 'desconocido';
}

test('las imágenes generadas tienen el formato de su extensión', async () => {
  const images = (await readdir(DIR)).filter((file) => /\.(avif|webp|jpe?g|png)$/.test(file));
  assert.ok(images.some((file) => file.endsWith('.avif')), 'el build no ha generado ninguna imagen AVIF');

  const wrong: string[] = [];
  for (const file of images) {
    const extension = file.split('.').pop()!.replace('jpeg', 'jpg');
    const format = realFormat(await readFile(DIR + file));
    if (format !== extension) wrong.push(`${file} es ${format}`);
  }
  assert.deepEqual(wrong, []);
});
