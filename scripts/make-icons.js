// Generates public/icons/icon-192.png and icon-512.png (a target/bullseye)
// with no dependencies. Run: node scripts/make-icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BG = [0x3b, 0x5b, 0xdb], WHITE = [255, 255, 255], RED = [0xe0, 0x31, 0x31];
// Rings from outside in, radius as a fraction of icon size (kept inside the
// maskable "safe zone" of 40% radius so Android can crop to any shape).
const RINGS = [[0.34, WHITE], [0.26, BG], [0.18, WHITE], [0.10, RED]];

function colorAt(x, y, size) {
  const r = Math.hypot(x - size / 2, y - size / 2) / size;
  let c = BG;
  for (const [radius, color] of RINGS) if (r <= radius) c = color;
  return c;
}

function png(size) {
  const SS = 4; // supersampling for smooth edges
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = colorAt(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS, size);
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      const i = row + 1 + x * 4;
      raw[i] = Math.round(acc[0] / SS / SS);
      raw[i + 1] = Math.round(acc[1] / SS / SS);
      raw[i + 2] = Math.round(acc[2] / SS / SS);
      raw[i + 3] = 255;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png(size));
  console.log(`wrote icon-${size}.png`);
}
