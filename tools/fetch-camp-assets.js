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
  if (fs.existsSync(cachePath)) {
    raw = fs.readFileSync(cachePath);
  } else {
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

async function main() {
  const outDir = path.resolve(__dirname, '..', 'assets', 'camp');
  fs.mkdirSync(outDir, { recursive: true });

  const [subjectsBuf, subjectStartsBuf, paletteBuf] = await Promise.all([
    fetchDataFile('subjects.txt.z'),
    fetchDataFile('catalog-subjects.bin.z'),
    fetchDataFile('palette.bin.z')
  ]);
  const subjects = subjectsBuf.toString('utf8').split('\n');
  const subjectStarts = new Uint32Array(
    subjectStartsBuf.buffer, subjectStartsBuf.byteOffset, subjectStartsBuf.byteLength / 4
  );
  const palette = new Uint8Array(paletteBuf.buffer, paletteBuf.byteOffset, paletteBuf.byteLength);

  const items = [
    { file: 'tent.png', subject: 'camping tent' },
    { file: 'campfire.png', subject: 'campfire' },
    { file: 'food.png', subject: 'bowl of beef stew' },
    { file: 'bed.png', subject: 'camp cot' },
    { file: 'sleep.png', subject: 'sleep zzz icon' }
  ];

  for (const item of items) {
    const sIdx = subjects.findIndex((s) => s.toLowerCase() === item.subject);
    if (sIdx === -1) throw new Error(`Subject not found: ${item.subject}`);
    const start = subjectStarts[sIdx];
    const end = subjectStarts[sIdx + 1];
    // Pick a solid sprite with good coverage from the middle of this subject's range
    let best = null;
    for (let k = 0; k < Math.min(4, end - start); k++) {
      const spriteId = start + Math.floor((k * (end - start)) / Math.min(4, end - start));
      const page = Math.floor(spriteId / PAGE_SPRITES);
      const pageBytes = await fetchDataFile(`pages/${page}.bin.z`);
      const rgba = decodeSpriteFromPage(pageBytes, page, spriteId, palette);
      let filled = 0;
      for (let i = 0; i < 256; i++) if (rgba[i * 4 + 3] > 0) filled++;
      const cov = filled / 256;
      if (!best || (cov >= 0.25 && cov <= 0.82 && cov > best.cov)) {
        best = { rgba, cov, spriteId };
      }
    }
    const png = encodePNG(16, 16, best.rgba);
    fs.writeFileSync(path.join(outDir, item.file), png);
    console.log(`Saved assets/camp/${item.file} <- "${item.subject}" (id=${best.spriteId}, cov=${best.cov.toFixed(2)})`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
