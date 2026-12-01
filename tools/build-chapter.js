#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Decode 16x16 RGBA PNG (supports PNG filter types 0..4)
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

function colorDistSq(a, b) {
  const rMean = (a[0] + b[0]) * 0.5;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('');
}

function shiftRgb([r, g, b], delta) {
  return [clampByte(r + delta), clampByte(g + delta), clampByte(b + delta)];
}

function contrastText([r, g, b]) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 145 ? '#2b1d36' : '#fff8ec';
}

function liftBrightRgb([r, g, b]) {
  let lr = r, lg = g, lb = b;
  const lum = 0.299 * lr + 0.587 * lg + 0.114 * lb;
  if (lum < 72) {
    const boost = (72 - lum) * 0.65;
    lr = clampByte(lr + boost * 1.05);
    lg = clampByte(lg + boost * 0.92);
    lb = clampByte(lb + boost * 0.98);
  }
  const avg = (lr + lg + lb) / 3;
  lr = clampByte(avg + (lr - avg) * 1.14);
  lg = clampByte(avg + (lg - avg) * 1.14);
  lb = clampByte(avg + (lb - avg) * 1.14);
  return [lr, lg, lb];
}

function mergeSimilarColors(rgba, width, height, { maxColors = 4, minDist = 88, minPixels = 6 } = {}) {
  const pixelIndices = [];
  const freq = new Map();
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    if (rgba[off + 3] < 100) continue;
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
    const key = `${r},${g},${b}`;
    pixelIndices.push({ i, r, g, b });
    const entry = freq.get(key);
    if (entry) entry.count++;
    else freq.set(key, { r, g, b, count: 1 });
  }

  let clusters = [...freq.values()].map((c) => ({
    sumR: c.r * c.count, sumG: c.g * c.count, sumB: c.b * c.count,
    count: c.count, rgb: [c.r, c.g, c.b]
  }));

  function mergePair(i, j) {
    const a = clusters[i], b = clusters[j];
    const total = a.count + b.count;
    a.sumR += b.sumR; a.sumG += b.sumG; a.sumB += b.sumB;
    a.count = total;
    a.rgb = [a.sumR / total, a.sumG / total, a.sumB / total];
    clusters.splice(j, 1);
  }

  const minDistSq = minDist * minDist;
  while (clusters.length > 2) {
    let bestI = 0, bestJ = 1, bestD = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = colorDistSq(clusters[i].rgb, clusters[j].rgb);
        if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
      }
    }
    if (clusters.length > maxColors || bestD < minDistSq) mergePair(bestI, bestJ);
    else break;
  }

  for (let iter = 0; iter < 4; iter++) {
    const sums = clusters.map(() => ({ r: 0, g: 0, b: 0, n: 0 }));
    for (const p of pixelIndices) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < clusters.length; c++) {
        const d = colorDistSq([p.r, p.g, p.b], clusters[c].rgb);
        if (d < bestD) { bestD = d; best = c; }
      }
      sums[best].r += p.r; sums[best].g += p.g; sums[best].b += p.b; sums[best].n++;
    }
    clusters = clusters
      .map((c, idx) => sums[idx].n > 0 ? {
        sumR: sums[idx].r, sumG: sums[idx].g, sumB: sums[idx].b,
        count: sums[idx].n,
        rgb: [sums[idx].r / sums[idx].n, sums[idx].g / sums[idx].n, sums[idx].b / sums[idx].n]
      } : null)
      .filter(Boolean);
  }

  while (clusters.length > 2) {
    const tinyIdx = clusters.findIndex((c) => c.count < minPixels);
    if (tinyIdx === -1) break;
    let bestOther = -1, bestD = Infinity;
    for (let j = 0; j < clusters.length; j++) {
      if (j === tinyIdx) continue;
      const d = colorDistSq(clusters[tinyIdx].rgb, clusters[j].rgb);
      if (d < bestD) { bestD = d; bestOther = j; }
    }
    if (bestOther === -1) break;
    mergePair(Math.min(tinyIdx, bestOther), Math.max(tinyIdx, bestOther));
  }

  clusters.sort((a, b) => b.count - a.count);
  const CODES = ['A', 'B', 'C', 'D', 'E', 'F'];
  const levelPalette = {};
  clusters.forEach((c, idx) => {
    const code = CODES[idx];
    const rgb = liftBrightRgb(c.rgb.map(clampByte));
    levelPalette[code] = {
      main: rgbToHex(rgb),
      light: rgbToHex(shiftRgb(rgb, 48)),
      dark: rgbToHex(shiftRgb(rgb, -44)),
      text: contrastText(rgb)
    };
  });

  const rows = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4;
      if (rgba[off + 3] < 100) {
        row += '.';
      } else {
        const px = [rgba[off], rgba[off + 1], rgba[off + 2]];
        let best = 0, bestD = Infinity;
        for (let c = 0; c < clusters.length; c++) {
          const d = colorDistSq(px, clusters[c].rgb);
          if (d < bestD) { bestD = d; best = c; }
        }
        row += CODES[best];
      }
    }
    rows.push(row);
  }

  return { rows, palette: levelPalette };
}

