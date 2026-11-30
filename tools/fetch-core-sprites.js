#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');

const SPACE_DATA_BASE = 'https://huggingface.co/spaces/cfahlgren1/pixel-search/resolve/main/static/data';
const CACHE_DIR = path.join(__dirname, '.pixel-cache');
const PAGE_SPRITES = 256;
const CATALOG_SPRITES = 1409404;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, rowOff + 1);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function curlBuffer(url) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-fsSL', '--retry', '2', '--retry-delay', '1', '--max-time', '20', url],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => err ? reject(err) : resolve(stdout));
  });
}

async function fetchDataFile(relPath) {
  const cachePath = path.join(CACHE_DIR, relPath);
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  let raw;
  if (fs.existsSync(cachePath)) raw = fs.readFileSync(cachePath);
  else {
    raw = await curlBuffer(`${SPACE_DATA_BASE}/${relPath}`);
    fs.writeFileSync(cachePath, raw);
  }
  return (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) ? zlib.gunzipSync(raw) : raw;
}

function decodeSpriteFromPage(pageBytes, pageIndex, spriteId, palette) {
  const first = pageIndex * PAGE_SPRITES;
  const count = Math.min(PAGE_SPRITES, CATALOG_SPRITES - first);
  const offset = spriteId - first;
  let colorStart = count;
  for (let s = 0; s < offset; s++) colorStart += pageBytes[s] * 2;
  let totalColors = colorStart;
  for (let s = offset; s < count; s++) totalColors += pageBytes[s] * 2;
  const indicesStart = totalColors + offset * 256;

  const out = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const localIndex = pageBytes[indicesStart + y * 16 + x];
      const token = pageBytes[colorStart + localIndex * 2] | (pageBytes[colorStart + localIndex * 2 + 1] << 8);
      if (token === 0) continue;
      const dst = (y * 16 + x) * 4;
      out[dst] = palette[token * 3];
      out[dst + 1] = palette[token * 3 + 1];
      out[dst + 2] = palette[token * 3 + 2];
      out[dst + 3] = 255;
    }
  }
  return out;
}

function brightnessScore(rgba) {
  let filled = 0, lumSum = 0, satSum = 0, dark = 0;
  for (let i = 0; i < 256; i++) {
    const off = i * 4;
    if (rgba[off + 3] < 100) continue;
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
    filled++; lumSum += lum; satSum += maxC > 0 ? (maxC - minC) / maxC : 0;
    if (lum < 50) dark++;
  }
  const cov = filled / 256;
  if (cov < 0.22 || cov > 0.86) return -999;
  return (lumSum / filled) * 0.35 + (satSum / filled) * 40 - (dark / filled) * 50 + cov * 10;
}

