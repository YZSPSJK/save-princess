#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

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

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePNG(buf) {
  let pos = 8, width = 0, height = 0, colorType = 6;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[srcOff + x];
      const a = x >= bpp ? recon[dstOff + x - bpp] : 0;
      const b = y > 0 ? recon[dstOff - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? recon[dstOff - stride + x - bpp] : 0;
      let val = v;
      if (f === 1) val = (v + a) & 255;
      else if (f === 2) val = (v + b) & 255;
      else if (f === 3) val = (v + ((a + b) >> 1)) & 255;
      else if (f === 4) val = (v + paeth(a, b, c)) & 255;
      recon[dstOff + x] = val;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = recon[i * bpp];
    rgba[i * 4 + 1] = recon[i * bpp + 1];
    rgba[i * 4 + 2] = recon[i * bpp + 2];
    rgba[i * 4 + 3] = bpp === 4 ? recon[i * bpp + 3] : 255;
  }
  return { width, height, rgba };
}

function convert(srcPath, dstPath) {
  const tmpPng = `/tmp/img16_${Date.now()}_${Math.random().toString(36).slice(2)}.png`;
  execFileSync('sips', ['-s', 'format', 'png', '-z', '64', '64', srcPath, '--out', tmpPng], { stdio: 'ignore' });
  const { width: w, height: h, rgba } = decodePNG(fs.readFileSync(tmpPng));
  fs.unlinkSync(tmpPng);

  const isBg = (off) => {
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
    return r > 228 && g > 228 && b > 228 && (Math.max(r, g, b) - Math.min(r, g, b)) < 28;
  };

  // Flood-fill white background from borders
  const visited = new Uint8Array(w * h);
  const q = [];
  const push = (x, y) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    if (isBg(idx * 4)) {
      visited[idx] = 1;
      q.push(idx);
    }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  let head = 0;
  while (head < q.length) {
    const idx = q[head++];
    rgba[idx * 4 + 3] = 0;
    const x = idx % w, y = (idx / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x + 1 < w) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < h) push(x, y + 1);
  }

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const side = Math.max(bw, bh);
  const ox = minX - Math.floor((side - bw) / 2);
  const oy = minY - Math.floor((side - bh) / 2);

  // Downsample cleanly to 14x14 centered inside 16x16 using majority-alpha + average foreground RGB
  const out = new Uint8Array(16 * 16 * 4);
  let filled = 0;
  for (let ty = 0; ty < 14; ty++) {
    for (let tx = 0; tx < 14; tx++) {
      const sx0 = ox + (tx * side) / 14;
      const sx1 = ox + ((tx + 1) * side) / 14;
      const sy0 = oy + (ty * side) / 14;
      const sy1 = oy + ((ty + 1) * side) / 14;
      let rSum = 0, gSum = 0, bSum = 0, fg = 0, total = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          total++;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const off = (sy * w + sx) * 4;
            if (rgba[off + 3] > 128 && !isBg(off)) {
              rSum += rgba[off]; gSum += rgba[off + 1]; bSum += rgba[off + 2]; fg++;
            }
          }
        }
      }
      if (fg > 0 && fg >= total * 0.34) {
        const dst = ((ty + 1) * 16 + (tx + 1)) * 4;
        out[dst] = Math.round(rSum / fg);
        out[dst + 1] = Math.round(gSum / fg);
        out[dst + 2] = Math.round(bSum / fg);
        out[dst + 3] = 255;
        filled++;
      }
    }
  }

  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  fs.writeFileSync(dstPath, encodePNG(16, 16, out));
  console.log(`Converted ${path.basename(srcPath)} -> ${dstPath} (filled=${filled}/256)`);
}

const [, , src, dst] = process.argv;
if (!src || !dst) {
  console.error('Usage: node tools/img-to-16.js <src.jpg|png> <dst.png>');
  process.exit(1);
}
convert(src, dst);