function parseChapterStory(mdPath) {
  const text = fs.readFileSync(mdPath, 'utf8');
  const blocks = text.split(/\n### /).slice(1);
  return blocks.map((block) => {
    const header = block.match(/^第 (\d{3}) 关 · 《([^》]+)》/);
    const cat = block.match(/\*\*收藏分类\*\*：`([a-z]+)`/);
    const item = block.match(/\*\*收藏条目\*\*：(.+)/);
    const guard = block.match(/\*\*右上角守卫怪\*\*：(.+)/);
    const intro = block.match(/\*\*战前引入\*\*：(.+)/);
    const story = block.match(/\*\*通关情节\*\*：(.+)/);
    return {
      id: Number(header[1]),
      title: header[2].trim(),
      category: cat[1].trim(),
      collectionName: item[1].trim(),
      guardName: guard[1].trim(),
      intro: intro[1].trim(),
      story: story[1].trim()
    };
  });
}

// All 100 chapter stories are now 100% synced directly in docs/story/chapters/*.md (single source of truth)
const STORY_OVERRIDES = {};

function findSameColorBlocks(rows, tileSize, desiredCount, sizes = [[3, 3], [2, 3], [3, 2], [2, 2]], occupied = new Set()) {
  const N = rows.length;
  const results = [];
  for (const [w, h] of sizes) {
    if (results.length >= desiredCount) break;
    for (let y = N - h; y >= 0 && results.length < desiredCount; y--) {
      for (let x = 0; x <= N - w && results.length < desiredCount; x++) {
        if (Math.floor(x / tileSize) !== Math.floor((x + w - 1) / tileSize)) continue;
        if (Math.floor(y / tileSize) !== Math.floor((y + h - 1) / tileSize)) continue;
        const ch = rows[y][x];
        if (ch === '.') continue;
        let ok = true;
        for (let dy = 0; dy < h && ok; dy++) {
          for (let dx = 0; dx < w && ok; dx++) {
            const cx = x + dx, cy = y + dy;
            if (rows[cy][cx] !== ch || occupied.has(`${cx},${cy}`)) ok = false;
          }
        }
        if (ok) {
          for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) occupied.add(`${x + dx},${y + dy}`);
          }
          results.push({ x, y, w, h, color: ch });
        }
      }
    }
  }
  return results;
}

function findExposedCells(rows, occupied = new Set()) {
  const N = rows.length;
  const exposed = [];
  for (let x = 0; x < N; x++) {
    for (let y = N - 1; y >= 0; y--) {
      if (rows[y][x] !== '.') {
        if (!occupied.has(`${x},${y}`)) exposed.push({ x, y, color: rows[y][x] });
        break;
      }
    }
  }
  return exposed;
}

function findInteriorCandidates(rows, count, occupied = new Set()) {
  const N = rows.length;
  const list = [];
  for (let y = N - 2; y >= 2 && list.length < count; y--) {
    for (let x = 2; x < N - 2 && list.length < count; x++) {
      if (rows[y][x] === '.' || occupied.has(`${x},${y}`)) continue;
      if (rows[y + 1][x] !== '.' && rows[y - 1][x] !== '.') {
        list.push([x, y]);
        occupied.add(`${x},${y}`);
      }
    }
  }
  return list;
}