async function pickBrightSprite(subjects, subjectStarts, palette, subjectName) {
  const sIdx = subjects.findIndex((s) => s.toLowerCase() === subjectName.toLowerCase());
  if (sIdx === -1) throw new Error(`Subject not found: ${subjectName}`);
  const start = subjectStarts[sIdx];
  const end = subjectStarts[sIdx + 1];
  const firstPage = Math.floor(start / PAGE_SPRITES);
  const pageEnd = Math.min(end, (firstPage + 1) * PAGE_SPRITES);
  const span = pageEnd - start;
  const pageBytes = await fetchDataFile(`pages/${firstPage}.bin.z`);
  let best = null;
  const count = Math.min(16, span);
  for (let k = 0; k < count; k++) {
    const spriteId = start + Math.floor((k * span) / count);
    const rgba = decodeSpriteFromPage(pageBytes, firstPage, spriteId, palette);
    const sc = brightnessScore(rgba);
    if (!best || sc > best.score) best = { rgba, score: sc, spriteId };
  }
  return best;
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

// Convert the picked 16x16 chibi archer into a compact recolorable template:
// Finds the dominant saturated clothing hue (e.g. green cloak/hat) and tags those pixels
// as '$L' (light), '$M' (main), '$D' (dark) so every archer wears their exact target block color!
function buildArcherTemplateModule(rgba, spriteId) {
  const hueBuckets = new Array(12).fill(0);
  for (let i = 0; i < 256; i++) {
    const off = i * 4;
    if (rgba[off + 3] < 100) continue;
    const [h, s, l] = rgbToHsl(rgba[off], rgba[off + 1], rgba[off + 2]);
    // Exclude skin tones (orange/peach high lightness) and near-gray/black
    if (s > 0.24 && l > 0.16 && l < 0.82 && !(h >= 12 && h <= 42 && l > 0.55)) {
      hueBuckets[Math.floor(h / 30) % 12]++;
    }
  }
  let domBucket = 0;
  for (let b = 1; b < 12; b++) if (hueBuckets[b] > hueBuckets[domBucket]) domBucket = b;
  const domHue = domBucket * 30 + 15;

  const pixels = [];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const off = (y * 16 + x) * 4;
      if (rgba[off + 3] < 100) continue;
      const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
      const [h, s, l] = rgbToHsl(r, g, b);
      const hueDiff = Math.min(Math.abs(h - domHue), 360 - Math.abs(h - domHue));
      let token = rgbToHex(r, g, b);
      if (s > 0.20 && l > 0.14 && l < 0.85 && hueDiff <= 42) {
        token = l >= 0.58 ? '$L' : (l >= 0.34 ? '$M' : '$D');
      }
      pixels.push([x, y, token]);
    }
  }

  return `'use strict';
// Auto-extracted 16x16 chibi archer sprite from cfahlgren1/pixel-search (spriteId=${spriteId})
// Tokens '$L', '$M', '$D' dynamically recolor the archer's tunic & hat to match their target color!
module.exports = ${JSON.stringify(pixels)};
`;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const [subjectsBuf, subjectStartsBuf, paletteBuf] = await Promise.all([
    fetchDataFile('subjects.txt.z'),
    fetchDataFile('catalog-subjects.bin.z'),
    fetchDataFile('palette.bin.z')
  ]);
  const subjects = subjectsBuf.toString('utf8').split('\n');
  const subjectStarts = new Uint32Array(subjectStartsBuf.buffer, subjectStartsBuf.byteOffset, subjectStartsBuf.byteLength / 4);
  const palette = new Uint8Array(paletteBuf.buffer, paletteBuf.byteOffset, paletteBuf.byteLength);

  // 1. Chibi Archer sprite
  const archer = await pickBrightSprite(subjects, subjectStarts, palette, 'chibi archer');
  fs.mkdirSync(path.join(root, 'assets/archer'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets/archer/archer.png'), encodePNG(16, 16, archer.rgba));
  fs.writeFileSync(path.join(root, 'js/archer-sprite.js'), buildArcherTemplateModule(archer.rgba, archer.spriteId), 'utf8');
  console.log(`Saved chibi archer (id=${archer.spriteId}, score=${archer.score.toFixed(1)})`);

  // 2. Prologue board: archery target
  const target = await pickBrightSprite(subjects, subjectStarts, palette, 'archery target');
  fs.mkdirSync(path.join(root, 'assets_src/ch00/boards'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets_src/ch00/boards/000.png'), encodePNG(16, 16, target.rgba));
  console.log(`Saved prologue archery target (id=${target.spriteId}, score=${target.score.toFixed(1)})`);

  // 3. Prologue guard: honey slime
  const slime = await pickBrightSprite(subjects, subjectStarts, palette, 'honey slime');
  fs.mkdirSync(path.join(root, 'assets/monsters/ch00'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets/monsters/ch00/000.png'), encodePNG(16, 16, slime.rgba));
  console.log(`Saved prologue honey slime (id=${slime.spriteId}, score=${slime.score.toFixed(1)})`);
}

main().catch((err) => { console.error(err); process.exit(1); });
