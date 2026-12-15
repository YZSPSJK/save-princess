#!/usr/bin/env node
'use strict';

/**
 * Batch process Nano Banana 3 generated battle & camp assets from assets_src/battle_ui/
 * into crisp, lightweight WeChat Mini Game sprites:
 * - Auto converts JPEG-in-PNG via macOS `sips` before decoding
 * - Pure-white & pure-black (ice) background removal + interior hole removal + defringe
 * - Exports compact RGBA/PNG-8 sprites under assets/camp/ and assets/ui/
 * - Generates upgraded 48x48 dual-tier (normal + heavy) dynamic-tint templates in js/archer-sprite.js
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'assets_src', 'battle_ui');
const UI_OUT = path.join(ROOT, 'assets', 'ui');
const CAMP_OUT = path.join(ROOT, 'assets', 'camp');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'battle-ui-'));

fs.mkdirSync(UI_OUT, { recursive: true });
fs.mkdirSync(CAMP_OUT, { recursive: true });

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
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function loadAnyImageAsRGBA(filePath) {
  const tmpPng = path.join(TMP_DIR, path.basename(filePath) + '.png');
  execFileSync('sips', ['-s', 'format', 'png', filePath, '--out', tmpPng], { stdio: 'ignore' });
  const buf = fs.readFileSync(tmpPng);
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

function encodeRGBA_PNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (1 + width * 4) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function removeWhiteBg(width, height, rgba, {
  borderLum = 232,
  borderChroma = 26,
  clearInteriorWhite = false,
  interiorLum = 242,
  interiorChroma = 14,
  interiorMinArea = 60
} = {}) {
  const isBorderBg = (off) => {
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2], a = rgba[off + 3];
    if (a < 20) return true;
    const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
    return minC >= borderLum && (maxC - minC) <= borderChroma;
  };
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx] || !isBorderBg(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };
  for (let x = 0; x < width; x++) { enqueue(x, 0); enqueue(x, height - 1); }
  for (let y = 0; y < height; y++) { enqueue(0, y); enqueue(width - 1, y); }
  while (head < tail) {
    const idx = queue[head++];
    rgba[idx * 4 + 3] = 0;
    const x = idx % width, y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }

  if (clearInteriorWhite) {
    const isPureWhite = (off) => {
      if (rgba[off + 3] < 20) return false;
      const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
      const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
      return minC >= interiorLum && (maxC - minC) <= interiorChroma;
    };
    const seen = new Uint8Array(width * height);
    const comp = new Int32Array(width * height);
    for (let idx0 = 0; idx0 < width * height; idx0++) {
      if (visited[idx0] || seen[idx0] || !isPureWhite(idx0 * 4)) continue;
      let cH = 0, cT = 0;
      seen[idx0] = 1;
      comp[cT++] = idx0;
      while (cH < cT) {
        const cur = comp[cH++];
        const cx = cur % width, cy = (cur - cx) / width;
        const nbs = [cx > 0 ? cur - 1 : -1, cx + 1 < width ? cur + 1 : -1, cy > 0 ? cur - width : -1, cy + 1 < height ? cur + width : -1];
        for (const nb of nbs) {
          if (nb >= 0 && !visited[nb] && !seen[nb] && isPureWhite(nb * 4)) {
            seen[nb] = 1;
            comp[cT++] = nb;
          }
        }
      }
      if (cT >= interiorMinArea) {
        for (let i = 0; i < cT; i++) {
          rgba[comp[i] * 4 + 3] = 0;
          visited[comp[i]] = 1;
        }
      }
    }
  }

  // 2-pass white halo defringe
  for (let pass = 0; pass < 2; pass++) {
    const fade = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        const off = idx * 4;
        if (rgba[off + 3] === 0) continue;
        const touching = rgba[(idx - 1) * 4 + 3] === 0 || rgba[(idx + 1) * 4 + 3] === 0
          || rgba[(idx - width) * 4 + 3] === 0 || rgba[(idx + width) * 4 + 3] === 0;
        if (!touching) continue;
        const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
        const minC = Math.min(r, g, b), maxC = Math.max(r, g, b);
        if (minC > 210 && (maxC - minC) < 28) fade.push(off);
      }
    }
    for (const off of fade) rgba[off + 3] = Math.round(rgba[off + 3] * 0.2);
  }
}

// 专用于黑底半透明冰晶：外圈黑底完全透明，内部冰晶边框不透明，中间暗玻璃区转为清透半透明冰蓝
function removeBlackBgForIce(width, height, rgba) {
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const isOuterBlack = (off) => Math.max(rgba[off], rgba[off + 1], rgba[off + 2]) <= 24;
  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx] || !isOuterBlack(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };
  for (let x = 0; x < width; x++) { enqueue(x, 0); enqueue(x, height - 1); }
  for (let y = 0; y < height; y++) { enqueue(0, y); enqueue(width - 1, y); }
  while (head < tail) {
    const idx = queue[head++];
    rgba[idx * 4 + 3] = 0;
    const x = idx % width, y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }
  // 内部半透明玻璃化：亮冰晶边框保持高不透明度，中间暗色玻璃区变为通透冰蓝（让底下方块清晰可见）
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    if (rgba[off + 3] === 0) continue;
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
    const maxC = Math.max(r, g, b);
    if (maxC < 120) {
      // 暗玻璃区：大幅提亮冰蓝并转为半透明
      const alpha = Math.max(38, Math.min(215, Math.round((maxC / 120) * 190 + 28)));
      rgba[off] = Math.min(255, Math.round(r * 1.45 + 75));
      rgba[off + 1] = Math.min(255, Math.round(g * 1.55 + 115));
      rgba[off + 2] = Math.min(255, Math.round(b * 1.6 + 145));
      rgba[off + 3] = alpha;
    } else {
      rgba[off + 3] = 248;
    }
  }
}

function trimAndResize(width, height, rgba, targetW, targetH, padPx = 2, keepSquare = true) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { width: targetW, height: targetH, rgba: new Uint8Array(targetW * targetH * 4) };
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const availW = targetW - padPx * 2;
  const availH = targetH - padPx * 2;
  const scale = keepSquare ? Math.min(availW / cropW, availH / cropH) : null;
  const dstW = keepSquare ? Math.max(1, Math.round(cropW * scale)) : availW;
  const dstH = keepSquare ? Math.max(1, Math.round(cropH * scale)) : availH;
  const offX = Math.floor((targetW - dstW) / 2);
  const offY = Math.floor((targetH - dstH) / 2);

  const out = new Uint8Array(targetW * targetH * 4);
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = minY + (dy * cropH) / dstH;
    const sy1 = minY + ((dy + 1) * cropH) / dstH;
    const iy0 = Math.floor(sy0), iy1 = Math.min(height - 1, Math.ceil(sy1) - 1);
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = minX + (dx * cropW) / dstW;
      const sx1 = minX + ((dx + 1) * cropW) / dstW;
      const ix0 = Math.floor(sx0), ix1 = Math.min(width - 1, Math.ceil(sx1) - 1);
      let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        for (let sx = ix0; sx <= ix1; sx++) {
          const o = (sy * width + sx) * 4;
          const a = rgba[o + 3];
          sr += rgba[o] * a;
          sg += rgba[o + 1] * a;
          sb += rgba[o + 2] * a;
          sa += a;
          cnt++;
        }
      }
      const doff = ((offY + dy) * targetW + (offX + dx)) * 4;
      const avgA = cnt ? sa / cnt : 0;
      if (avgA > 12) {
        out[doff] = Math.min(255, Math.round(sr / sa));
        out[doff + 1] = Math.min(255, Math.round(sg / sa));
        out[doff + 2] = Math.min(255, Math.round(sb / sa));
        out[doff + 3] = Math.min(255, Math.round(avgA));
      }
    }
  }
  return { width: targetW, height: targetH, rgba: out };
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

// 从 48x48 精修纯红服装弓箭手生成动态换色 runs（识别鲜红色布料 -> $L/$M/$D token）
function buildTintRunsFromArcher(filePath) {
  const img = loadAnyImageAsRGBA(filePath);
  removeWhiteBg(img.width, img.height, img.rgba, { clearInteriorWhite: true, interiorMinArea: 80 });
  const small = trimAndResize(img.width, img.height, img.rgba, 48, 48, 0, true);
  const runs = [];
  for (let y = 0; y < 48; y++) {
    let x = 0;
    while (x < 48) {
      const off = (y * 48 + x) * 4;
      if (small.rgba[off + 3] < 120) { x++; continue; }
      const classify = (o) => {
        if (small.rgba[o + 3] < 120) return null;
        const r = small.rgba[o], g = small.rgba[o + 1], b = small.rgba[o + 2];
        // 检测鲜红服装像素（排除浅肉色皮肤、金色饰边、棕发与黑描边）
        const isRedFabric = r > 115 && (r - g) > 55 && (r - b) > 48 && g < 110 && b < 115 && (g - b) < 35;
        if (isRedFabric) {
          if (r >= 218 && g >= 62) return '$L';
          if (r <= 165) return '$D';
          return '$M';
        }
        return rgbToHex(r, g, b);
      };
      const tok = classify(off);
      let len = 1;
      while (x + len < 48 && classify((y * 48 + x + len) * 4) === tok) len++;
      runs.push([x, y, len, tok]);
      x += len;
    }
  }
  return runs;
}

function processSprite(srcName, outPath, w, h, opts = {}) {
  const srcPath = path.join(SRC_DIR, srcName);
  const img = loadAnyImageAsRGBA(srcPath);
  if (opts.mode === 'blackIce') {
    removeBlackBgForIce(img.width, img.height, img.rgba);
  } else {
    removeWhiteBg(img.width, img.height, img.rgba, opts);
  }
  const resized = trimAndResize(img.width, img.height, img.rgba, w, h, opts.pad ?? 2, opts.keepSquare !== false);
  const pngBuf = encodeRGBA_PNG(resized.width, resized.height, resized.rgba);
  fs.writeFileSync(outPath, pngBuf);
  console.log(`Processed ${srcName} -> ${path.relative(ROOT, outPath)} (${resized.width}x${resized.height}, ${(pngBuf.length / 1024).toFixed(1)}KB)`);
}

function main() {
  // 1. 营地高清道具替换 assets/camp/
  processSprite('camp_tent_gen.png', path.join(CAMP_OUT, 'tent.png'), 112, 112, { clearInteriorWhite: true, interiorMinArea: 120, pad: 1 });
  processSprite('camp_campfire_gen.png', path.join(CAMP_OUT, 'campfire.png'), 96, 96, { clearInteriorWhite: true, interiorMinArea: 80, pad: 1 });
  processSprite('camp_food_gen.png', path.join(CAMP_OUT, 'food.png'), 80, 80, { pad: 1 });
  processSprite('camp_bed_gen.png', path.join(CAMP_OUT, 'bed.png'), 96, 96, { pad: 1 });

  // 2. 战斗角色与机制特效贴图 -> assets/ui/
  processSprite('archer_rainbow_gen.png', path.join(UI_OUT, 'archer_rainbow.png'), 112, 112, { clearInteriorWhite: true, interiorMinArea: 60, pad: 1 });
  processSprite('fx_ice_block_gen.png', path.join(UI_OUT, 'fx_ice_block.png'), 72, 72, { mode: 'blackIce', pad: 0 });
  processSprite('fx_vine_wrap_gen.png', path.join(UI_OUT, 'fx_vine_wrap.png'), 72, 72, { clearInteriorWhite: true, interiorMinArea: 25, pad: 0 });
  processSprite('fx_shield_u_gen.png', path.join(UI_OUT, 'fx_shield_u.png'), 72, 72, { pad: 0 });
  processSprite('fx_lock_padlock_gen.png', path.join(UI_OUT, 'fx_lock_padlock.png'), 64, 64, { clearInteriorWhite: true, interiorMinArea: 40, pad: 1 });
  processSprite('fx_timer_orb_gen.png', path.join(UI_OUT, 'fx_timer_orb.png'), 80, 80, { clearInteriorWhite: true, interiorMinArea: 40, pad: 1 });
  processSprite('fx_tower_seal_gen.png', path.join(UI_OUT, 'fx_tower_seal.png'), 80, 80, { clearInteriorWhite: true, interiorMinArea: 40, pad: 1 });
  processSprite('fx_queue_fog_gen.png', path.join(UI_OUT, 'fx_queue_fog.png'), 160, 56, { keepSquare: false, pad: 1 });

  // 3. 升级 js/archer-sprite.js（普通见习弓手 v2 + 30-100 箭重甲大弓手双模板）
  const normalRuns = buildTintRunsFromArcher(path.join(SRC_DIR, 'archer_hero_v2_gen.png'));
  const heavyRuns = buildTintRunsFromArcher(path.join(SRC_DIR, 'archer_heavy_gen.png'));
  const normalTintCount = normalRuns.filter((r) => r[3].startsWith('$')).length;
  const heavyTintCount = heavyRuns.filter((r) => r[3].startsWith('$')).length;
  const jsOut = `'use strict';\n// High-craft 48x48 chibi fairy-tale archers (normal v2 + heavy 30+ ammo tier)\n// Tokens $L/$M/$D dynamically tint hat, cape & tunic to match target color group!\nmodule.exports = { size: 48, runs: ${JSON.stringify(normalRuns)}, heavyRuns: ${JSON.stringify(heavyRuns)} };\n`;
  fs.writeFileSync(path.join(ROOT, 'js', 'archer-sprite.js'), jsOut, 'utf8');
  console.log(`Updated js/archer-sprite.js: normalRuns=${normalRuns.length} (tint=${normalTintCount}), heavyRuns=${heavyRuns.length} (tint=${heavyTintCount})`);

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

main();
