#!/usr/bin/env node
'use strict';

/**
 * Process GPT-generated UI assets from assets_src/home_ui/gpt/ into
 * compact, Retina-crisp WeChat Mini Game assets under assets/ui/.
 *
 * - Opaque 9:16 backgrounds & 4:3 intro art -> resized high-quality JPG via macOS sips
 * - Cutout sprites, logo, props & icons -> pure-white background removal + halo defringe
 *   + tight crop + premultiplied area downsampling + 256-color indexed PNG-8 (PLTE+tRNS)
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'assets_src', 'home_ui', 'gpt');
const OUT_DIR = path.join(ROOT, 'assets', 'ui');

fs.mkdirSync(OUT_DIR, { recursive: true });

// --- CRC32 & PNG Codec ---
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

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePNG(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  let bitDepth = 8;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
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

// Median-cut 4D (RGBA) quantizer -> 256-entry indexed PNG-8 (PLTE + tRNS)
function encodeIndexedPNG8(width, height, rgba, maxColors = 256) {
  // Index 0 reserved for full transparency (0,0,0,0)
  const samples = [];
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const a = rgba[off + 3];
    if (a < 8) continue;
    // Bucket to 6-bit per channel for fast frequency histogram
    const key = ((rgba[off] >> 2) << 18) | ((rgba[off + 1] >> 2) << 12) | ((rgba[off + 2] >> 2) << 6) | (a >> 2);
    samples.push(key);
  }
  const counts = new Map();
  for (let i = 0; i < samples.length; i++) {
    const k = samples[i];
    counts.set(k, (counts.get(k) || 0) + 1);
  }

  let items = [];
  counts.forEach((cnt, k) => {
    items.push({
      r: ((k >> 18) & 63) * 4 + 2,
      g: ((k >> 12) & 63) * 4 + 2,
      b: ((k >> 6) & 63) * 4 + 2,
      a: (k & 63) * 4 + 2,
      cnt
    });
  });

  // Weight alpha slightly higher so semi-transparent border pixels stay clean
  function boxStats(arr) {
    let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0, aMin = 255, aMax = 0, totalCnt = 0;
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i];
      if (p.r < rMin) rMin = p.r;
      if (p.r > rMax) rMax = p.r;
      if (p.g < gMin) gMin = p.g;
      if (p.g > gMax) gMax = p.g;
      if (p.b < bMin) bMin = p.b;
      if (p.b > bMax) bMax = p.b;
      if (p.a < aMin) aMin = p.a;
      if (p.a > aMax) aMax = p.a;
      totalCnt += p.cnt;
    }
    const ranges = [rMax - rMin, gMax - gMin, bMax - bMin, (aMax - aMin) * 1.4];
    let axis = 0;
    if (ranges[1] > ranges[axis]) axis = 1;
    if (ranges[2] > ranges[axis]) axis = 2;
    if (ranges[3] > ranges[axis]) axis = 3;
    // Favor color span over raw pixel count so rare accent colors (e.g. gold crown, pink blush) stay vivid
    const score = ranges[axis] * Math.log2(2 + totalCnt);
    const minV = [rMin, gMin, bMin, aMin][axis];
    const maxV = [rMax, gMax, bMax, aMax][axis];
    return { arr, axis, score, range: ranges[axis], minV, maxV, totalCnt };
  }

  const boxes = items.length ? [boxStats(items)] : [];
  const targetColors = maxColors - 1;
  while (boxes.length < targetColors) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].arr.length > 1 && boxes[i].range > 0 && boxes[i].score > bestScore) {
        bestScore = boxes[i].score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const box = boxes.splice(bestIdx, 1)[0];
    const keyName = ['r', 'g', 'b', 'a'][box.axis];
    box.arr.sort((x, y) => x[keyName] - y[keyName]);
    // Split by value midpoint for wide-span boxes (prevents dominant colors from absorbing rare hues)
    let split = 1;
    if (box.range >= 32) {
      const midVal = (box.minV + box.maxV) / 2;
      for (let i = 0; i < box.arr.length - 1; i++) {
        if (box.arr[i][keyName] >= midVal) {
          split = Math.max(1, i);
          break;
        }
        split = i + 1;
      }
    } else {
      const half = box.totalCnt / 2;
      let acc = 0;
      for (let i = 0; i < box.arr.length - 1; i++) {
        acc += box.arr[i].cnt;
        if (acc >= half) {
          split = i + 1;
          break;
        }
      }
    }
    boxes.push(boxStats(box.arr.slice(0, split)));
    boxes.push(boxStats(box.arr.slice(split)));
  }

  const palette = [[0, 0, 0, 0]]; // index 0 = transparent
  for (let i = 0; i < boxes.length; i++) {
    const arr = boxes[i].arr;
    let rs = 0, gs = 0, bs = 0, as = 0, cs = 0;
    for (let j = 0; j < arr.length; j++) {
      const p = arr[j];
      rs += p.r * p.cnt;
      gs += p.g * p.cnt;
      bs += p.b * p.cnt;
      as += p.a * p.cnt;
      cs += p.cnt;
    }
    palette.push([
      Math.min(255, Math.round(rs / cs)),
      Math.min(255, Math.round(gs / cs)),
      Math.min(255, Math.round(bs / cs)),
      Math.min(255, Math.round(as / cs))
    ]);
  }

  // Sort non-zero entries by alpha ascending so tRNS chunk can be truncated cleanly
  const nonZero = palette.slice(1).sort((x, y) => x[3] - y[3]);
  const fullPal = [[0, 0, 0, 0], ...nonZero];

  const palLen = fullPal.length;
  const palR = new Int32Array(palLen);
  const palG = new Int32Array(palLen);
  const palB = new Int32Array(palLen);
  const palA = new Int32Array(palLen);
  for (let i = 0; i < palLen; i++) {
    palR[i] = fullPal[i][0];
    palG[i] = fullPal[i][1];
    palB[i] = fullPal[i][2];
    palA[i] = fullPal[i][3];
  }

  const nearestCache = new Map();
  const indices = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const a = rgba[off + 3];
    if (a < 8) {
      indices[i] = 0;
      continue;
    }
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const cKey = ((r >> 1) << 21) | ((g >> 1) << 14) | ((b >> 1) << 7) | (a >> 1);
    let idx = nearestCache.get(cKey);
    if (idx === undefined) {
      let best = 1;
      let bestD = 1e12;
      for (let p = 1; p < palLen; p++) {
        const dr = r - palR[p];
        const dg = g - palG[p];
        const db = b - palB[p];
        const da = a - palA[p];
        const d = dr * dr + dg * dg + db * db + da * da * 2.5;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      idx = best;
      nearestCache.set(cKey, idx);
    }
    indices[i] = idx;
  }

  // Build PNG-8 chunks
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 3; // indexed color

  const plte = Buffer.alloc(palLen * 3);
  let lastAlphaIdx = 0;
  for (let i = 0; i < palLen; i++) {
    plte[i * 3] = palR[i];
    plte[i * 3 + 1] = palG[i];
    plte[i * 3 + 2] = palB[i];
    if (palA[i] < 255) lastAlphaIdx = i;
  }
  const trns = Buffer.alloc(lastAlphaIdx + 1);
  for (let i = 0; i <= lastAlphaIdx; i++) trns[i] = palA[i];

  // Try filter 0 (None) & filter 1 (Sub) per scanline? Keep simple None or pick smallest
  const rawNone = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    rawNone[y * (1 + width)] = 0;
    Buffer.from(indices.buffer, indices.byteOffset + y * width, width).copy(rawNone, y * (1 + width) + 1);
  }
  const idat = zlib.deflateSync(rawNone, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte),
    pngChunk('tRNS', trns),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// --- Cutout + Defringe + Trim + Area Downsample ---
function removeWhiteBg(width, height, rgba, opts = {}) {
  const {
    borderLum = 234,
    borderChroma = 24,
    clearInteriorWhite = false,
    interiorLum = 246,
    interiorChroma = 10,
    interiorMinArea = 60
  } = opts;

  const isBorderBg = (off) => {
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2], a = rgba[off + 3];
    if (a < 20) return true;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC >= borderLum && (maxC - minC) <= borderChroma;
  };

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (!isBorderBg(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    rgba[idx * 4 + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }

  // Optional interior pure-white hole removal (e.g., gaps between cage bars or bowstring loops)
  if (clearInteriorWhite) {
    const isPureWhite = (off) => {
      if (rgba[off + 3] < 20) return false;
      const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      return minC >= interiorLum && (maxC - minC) <= interiorChroma;
    };
    const seen = new Uint8Array(width * height);
    const comp = new Int32Array(width * height);
    for (let idx0 = 0; idx0 < width * height; idx0++) {
      if (visited[idx0] || seen[idx0] || !isPureWhite(idx0 * 4)) continue;
      let cHead = 0;
      let cTail = 0;
      seen[idx0] = 1;
      comp[cTail++] = idx0;
      while (cHead < cTail) {
        const cur = comp[cHead++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < width ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy + 1 < height ? cur + width : -1
        ];
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb >= 0 && !visited[nb] && !seen[nb] && isPureWhite(nb * 4)) {
            seen[nb] = 1;
            comp[cTail++] = nb;
          }
        }
      }
      if (cTail >= interiorMinArea) {
        for (let i = 0; i < cTail; i++) {
          rgba[comp[i] * 4 + 3] = 0;
          visited[comp[i]] = 1;
        }
      }
    }
  }

  // 2-pass edge defringe: soften light neutral white-blended anti-aliasing pixels touching transparent
  for (let pass = 0; pass < 2; pass++) {
    const toFade = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const off = idx * 4;
        const a = rgba[off + 3];
        if (a === 0) continue;
        // Check 4-neighbors for transparent
        let touchesTrans = false;
        if (x > 0 && rgba[(idx - 1) * 4 + 3] < 40) touchesTrans = true;
        else if (x + 1 < width && rgba[(idx + 1) * 4 + 3] < 40) touchesTrans = true;
        else if (y > 0 && rgba[(idx - width) * 4 + 3] < 40) touchesTrans = true;
        else if (y + 1 < height && rgba[(idx + width) * 4 + 3] < 40) touchesTrans = true;
        if (!touchesTrans) continue;

        const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum >= 218 && (maxC - minC) <= 32) {
          toFade.push([off, 0]);
        } else if (lum >= 160 && (maxC - minC) <= 36) {
          // Estimate coverage against white bg
          const cov = Math.max(0.12, Math.min(1, (248 - lum) / 140));
          toFade.push([off, Math.round(a * cov)]);
        }
      }
    }
    for (let i = 0; i < toFade.length; i++) {
      const [off, newA] = toFade[i];
      if (newA <= 16) {
        rgba[off + 3] = 0;
      } else {
        const alphaF = newA / 255;
        // Un-matte white contribution so dark brown outlines stay dark, not pale gray
        rgba[off] = Math.max(0, Math.min(255, Math.round((rgba[off] - (1 - alphaF) * 255) / alphaF)));
        rgba[off + 1] = Math.max(0, Math.min(255, Math.round((rgba[off + 1] - (1 - alphaF) * 255) / alphaF)));
        rgba[off + 2] = Math.max(0, Math.min(255, Math.round((rgba[off + 2] - (1 - alphaF) * 255) / alphaF)));
        rgba[off + 3] = newA;
      }
    }
  }
}

function trimAndDownsample(width, height, rgba, { maxW, maxH, pad = 2 }) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] >= 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) throw new Error('Image became fully transparent after bg removal!');
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const scale = Math.min(1, maxW / cw, maxH / ch);
  const dstW = Math.max(1, Math.round(cw * scale));
  const dstH = Math.max(1, Math.round(ch * scale));
  const out = new Uint8Array(dstW * dstH * 4);

  // Premultiplied-alpha exact box/area resampling
  const sxStep = cw / dstW;
  const syStep = ch / dstH;
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = minY + dy * syStep;
    const sy1 = minY + (dy + 1) * syStep;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(height - 1, Math.ceil(sy1) - 1);
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = minX + dx * sxStep;
      const sx1 = minX + (dx + 1) * sxStep;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(width - 1, Math.ceil(sx1) - 1);
      let pr = 0, pg = 0, pb = 0, pa = 0, wSum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const wt = wx * wy;
          const off = (sy * width + sx) * 4;
          const a = rgba[off + 3] / 255;
          pr += rgba[off] * a * wt;
          pg += rgba[off + 1] * a * wt;
          pb += rgba[off + 2] * a * wt;
          pa += a * wt;
          wSum += wt;
        }
      }
      const dstOff = (dy * dstW + dx) * 4;
      const avgA = wSum > 0 ? pa / wSum : 0;
      if (avgA > 0.02) {
        out[dstOff] = Math.min(255, Math.round(pr / pa));
        out[dstOff + 1] = Math.min(255, Math.round(pg / pa));
        out[dstOff + 2] = Math.min(255, Math.round(pb / pa));
        out[dstOff + 3] = Math.min(255, Math.round(avgA * 255));
      }
    }
  }
  return { width: dstW, height: dstH, rgba: out };
}

function processOpaqueJpg(srcName, outName, targetW, targetH, quality = 80) {
  const srcPath = path.join(SRC_DIR, srcName);
  const outPath = path.join(OUT_DIR, outName);
  execFileSync('sips', [
    '-s', 'format', 'jpeg',
    '-s', 'formatOptions', String(quality),
    '-z', String(targetH), String(targetW),
    srcPath,
    '--out', outPath
  ], { stdio: 'ignore' });
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`  [JPG] ${outName.padEnd(26)} ${targetW}x${targetH}  ->  ${kb} KB`);
}

function processCutoutPng(srcName, outName, opts) {
  const srcPath = path.join(SRC_DIR, srcName);
  const outPath = path.join(OUT_DIR, outName);
  const { width, height, rgba } = decodePNG(fs.readFileSync(srcPath));
  removeWhiteBg(width, height, rgba, opts);
  const res = trimAndDownsample(width, height, rgba, opts);
  const buf = encodeIndexedPNG8(res.width, res.height, res.rgba, opts.maxColors || 256);
  fs.writeFileSync(outPath, buf);
  const kb = (buf.length / 1024).toFixed(1);
  console.log(`  [PNG] ${outName.padEnd(26)} ${res.width}x${res.height}  ->  ${kb} KB`);
}

console.log('Processing GPT Home/UI assets into assets/ui/ ...');

// 1. Opaque 9:16 Chapter Backgrounds + 4:3 Intro Art
for (let ch = 1; ch <= 5; ch++) {
  processOpaqueJpg(`home_bg_ch0${ch}_gen.png`, `home_bg_ch0${ch}.jpg`, 504, 896, 74);
}
processOpaqueJpg('story_intro_art_gen.png', 'story_intro_art.jpg', 568, 426, 78);

// 2. Game Title Logo (transparent cutout + clear enclosed bowstring white loops)
processCutoutPng('home_logo_gen.png', 'home_logo.png', {
  maxW: 560,
  maxH: 380,
  clearInteriorWhite: true,
  interiorLum: 245,
  interiorChroma: 12,
  interiorMinArea: 70
});

// 3. Five Princesses (uniform 200px height so all 5 align nicely on Home & Finale!)
for (let ch = 1; ch <= 5; ch++) {
  processCutoutPng(`princess_ch0${ch}_gen.png`, `princess_ch0${ch}.png`, {
    maxW: 200,
    maxH: 200,
    clearInteriorWhite: false
  });
}

// 4. Core Props (Chest + See-through Cage)
processCutoutPng('prop_magic_chest_gen.png', 'prop_magic_chest.png', {
  maxW: 180,
  maxH: 180,
  clearInteriorWhite: false
});
processCutoutPng('prop_princess_cage_gen.png', 'prop_princess_cage.png', {
  maxW: 180,
  maxH: 220,
  clearInteriorWhite: true,
  interiorLum: 242,
  interiorChroma: 14,
  interiorMinArea: 30
});

// 5. Four Corner & Entry UI Icons (crisp 88x88 Retina icons)
['settings', 'story', 'bookshelf', 'codex'].forEach((name) => {
  processCutoutPng(`icon_${name}_gen.png`, `icon_${name}.png`, {
    maxW: 88,
    maxH: 88,
    clearInteriorWhite: false
  });
});

// Print total output size
const files = fs.readdirSync(OUT_DIR);
let totalBytes = 0;
files.forEach((f) => { totalBytes += fs.statSync(path.join(OUT_DIR, f)).size; });
console.log(`\nDone! ${files.length} files written to assets/ui/ — Total: ${(totalBytes / 1024).toFixed(1)} KB`);