function buildQueues(rows, armorGroups, { difficulty = 'normal', rainbowCount = 0 } = {}) {
  const N = rows.length;
  const groupCellSet = new Set();
  const hpByColor = {};

  armorGroups.forEach((g) => {
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) groupCellSet.add(`${g.x + dx},${g.y + dy}`);
    }
    hpByColor[g.color] = (hpByColor[g.color] || 0) + g.hp;
  });

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const ch = rows[y][x];
      if (ch === '.' || groupCellSet.has(`${x},${y}`)) continue;
      hpByColor[ch] = (hpByColor[ch] || 0) + 1;
    }
  }

  const bottomFreq = {};
  for (let x = 0; x < N; x++) {
    for (let y = N - 1; y >= 0; y--) {
      const ch = rows[y][x];
      if (ch !== '.') {
        bottomFreq[ch] = (bottomFreq[ch] || 0) + 1;
        break;
      }
    }
  }
  const exposedOrder = Object.keys(bottomFreq).sort((a, b) => bottomFreq[b] - bottomFreq[a]);
  const allColors = Object.keys(hpByColor);
  const nonExposed = allColors.filter((c) => !bottomFreq[c]);

  const maxPerArcher = difficulty === 'easy' ? 28 : (difficulty === 'normal' ? 22 : 18);
  const minPerArcher = 4;
  const chunksByColor = {};
  for (const c of allColors) {
    let rem = hpByColor[c];
    const parts = [];
    while (rem > maxPerArcher) {
      let take = Math.min(maxPerArcher, Math.max(minPerArcher, Math.ceil(rem / Math.ceil(rem / maxPerArcher))));
      if (rem - take > 0 && rem - take < minPerArcher) take = rem - minPerArcher;
      parts.push(take);
      rem -= take;
    }
    if (rem > 0) parts.push(rem);
    chunksByColor[c] = parts.map((count) => ({ color: c, count }));
  }

  const queues = [[], [], []];
  const headColors = [...exposedOrder];
  for (let col = 0; col < 3; col++) {
    const c = headColors[col % headColors.length];
    if (c && chunksByColor[c]?.length) queues[col].push(chunksByColor[c].shift());
  }

  const remaining = [];
  const colorOrder = [...exposedOrder, ...nonExposed];
  let added = true;
  while (added) {
    added = false;
    for (const c of colorOrder) {
      if (chunksByColor[c]?.length) {
        remaining.push(chunksByColor[c].shift());
        added = true;
      }
    }
  }

  remaining.forEach((archer, idx) => {
    const col = difficulty === 'hard' ? (idx * 2 + 1) % 3 : idx % 3;
    queues[col].push(archer);
  });

  for (let i = 0; i < rainbowCount; i++) {
    const col = i % 3;
    const pos = i === 0 ? 0 : Math.min(1, queues[col].length);
    queues[col].splice(pos, 0, { color: 'W', count: 12, type: 'wild' });
  }

  return { queues, exposedOrder, nonExposed };
}

