// 生成应用图标：build/icon.png（512）、build/icon.ico（多尺寸）与 build/icon-256.png
// 运行：npm run icon
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd596"/>
      <stop offset="0.48" stop-color="#f5aa4d"/>
      <stop offset="1" stop-color="#d8732b"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.28" cy="0.18" r="0.65">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="glyph" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a1f04"/>
      <stop offset="1" stop-color="#1d0f01"/>
    </linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>
  <rect x="20" y="20" width="472" height="472" rx="116" fill="url(#bg)"/>
  <rect x="20" y="20" width="472" height="472" rx="116" fill="url(#glow)"/>
  <rect x="24" y="24" width="464" height="464" rx="112" fill="none" stroke="#7a3c10" stroke-opacity="0.38" stroke-width="6"/>
  <!-- 书页 / 译文底纹 -->
  <g opacity="0.2" fill="#ffffff">
    <rect x="86" y="120" width="150" height="18" rx="9"/>
    <rect x="86" y="160" width="108" height="18" rx="9"/>
    <rect x="86" y="392" width="132" height="18" rx="9"/>
  </g>
  <text x="256" y="356" text-anchor="middle"
        font-family="'Microsoft YaHei','SimHei','KaiTi','STKaiti',sans-serif"
        font-size="286" font-weight="800" fill="#1a0d01" opacity="0.28" transform="translate(6,8)" filter="url(#soft)">译</text>
  <text x="256" y="352" text-anchor="middle"
        font-family="'Microsoft YaHei','SimHei','KaiTi','STKaiti',sans-serif"
        font-size="286" font-weight="800" fill="url(#glyph)">译</text>
  <!-- 青绿火花 -->
  <circle cx="400" cy="116" r="46" fill="#0c1118"/>
  <circle cx="400" cy="116" r="32" fill="#8ff2e1"/>
  <circle cx="389" cy="105" r="10" fill="#ffffff" opacity="0.85"/>
</svg>`;

async function main() {
  await fs.mkdir(buildDir, { recursive: true });
  const base = Buffer.from(svg, 'utf8');
  const png512 = await sharp(base).png().toBuffer();
  await fs.writeFile(path.join(buildDir, 'icon.png'), png512);

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const buffers = [];
  for (const size of sizes) {
    const buf = await sharp(base).resize(size, size).png().toBuffer();
    buffers.push(buf);
    if (size === 256) await fs.writeFile(path.join(buildDir, 'icon-256.png'), buf);
  }
  const ico = await pngToIco(buffers);
  await fs.writeFile(path.join(buildDir, 'icon.ico'), ico);
  console.log(`图标已生成：build/icon.png（512）、build/icon-256.png、build/icon.ico（${sizes.join('/')}）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
