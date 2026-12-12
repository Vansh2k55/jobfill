// Builds the unpacked extension into dist/.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'icons'), { recursive: true });

await build({
  entryPoints: {
    content: join(root, 'src/content/index.ts'),
    popup: join(root, 'src/popup/popup.ts'),
    options: join(root, 'src/options/options.ts'),
  },
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'chrome110',
  sourcemap: false,
  logLevel: 'info',
});

cpSync(join(root, 'static'), out, { recursive: true });

// Simple generated icons (blue rounded square with a white check), no binary assets in the repo.
function png(size) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const rows = [];
  const r = size * 0.2;
  const onCheck = (x, y) => {
    const u = x / size, v = y / size, t = 0.07;
    const d1 = Math.abs((v - 0.52) - (u - 0.28)) / Math.SQRT2; // down-right stroke
    const d2 = Math.abs((v - 0.70) + (u - 0.44)) / Math.SQRT2; // up-right stroke
    return (u >= 0.26 && u <= 0.46 && d1 < t) || (u >= 0.42 && u <= 0.76 && d2 < t);
  };
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const cx = Math.min(Math.max(x, r), size - 1 - r), cy = Math.min(Math.max(y, r), size - 1 - r);
      const inside = Math.hypot(x - cx, y - cy) <= r;
      if (!inside) row.push(0, 0, 0, 0);
      else if (onCheck(x, y)) row.push(255, 255, 255, 255);
      else row.push(37, 99, 235, 255);
    }
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
for (const s of [16, 48, 128]) writeFileSync(join(out, 'icons', `icon${s}.png`), png(s));
console.log('Extension built in dist/ — load this folder with "Load unpacked".');