// Chapter 1 balanced configs (3 slots for smooth progression, 2 slots reserved for tense peaks with fair turns/recalls)
const CH1_CONFIGS = [
  { id: 1,  tier: '谷', maxColors: 3, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 晨露启程',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 2,  tier: '稳', maxColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 早餐补给',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 3,  tier: '进', maxColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'normal', mode: '旅途 · 色彩博弈',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 4,  tier: '紧', maxColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'normal', mode: '新机制 · 合并护甲', armor: 2, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 5,  tier: '峰', maxColors: 5, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'hard',   mode: '第1波峰 · 森林藤蔓', armor: 2, vines: 6, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, counter: null },
  { id: 6,  tier: '谷', maxColors: 4, tileSize: 16, slots: 3, turns: 7, recalls: 2, diff: 'easy',   mode: '新机制 · 方向护盾', armor: 0, vines: 0, frozen: 0, shields: 4, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 7,  tier: '稳', maxColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 四宫格旋转', armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 8,  tier: '进', maxColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 锁定宫格', armor: 1, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [0, 3], fog: null, rainbow: 0, counter: null },
  { id: 9,  tier: '紧', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 彩虹弓手', armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, counter: null },
  { id: 10, tier: '峰', maxColors: 5, tileSize: 8,  slots: 3, turns: 6, recalls: 2, diff: 'hard',   mode: '第2波峰 · 藤蔓锁阵', armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [1], fog: 2, rainbow: 1, counter: null },
  { id: 11, tier: '谷', maxColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'easy',   mode: '旅途 · 森林整备',   armor: 1, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 12, tier: '稳', maxColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 倒计时炸弹', armor: 0, vines: 0, frozen: 0, shields: 0, timers: 1, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 13, tier: '进', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '策略 · 彩虹破藤',   armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, counter: null },
  { id: 14, tier: '紧', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 震转反制', armor: 2, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, counter: { type: 'autoRotate', thresholds: [0.4, 0.75] } },
  { id: 15, tier: '峰', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'hard',   mode: '第3波峰 · 封印危局', armor: 2, vines: 0, frozen: 0, shields: 0, timers: 1, locked: [2], fog: null, rainbow: 1, counter: { type: 'sealSlot', thresholds: [0.35, 0.7], sealDuration: 2 } },
  { id: 16, tier: '谷', maxColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'easy',   mode: '旅途 · 树屋整备',   armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, counter: null },
  { id: 17, tier: '稳', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '策略 · 藤蔓锁格',   armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [0, 2], fog: null, rainbow: 1, counter: null },
  { id: 18, tier: '进', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'hard',   mode: '策略 · 迷雾拆弹',   armor: 1, vines: 0, frozen: 0, shields: 0, timers: 1, locked: [], fog: 2, rainbow: 1, counter: null },
  { id: 19, tier: '紧', maxColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'hard',   mode: '前哨 · 圣树封印',   armor: 2, vines: 0, frozen: 0, shields: 4, timers: 0, locked: [3], fog: null, rainbow: 1, counter: { type: 'autoRotate', thresholds: [0.35, 0.7] } },
  { id: 20, tier: '峰', maxColors: 5, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'hard',   mode: '第1章 Boss · 林冠决战', armor: 3, vines: 6, frozen: 0, shields: 0, timers: 1, locked: [0], fog: null, rainbow: 2, counter: { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 } }
];

// Procedural wave generator for Chapters 2..5 with distinctive chapter signature mechanics & fair solvability
function buildChapterConfigs(chapterId) {
  const baseId = (chapterId - 1) * 20;
  const tiers = ['谷', '稳', '进', '紧', '峰'];
  const configs = [];
  for (let i = 0; i < 20; i++) {
    const id = baseId + i + 1;
    const wave = Math.floor(i / 5) + 1;
    const pos = i % 5;
    const tier = tiers[pos];
    const isBoss = i === 19;
    const isPeak = pos === 4;
    const isEasy = pos === 0;
    const isHard = pos >= 3 || (chapterId >= 4 && pos >= 2);
    const tileSize = (chapterId === 2 && i < 3) ? 16 : 8;
    // Keep 3 watchtowers across 4-5 color stages so strategy stays fair and fluid (never deadlocked by RNG queue depth)
    const slots = 3;
    const maxColors = isEasy ? 4 : (isHard || isPeak ? 5 : (wave >= 2 ? 5 : 4));
    const turns = isBoss ? 13 : (chapterId === 5 ? 12 : (chapterId === 3 ? (isPeak ? 11 : 10) : (isPeak ? 8 : 7)));
    const recalls = isBoss ? 3 : 2;
    const diff = isEasy ? 'easy' : (isHard ? 'hard' : 'normal');

    let armor = pos >= 1 ? (isPeak ? 2 : 1) : 0;
    let vines = 0, frozen = 0, shields = 0, timers = 0, locked = [], fog = null, rainbow = 0, counter = null;
    let mode = '';

    if (chapterId === 2) {
      fog = pos === 0 ? 2 : (isPeak ? 1 : (pos >= 2 ? 2 : null));
      if (isBoss) { armor = 3; timers = 1; fog = 1; rainbow = 2; locked = [1]; counter = { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 }; mode = '第2章 Boss · 深海决战'; }
      else if (isPeak) { timers = wave >= 2 ? 1 : 0; rainbow = 1; locked = wave >= 3 ? [2] : []; counter = wave >= 3 ? { type: 'sealSlot', thresholds: [0.4, 0.75], sealDuration: 2 } : null; mode = `第${wave}波峰 · 迷雾潮汐`; }
      else { timers = (wave >= 3 && pos === 3) ? 1 : 0; rainbow = pos >= 2 ? 1 : 0; counter = (wave >= 3 && pos === 3) ? { type: 'autoRotate', thresholds: [0.45] } : null; mode = fog ? '雾海机制 · 潮汐迷雾' : '雾海远航 · 踏浪破阵'; }
    } else if (chapterId === 3) {
      shields = isEasy ? 3 : (isPeak ? 5 : 4);
      locked = pos === 0 ? [] : (pos === 1 ? [0] : (pos === 2 ? [1, 2] : (isPeak ? [0, 3] : [3])));
      if (isBoss) { armor = 3; shields = 4; timers = 1; locked = [0]; rainbow = 2; counter = { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 }; mode = '第3章 Boss · 沙海决战'; }
      else if (isPeak) { timers = 1; rainbow = 2; counter = wave >= 2 ? { type: 'autoRotate', thresholds: [0.38, 0.72] } : null; mode = `第${wave}波峰 · 沙盾锁阵`; }
      else { rainbow = pos >= 2 ? 1 : 0; counter = (wave >= 3 && pos === 3) ? { type: 'sealSlot', thresholds: [0.45], sealDuration: 2 } : null; mode = locked.length ? '沙海机制 · 方向盾锁格' : '沙海行军 · 破盾突围'; }
    } else if (chapterId === 4) {
      frozen = isEasy ? 4 : (isPeak ? 7 : 5);
      timers = pos >= 2 ? 1 : 0;
      if (isBoss) { armor = 3; frozen = 7; timers = 2; locked = [2]; rainbow = 2; counter = { type: 'mixed', thresholds: [0.33, 0.68], sealDuration: 2 }; mode = '第4章 Boss · 霜火决战'; }
      else if (isPeak) { armor = 2; timers = 1; rainbow = 2; locked = wave >= 2 ? [1] : []; counter = { type: wave % 2 === 0 ? 'sealSlot' : 'autoRotate', thresholds: [0.38, 0.72], sealDuration: 2 }; mode = `第${wave}波峰 · 冰封拆弹`; }
      else { rainbow = pos >= 2 ? 1 : 0; counter = (wave >= 3 && pos === 3) ? { type: 'autoRotate', thresholds: [0.45] } : null; mode = timers ? '霜火机制 · 冰封危机' : '雪峰行军 · 破冰清道'; }
    } else if (chapterId === 5) {
      vines = pos % 2 === 0 ? 4 : 0;
      frozen = pos % 2 === 1 ? 5 : 0;
      shields = pos >= 2 ? 4 : 0;
      fog = (wave >= 2 && pos >= 3) ? 2 : null;
      locked = pos >= 2 ? [pos % 4] : [];
      timers = pos >= 2 ? 1 : 0;
      rainbow = isPeak ? 2 : 1;
      if (isBoss) {
        armor = 3; frozen = 6; shields = 4; timers = 2; locked = [0, 3]; fog = 2; rainbow = 2;
        counter = { type: 'mixed', thresholds: [0.3, 0.6, 0.85], sealDuration: 2 };
        mode = '最终 Boss · 深渊魔王决战';
      } else if (isPeak) {
        armor = 3; timers = 1; counter = { type: 'mixed', thresholds: [0.36, 0.72], sealDuration: 2 };
        mode = `暗夜第${wave}波峰 · 终章试炼`;
      } else {
        counter = pos === 3 ? { type: wave % 2 === 0 ? 'sealSlot' : 'autoRotate', thresholds: [0.42], sealDuration: 2 } : null;
        mode = '暗夜王城 · 全技融合';
      }
    }

    configs.push({
      id, tier, maxColors, tileSize, slots, turns, recalls, diff, mode,
      armor, vines, frozen, shields, timers, locked, fog, rainbow, counter
    });
  }
  return configs;
}

const DRESS_COLORS = ['#e97988', '#9983d7', '#7ba9df', '#eeb976', '#db7bad', '#7ec4cf', '#e39477', '#88c999'];

function buildGuides(cfg) {
  const id = cfg.id;
  if (id === 4) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·合并护甲块】带银边大号数字的合并大块是护甲区域，同色箭持续命中归零即可整块击碎！' },
      { action: 'deploy:0', focus: 'queue:0', text: '点击第 1 列弓手开火，体验击碎合并护甲块的爽感！' }
    ];
  }
  if (id === 5) return [{ action: 'ack', focus: 'board', text: '【森林机制·藤蔓缠绕】被翠绿藤蔓缠住的方块无法直接射中，清除相邻方块即可斩断藤蔓！' }];
  if (id === 6) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·方向护盾】带金色三面护盾的方块只有开口朝下（↓）时才能被击中！' },
      { action: 'turn:right', focus: 'board', text: '长按方块选中后顺时针拖拽旋转，让方向盾开口朝下！' }
    ];
  }
  if (id === 7) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·四宫格】棋盘拆分为 2×2 四宫格！长按子格拖拽可单转，长按外圈旋转框拖拽可整盘旋转。' },
      { action: 'turn-tile:2', focus: 'tile:2', text: '长按左下角子方块选中，绕其中心拖拽，单独旋转这一格！' },
      { action: 'turn-whole:any', focus: 'outer-ring', text: '长按最外圈旋转框选中，绕中心拖拽，即可整盘旋转！' }
    ];
  }
  if (id === 8) return [{ action: 'ack', focus: 'board', text: '【新机制·锁定宫格】带「锁」标记的宫格无法单格旋转，但可通过外圈旋转框整盘旋转！' }];
  if (id === 9) {
    return [
      { action: 'ack', focus: 'queue:0', text: '【新机制·彩虹弓手】第 1 列的「虹」字彩虹弓手可射击任意暴露颜色的方块，是绝佳的救场王牌！' },
      { action: 'deploy:0', focus: 'queue:0', text: '派出彩虹弓手上楼，体验全色通吃的爽快感！' }
    ];
  }
  if (id === 10) return [{ action: 'ack', focus: 'queue:0', text: '【第 2 波精英关·队列迷雾】后排弓手被迷雾遮挡，派走前排才会揭晓，请留好箭楼空位！' }];
  if (id === 12) return [{ action: 'ack', focus: 'board', text: '【新机制·倒计时炸弹】带红字倒计时的大块每次派兵或旋转会 -1，归零即引爆失败，务必优先拆除！' }];
  if (id === 14) return [{ action: 'ack', focus: 'board', text: '【新机制·怪物反制】清除进度达 40% 与 75% 时，守卫怪会发动技能自动震转一个宫格！' }];
  if (id === 15) return [{ action: 'ack', focus: 'board', text: '【第 3 波精英关·封印箭楼】暗影林蛛达进度阈值时会封印 1 座箭楼 2 回合，留好容错优先拆弹！' }];
  if (id === 20) return [{ action: 'ack', focus: 'board', text: '【第 1 章最终决战】林冠巨怪交替触发震转与封印！善用彩虹弓手与旋转破局，救出晨露公主！' }];
  // Chapters 2..5 thematic chapter openers & bosses
  if (id === 21) return [{ action: 'ack', focus: 'queue:0', text: '【第 2 章·雾海群岛】海雾笼罩了待命后排！派走前排才会显现后续弓手，合理留出箭楼空位！' }];
  if (id === 40) return [{ action: 'ack', focus: 'board', text: '【第 2 章决战·深海章鱼王】浓雾、炸弹与反制齐袭！稳住节奏救出潮汐公主·赛琳！' }];
  if (id === 41) return [{ action: 'ack', focus: 'board', text: '【第 3 章·琥珀沙海】炽热沙海布满方向护盾与锁定宫格！巧用外圈整转，让护盾开口朝下击破！' }];
  if (id === 60) return [{ action: 'ack', focus: 'board', text: '【第 3 章决战·黄金狮身兽】多重方向盾与双锁宫格护体！活用外圈整转救出日曜公主·莎拉！' }];
  if (id === 61) return [{ action: 'ack', focus: 'board', text: '【第 4 章·霜火雪峰】新机制「冰封方块」！晶蓝冰块无法直接射中，清除其相邻方块即可破冰解冻！' }];
  if (id === 80) return [{ action: 'ack', focus: 'board', text: '【第 4 章决战·冰火双头龙】极寒冰封与双定时炸弹交织！争分夺秒救出霜雪公主·芙蕾！' }];
  if (id === 81) return [{ action: 'ack', focus: 'board', text: '【第 5 章·暗夜王城】最终决战之地！前四章所有机制在此融合，向着星辉公主与深渊魔王进军！' }];
  if (id === 100) return [{ action: 'ack', focus: 'board', text: '【最终决战·深渊魔王】最后一位公主就在眼前！击溃魔王的全部防线，迎接星辉王国的破晓凯旋！' }];
  return [];
}

