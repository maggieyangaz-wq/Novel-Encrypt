import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const source = 'design/app-icon.webp';

// 网页版 / PWA 图标
await mkdir('public/icons', { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192], ['icon-512.png', 512], ['maskable-512.png', 512],
  ['apple-touch-icon.png', 180], ['favicon-32.png', 32],
]) {
  await sharp(source).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${name}`);
}

// 安卓图标（android/app/src/main/res/mipmap-*）
//   ic_launcher_background  自适应图标的整层（108dp）：原图缩到 64dp 放在中间，四周按原图边缘镜像补齐，
//                           这样桌面裁成圆形（直径 72dp）或方形时，书本四角不会被切掉、四周没有接缝
//   ic_launcher_full        安卓 11 启动画面中间的图标（120dp）
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [density, scale] of Object.entries(densities)) {
  const dir = `android/app/src/main/res/mipmap-${density}`;
  await mkdir(dir, { recursive: true });
  const layer = Math.round(108 * scale);
  const inner = Math.round(64 * scale);
  const before = Math.floor((layer - inner) / 2);
  const after = layer - inner - before;
  await sharp(await sharp(source).resize(inner, inner).png().toBuffer())
    .extend({ top: before, bottom: after, left: before, right: after, extendWith: 'mirror' })
    .png({ compressionLevel: 9 })
    .toFile(`${dir}/ic_launcher_background.png`);
  await sharp(source).resize(Math.round(120 * scale), Math.round(120 * scale)).png({ compressionLevel: 9 })
    .toFile(`${dir}/ic_launcher_full.png`);
}
console.log('Generated web and Android app icons.');
