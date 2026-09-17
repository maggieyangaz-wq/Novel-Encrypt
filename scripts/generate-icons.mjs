import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

await mkdir('public/icons', { recursive: true });
const source = 'design/app-icon.webp';
for (const [name, size] of [
  ['icon-192.png', 192], ['icon-512.png', 512], ['maskable-512.png', 512],
  ['apple-touch-icon.png', 180], ['favicon-32.png', 32],
]) {
  await sharp(source).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${name}`);
}
console.log('Generated five app icons.');