const CHAPTER_META = [
  { id: 1, slug: 'ch01', name: '晨露林地', doc: 'chapter-01-morning-woods.md', princess: '晨露公主·艾琳', subPrincess: '林地小公主', configs: CH1_CONFIGS },
  { id: 2, slug: 'ch02', name: '雾海群岛', doc: 'chapter-02-mist-islands.md', princess: '潮汐公主·赛琳', subPrincess: '海湾小公主', configs: buildChapterConfigs(2) },
  { id: 3, slug: 'ch03', name: '琥珀沙海', doc: 'chapter-03-amber-desert.md', princess: '日曜公主·莎拉', subPrincess: '绿洲小公主', configs: buildChapterConfigs(3) },
  { id: 4, slug: 'ch04', name: '霜火雪峰', doc: 'chapter-04-frostfire-peaks.md', princess: '霜雪公主·芙蕾', subPrincess: '雪峰小公主', configs: buildChapterConfigs(4) },
  { id: 5, slug: 'ch05', name: '暗夜王城', doc: 'chapter-05-night-citadel.md', princess: '星辉公主·维多利亚', subPrincess: '王城小公主', configs: buildChapterConfigs(5) }
];

function main() {
  const root = path.resolve(__dirname, '..');
  const catCounters = {};
  const allChapterLevels = [];

  for (const ch of CHAPTER_META) {
    const storyItems = parseChapterStory(path.join(root, 'docs/story/chapters', ch.doc));
    const srcBoardsDir = path.join(root, 'assets_src', ch.slug, 'boards');
    const srcCustomBoardsDir = path.join(root, 'assets_src', ch.slug, 'custom/boards');
    const srcMonstersDir = path.join(root, 'assets_src', ch.slug, 'monsters');
    const srcCustomMonstersDir = path.join(root, 'assets_src', ch.slug, 'custom/monsters');
    const dstMonstersDir = path.join(root, 'assets/monsters', ch.slug);
    fs.mkdirSync(dstMonstersDir, { recursive: true });

    console.log(`\n=== Building Chapter ${ch.id}: ${ch.name} ===`);
    ch.configs.forEach((cfg, idx) => {
      const rawStory = storyItems[idx];
      const storyItem = { ...rawStory, ...(STORY_OVERRIDES[cfg.id] || {}) };
      const idStr = String(cfg.id).padStart(3, '0');
      const customBoard = path.join(srcCustomBoardsDir, `${idStr}.png`);
      const boardPath = fs.existsSync(customBoard) ? customBoard : path.join(srcBoardsDir, `${idStr}.png`);
      const boardPng = decodePNG(fs.readFileSync(boardPath));
      const { rows, palette } = mergeSimilarColors(boardPng.rgba, boardPng.width, boardPng.height, {
        maxColors: cfg.maxColors,
        minDist: cfg.maxColors <= 3 ? 105 : 86,
        minPixels: 6
      });

      const customMonster = path.join(srcCustomMonstersDir, `${idStr}.png`);
      const monsterSrcPath = fs.existsSync(customMonster) ? customMonster : path.join(srcMonstersDir, `${idStr}.png`);
      const monsterRelPath = `assets/monsters/${ch.slug}/${idStr}.png`;
      fs.copyFileSync(monsterSrcPath, path.join(root, monsterRelPath));

      const occupied = new Set();

      const armorRects = cfg.armor > 0
        ? findSameColorBlocks(rows, cfg.tileSize, cfg.armor, [[3, 3], [2, 3], [3, 2], [2, 2]], occupied)
        : [];
      const armorGroups = armorRects.map((g, gi) => ({
        id: `a${gi + 1}`,
        x: g.x, y: g.y, w: g.w, h: g.h, color: g.color,
        hp: Math.round(g.w * g.h * 1.5)
      }));

      const queueResult = buildQueues(rows, armorGroups, {
        difficulty: cfg.diff,
        rainbowCount: cfg.rainbow
      });
      const totalArchers = queueResult.queues.reduce((sum, q) => sum + q.length, 0);

      // Fair countdown timers: scale dynamically with archer count + depth so player always has a fair tactical path
      const timerRects = cfg.timers > 0
        ? findSameColorBlocks(rows, cfg.tileSize, cfg.timers, [[2, 2]], occupied)
        : [];
      const timerGroups = timerRects.map((g, gi) => {
        const depthBonus = g.y < 10 ? 5 : 0;
        const chBonus = ch.id === 5 ? 10 : 2;
        const baseTimer = Math.max(16, Math.round(totalArchers * 1.2) + depthBonus + chBonus + (cfg.id % 20 === 0 ? 3 : 0));
        return {
          id: `t${gi + 1}`,
          x: g.x, y: g.y, w: g.w, h: g.h, color: g.color,
          timer: baseTimer
        };
      });

      const shields = [];
      if (cfg.shields > 0) {
        const exposed = findExposedCells(rows, occupied);
        for (let i = 0; i < Math.min(cfg.shields, exposed.length); i++) {
          shields.push([exposed[i].x, exposed[i].y, 'E']);
          occupied.add(`${exposed[i].x},${exposed[i].y}`);
        }
      }

      const vines = cfg.vines > 0 ? findInteriorCandidates(rows, cfg.vines, occupied) : [];
      const frozen = cfg.frozen > 0 ? findInteriorCandidates(rows, cfg.frozen, occupied) : [];

      catCounters[storyItem.category] = (catCounters[storyItem.category] || 0) + 1;
      const catCode = `${storyItem.category.slice(0, 3).toUpperCase()}-${String(catCounters[storyItem.category]).padStart(2, '0')}`;
      const isChapterBoss = cfg.id % 20 === 0;

      const levelObj = {
        id: cfg.id,
        chapter: ch.id,
        chapterName: ch.name,
        wave: Math.ceil((idx + 1) / 5),
        waveTier: cfg.tier,
        isPeak: cfg.tier === '峰',
        isChapterBoss,
        isFinaleBoss: cfg.id === 100,
        title: storyItem.title,
        label: `第 ${String(cfg.id).padStart(2, '0')} 关 · ${isChapterBoss ? (cfg.id === 100 ? '最终Boss' : '章末Boss') : (cfg.tier === '峰' ? '精英波峰' : storyItem.collectionName)}`,
        mode: cfg.mode,
        princess: isChapterBoss ? ch.princess : null,
        guardName: storyItem.guardName,
        monsterImage: monsterRelPath,
        collection: {
          category: storyItem.category,
          code: catCode,
          name: storyItem.collectionName
        },
        intro: storyItem.intro,
        story: storyItem.story,
        hint: storyItem.intro,
        dress: DRESS_COLORS[(cfg.id - 1) % DRESS_COLORS.length],
        pixelScale: 1,
        tileSize: cfg.tileSize,
        slots: cfg.slots,
        turns: cfg.turns,
        recalls: cfg.recalls,
        canRotate: true,
        palette,
        rows,
        queues: queueResult.queues,
        armorGroups,
        timerGroups,
        shields,
        vines,
        frozen,
        lockedTiles: cfg.locked,
        fogVisible: cfg.fog,
        counter: cfg.counter,
        guides: buildGuides(cfg)
      };

      allChapterLevels.push(levelObj);
    });
    console.log(`Built ${ch.configs.length} levels for Chapter ${ch.id} (${ch.name}).`);
  }

  // Prepend Prologue (序章 · 王城演武)
  const prologuePng = decodePNG(fs.readFileSync(path.join(root, 'assets_src/ch00/boards/000.png')));
  const prologueBoard = mergeSimilarColors(prologuePng.rgba, prologuePng.width, prologuePng.height, {
    maxColors: 3, minDist: 105, minPixels: 6
  });
  const prologueQ = buildQueues(prologueBoard.rows, [], { difficulty: 'easy', rainbowCount: 0 });
  const prologueLevel = {
    id: 0,
    chapter: 0,
    chapterName: '序章 · 王城启程',
    isPrologue: true,
    wave: 0,
    waveTier: '序',
    isPeak: false,
    title: '王城演武',
    label: '序章 · 核心玩法教学',
    mode: '序章 · 派兵 / 旋转 / 召回',
    princess: null,
    guardName: '蜂蜜史莱姆',
    monsterImage: 'assets/monsters/ch00/000.png',
    collection: { category: 'encounter', code: 'PRO-00', name: '王城演武箭靶' },
    intro: '深渊魔王掳走了五位公主！先在王城演武场熟悉派兵、旋转与召回战法。',
    story: '演武箭靶在你的精准箭雨下应声碎裂！老骑士长欣慰地点头，亲手为你系上见习弓骑士披风。远方的晨露林地已经亮起晨光，营救五位公主的童话远征，就此启程！',
    hint: '按引导熟悉派兵、长按旋转与召回，准备踏上晨露林地！',
    dress: '#f08ea2',
    pixelScale: 1,
    tileSize: 16,
    slots: 3,
    turns: 6,
    recalls: 2,
    canRotate: true,
    palette: prologueBoard.palette,
    rows: prologueBoard.rows,
    queues: prologueQ.queues,
    armorGroups: [],
    timerGroups: [],
    shields: [],
    vines: [],
    frozen: [],
    lockedTiles: [],
    fogVisible: null,
    counter: null,
    guides: [
      { action: 'ack', focus: 'board', text: '【序章·王城演武】深渊魔王掳走了五位公主！点击下方弓手射击底排同色方块，开始演武吧！' },
      { action: 'deploy:0', focus: 'queue:0', text: '点击第 1 列最前方的弓手，登楼自动射击底排同色像素块！' },
      { action: 'turn:any', when: 'no-target-can-rotate', focus: 'board', text: '当前朝向已经射不到同色方块了！长按方块选中，绕中心顺/逆时针拖拽 90° 旋转继续射击！' },
      { action: 'recall:any', when: 'stuck-even-after-rotate', focus: 'wall:stuck', text: '即便旋转也解决不了当前弓手的目标了！点击箭楼上的待命弓手消耗撤退令将其召回！' }
    ]
  };

  const allLevels = [prologueLevel, ...allChapterLevels];
  fs.writeFileSync(path.join(root, 'levels.json'), JSON.stringify(allLevels, null, 2) + '\n', 'utf8');
  console.log(`\nSuccessfully built levels.json with ${allLevels.length} total levels (Prologue + 5 Chapters x 20)!`);
}

main();
