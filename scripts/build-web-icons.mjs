/**
 * Rasterise the PWA icons from the sound-wave mark (dependency-free).
 *
 * ⚠️ RENOMEADO de `build-icons.mjs` em 2026-08-31. Este script SÓ escreve em
 * `public-web/` — nunca gerou os ícones Android, que tinham sido feitos à mão
 * e por isso ficaram idênticos aos do TV. `build-icons.mjs` agora é o pipeline
 * completo (Android + PWA + loja), igual ao do TV e do Karaokê.
 *
 * Draws directly rather than rasterising public-web/icon.svg because the mark
 * is pure geometry (rounded bars on a rounded-rect field), so there is no
 * fidelity to gain from an SVG renderer — and this keeps the icon pipeline
 * dependency-free rather than adding sharp/resvg just for five files.
 *
 * The SVG remains the source of truth for the shape; keep BARS in sync with it.
 *
 * Usage: node scripts/build-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public-web');

// Geometry in the SVG's 512-unit viewBox: [x, y, width, height].
const BARS = [
  [128, 216, 34, 80],
  [188, 164, 34, 184],
  [248, 120, 34, 272],
  [308, 176, 34, 160],
  [368, 228, 34, 56],
];
const FIELD_RADIUS = 112;
const BG = [9, 9, 11];
const GRAD_FROM = [0x63, 0x66, 0xf1];
const GRAD_TO = [0xa8, 0x55, 0xf7];

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function insideRoundedRect(x, y, w, h, r) {
  if (x < r && y < r) return (x - r) ** 2 + (y - r) ** 2 <= r * r;
  if (x > w - r && y < r) return (x - (w - r)) ** 2 + (y - r) ** 2 <= r * r;
  if (x < r && y > h - r) return (x - r) ** 2 + (y - (h - r)) ** 2 <= r * r;
  if (x > w - r && y > h - r) return (x - (w - r)) ** 2 + (y - (h - r)) ** 2 <= r * r;
  return true;
}

/** @param {number} size @param {boolean} maskable */
function render(size, maskable) {
  const s = size / 512;
  // A maskable icon is cropped to a safe zone by the launcher, so the field
  // must bleed to the edges and the mark must shrink into the middle 80%.
  const scale = maskable ? 0.8 : 1;
  const offset = ((1 - scale) * 512) / 2;
  const radius = maskable ? 0 : FIELD_RADIUS * s;

  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(size * 3);
    for (let x = 0; x < size; x++) {
      let rgb = BG;
      if (!insideRoundedRect(x, y, size, size, radius)) {
        // Outside the rounded field: transparent is unavailable in RGB, and a
        // launcher composites over its own background, so black reads best.
        rgb = [0, 0, 0];
      } else {
        const ux = x / s;
        const uy = y / s;
        for (const [bx, by, bw, bh] of BARS) {
          const sx = offset + bx * scale;
          const sy = offset + by * scale;
          const sw = bw * scale;
          const sh = bh * scale;
          const r = sw / 2;
          if (ux >= sx && ux <= sx + sw && uy >= sy && uy <= sy + sh) {
            // Round the bar caps.
            const capTop = uy < sy + r;
            const capBottom = uy > sy + sh - r;
            const cx = sx + r;
            if (capTop && (ux - cx) ** 2 + (uy - (sy + r)) ** 2 > r * r) continue;
            if (capBottom && (ux - cx) ** 2 + (uy - (sy + sh - r)) ** 2 > r * r) continue;
            // 135° linear gradient across the field.
            const t = Math.min(1, Math.max(0, (ux + uy) / 1024));
            rgb = [
              lerp(GRAD_FROM[0], GRAD_TO[0], t),
              lerp(GRAD_FROM[1], GRAD_TO[1], t),
              lerp(GRAD_FROM[2], GRAD_TO[2], t),
            ];
            break;
          }
        }
      }
      row[x * 3] = rgb[0];
      row[x * 3 + 1] = rgb[1];
      row[x * 3 + 2] = rgb[2];
    }
    // PNG scanline filter byte (0 = none).
    rows.push(Buffer.concat([Buffer.from([0]), row]));
  }
  return Buffer.concat(rows);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let c = -1;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

function writePng(path, size, maskable) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(render(size, maskable), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(path, png);
  console.log(`[build-icons] ${path.split('/').pop()} (${size}px${maskable ? ', maskable' : ''})`);
}

writePng(join(outDir, 'icon-192.png'), 192, false);
writePng(join(outDir, 'icon-512.png'), 512, false);
writePng(join(outDir, 'icon-maskable-512.png'), 512, true);
