#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Decode 16x16 RGBA PNG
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
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1) + 1;
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      rgba[dst] = raw[rowOff + x * bpp];
      rgba[dst + 1] = raw[rowOff + x * bpp + 1];
      rgba[dst + 2] = raw[rowOff + x * bpp + 2];
      rgba[dst + 3] = bpp === 4 ? raw[rowOff + x * bpp + 3] : 255;
    }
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

function liftBrightRgb([r, g, b]) {
  // Gently lift harsh pitch-black outlines into warm bright village tones & enrich saturation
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

// Parse chapter Markdown story file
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

// Find non-overlapping same-color rectangles (3x3, 2x3, 3x2, 2x2) strictly inside a single tile
function findSameColorBlocks(rows, tileSize, desiredCount, sizes = [[3, 3], [2, 3], [3, 2], [2, 2]], occupied = new Set()) {
  const N = rows.length;
  const results = [];
  for (const [w, h] of sizes) {
    if (results.length >= desiredCount) break;
    for (let y = N - h; y >= 0 && results.length < desiredCount; y--) {
      for (let x = 0; x <= N - w && results.length < desiredCount; x++) {
        // Must stay strictly inside one tile!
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

// Find bottom-most exposed cells for shields / frozen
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

// Find interior cells (with at least 1 neighbor) for frozen blocks
function findFrozenCandidates(rows, count, occupied = new Set()) {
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

// Build balanced 3-column archer queues (ONLY normal color + optional Rainbow 'W' archers!)
function buildQueues(rows, armorGroups, { difficulty = 'normal', rainbowCount = 0, preferredHeadColor = null } = {}) {
  const N = rows.length;
  const groupCellSet = new Set();
  const hpByColor = {};

  armorGroups.forEach((g) => {
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) {
        groupCellSet.add(`${g.x + dx},${g.y + dy}`);
      }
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

  // Detect bottom-exposed colors (sorted by exposure count descending)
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

  // Split each color's HP into archers with clean ammo counts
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

  // Place bottom-exposed colors at heads of columns so player ALWAYS has immediate valid moves
  const headColors = [];
  if (preferredHeadColor && chunksByColor[preferredHeadColor]?.length) {
    headColors.push(preferredHeadColor);
  }
  for (const c of exposedOrder) {
    if (!headColors.includes(c)) headColors.push(c);
  }

  // Col 0 head: primary exposed color (except L2 recall tutorial which puts a non-exposed color at col 0 if requested)
  for (let col = 0; col < 3; col++) {
    const c = headColors[col % headColors.length];
    if (c && chunksByColor[c]?.length) {
      queues[col].push(chunksByColor[c].shift());
    }
  }

  // Distribute remaining archers across the 3 queues (interleaving colors)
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

  // Round-robin into shortest queue
  remaining.forEach((archer, idx) => {
    const col = difficulty === 'hard' ? (idx * 2 + 1) % 3 : idx % 3;
    queues[col].push(archer);
  });

  // Insert Rainbow ('W') wildcard archers (bonus救场 arrows, placed near front/mid)
  for (let i = 0; i < rainbowCount; i++) {
    const col = i % 3;
    const pos = i === 0 ? 0 : Math.min(1, queues[col].length);
    queues[col].splice(pos, 0, { color: 'W', count: 12, type: 'wild' });
  }

  return { queues, exposedOrder, nonExposed };
}

// 4-Wave Difficulty Schedule (5 levels per wave: 松 → 稳 → 进 → 紧 → 峰)
const WAVE_CONFIGS = [
  // Wave 1 (1~5): 入门与森林藤蔓机制，全单格 16x16（冰块留给第4章冰雪章节！）
  { id: 1,  tier: '谷', maxColors: 3, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 晨露启程',   armor: 0, vines: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 2,  tier: '稳', maxColors: 4, tileSize: 16, slots: 2, turns: 5, recalls: 2, diff: 'easy',   mode: '旅途 · 早餐补给',   armor: 0, vines: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 3,  tier: '进', maxColors: 4, tileSize: 16, slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '旅途 · 色彩博弈',   armor: 0, vines: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 4,  tier: '紧', maxColors: 4, tileSize: 16, slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '新机制 · 合并护甲', armor: 2, vines: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 5,  tier: '峰', maxColors: 5, tileSize: 16, slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '第1波峰 · 森林藤蔓', armor: 2, vines: 6, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },

  // Wave 2 (6~10): 方向盾 + 四宫格 + 锁格 + 彩虹弓手
  { id: 6,  tier: '谷', maxColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '新机制 · 方向护盾', armor: 0, vines: 0, shields: 4, timers: 0, locked: [],     fog: null, rainbow: 0, counter: null },
  { id: 7,  tier: '稳', maxColors: 4, tileSize: 8,  slots: 2, turns: 6, recalls: 1, diff: 'normal', mode: '新机制 · 四宫格旋转', armor: 0, vines: 0, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 0, counter: null },
  { id: 8,  tier: '进', maxColors: 4, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '新机制 · 锁定宫格', armor: 1, vines: 0, shields: 0, timers: 0, locked: [0, 3], fog: null, rainbow: 0, counter: null },
  { id: 9,  tier: '紧', maxColors: 5, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '新机制 · 彩虹弓手', armor: 2, vines: 5, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 1, counter: null },
  { id: 10, tier: '峰', maxColors: 5, tileSize: 8,  slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '第2波峰 · 藤蔓锁阵', armor: 2, vines: 5, shields: 0, timers: 0, locked: [1],    fog: 2,    rainbow: 1, counter: null },

  // Wave 3 (11~15): 炸弹大块 + 怪物反制
  { id: 11, tier: '谷', maxColors: 4, tileSize: 8,  slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 森林整备',   armor: 1, vines: 5, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 0, counter: null },
  { id: 12, tier: '稳', maxColors: 4, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '新机制 · 倒计时炸弹', armor: 0, vines: 0, shields: 0, timers: 1, locked: [],     fog: null, rainbow: 0, counter: null },
  { id: 13, tier: '进', maxColors: 5, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '策略 · 彩虹破藤',   armor: 2, vines: 5, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 1, counter: null },
  { id: 14, tier: '紧', maxColors: 5, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '新机制 · 震转反制', armor: 2, vines: 0, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 0, counter: { type: 'autoRotate', thresholds: [0.4, 0.75] } },
  { id: 15, tier: '峰', maxColors: 5, tileSize: 8,  slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '第3波峰 · 封印危局', armor: 2, vines: 0, shields: 0, timers: 1, locked: [2],    fog: null, rainbow: 1, counter: { type: 'sealSlot', thresholds: [0.35, 0.7], sealDuration: 2 } },

  // Wave 4 (16~20): 终段冲刺 + 第1章 Boss 林冠巨怪
  { id: 16, tier: '谷', maxColors: 4, tileSize: 8,  slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 树屋整备',   armor: 2, vines: 5, shields: 0, timers: 0, locked: [],     fog: null, rainbow: 1, counter: null },
  { id: 17, tier: '稳', maxColors: 5, tileSize: 8,  slots: 2, turns: 5, recalls: 1, diff: 'normal', mode: '策略 · 藤蔓锁格',   armor: 2, vines: 5, shields: 0, timers: 0, locked: [0, 2], fog: null, rainbow: 0, counter: null },
  { id: 18, tier: '进', maxColors: 5, tileSize: 8,  slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '策略 · 迷雾拆弹',   armor: 1, vines: 0, shields: 0, timers: 1, locked: [],     fog: 2,    rainbow: 1, counter: null },
  { id: 19, tier: '紧', maxColors: 5, tileSize: 8,  slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '前哨 · 圣树封印',   armor: 2, vines: 0, shields: 4, timers: 0, locked: [3],    fog: null, rainbow: 1, counter: { type: 'autoRotate', thresholds: [0.35, 0.7] } },
  { id: 20, tier: '峰', maxColors: 5, tileSize: 8,  slots: 2, turns: 4, recalls: 1, diff: 'hard',   mode: '第1章 Boss · 林冠决战', armor: 3, vines: 6, shields: 0, timers: 1, locked: [0], fog: null, rainbow: 2, counter: { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 } }
];

const DRESS_COLORS = ['#e97988', '#9983d7', '#7ba9df', '#eeb976', '#db7bad', '#7ec4cf', '#e39477', '#88c999'];

function buildGuides(cfg) {
  const id = cfg.id;
  if (id === 4) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·合并护甲块】带银边大号数字的合并大块是护甲区域，同色箭持续命中归零即可整块击碎！' },
      { action: 'deploy:0', focus: 'queue:0', text: '点击第 1 列弓手开火，体验击碎合并护甲块的爽感！' }
    ];
  }
  if (id === 5) {
    return [
      { action: 'ack', focus: 'board', text: '【森林机制·藤蔓缠绕】被翠绿藤蔓缠住的方块无法直接射中，清除相邻方块即可斩断藤蔓！' }
    ];
  }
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
  if (id === 8) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·锁定宫格】带「锁」标记的宫格无法单格旋转，但可通过外圈旋转框整盘旋转！' }
    ];
  }
  if (id === 9) {
    return [
      { action: 'ack', focus: 'queue:0', text: '【新机制·彩虹弓手】第 1 列的「虹」字彩虹弓手可射击任意暴露颜色的方块，是绝佳的救场王牌！' },
      { action: 'deploy:0', focus: 'queue:0', text: '派出彩虹弓手上楼，体验全色通吃的爽快感！' }
    ];
  }
  if (id === 10) {
    return [
      { action: 'ack', focus: 'queue:0', text: '【第 2 波精英关·队列迷雾】后排弓手被迷雾遮挡，派走前排才会揭晓，请留好箭楼空位！' }
    ];
  }
  if (id === 12) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·倒计时炸弹】带红字倒计时的大块每次派兵或旋转会 -1，归零即引爆失败，务必优先拆除！' }
    ];
  }
  if (id === 14) {
    return [
      { action: 'ack', focus: 'board', text: '【新机制·怪物反制】清除进度达 40% 与 75% 时，守卫怪会发动技能自动震转一个宫格！' }
    ];
  }
  if (id === 15) {
    return [
      { action: 'ack', focus: 'board', text: '【第 3 波精英关·封印箭楼】暗影林蛛达进度阈值时会封印 1 座箭楼 2 回合，留好容错优先拆弹！' }
    ];
  }
  if (id === 20) {
    return [
      { action: 'ack', focus: 'board', text: '【第 1 章最终决战】林冠巨怪交替触发震转与封印！善用彩虹弓手与旋转破局，救出晨露公主！' }
    ];
  }
  return [];
}

function main() {
  const root = path.resolve(__dirname, '..');
  const storyItems = parseChapterStory(path.join(root, 'docs/story/chapters/chapter-01-morning-woods.md'));
  const srcBoardsDir = path.join(root, 'assets_src/ch01/boards');
  const srcCustomBoardsDir = path.join(root, 'assets_src/ch01/custom/boards');
  const srcMonstersDir = path.join(root, 'assets_src/ch01/monsters');
  const srcCustomMonstersDir = path.join(root, 'assets_src/ch01/custom/monsters');
  const dstMonstersDir = path.join(root, 'assets/monsters/ch01');
  fs.mkdirSync(dstMonstersDir, { recursive: true });

  const catCounters = {};
  const levels = WAVE_CONFIGS.map((cfg, idx) => {
    const storyItem = storyItems[idx];
    const idStr = String(cfg.id).padStart(3, '0');
    const customBoard = path.join(srcCustomBoardsDir, `${idStr}.png`);
    const boardPath = fs.existsSync(customBoard) ? customBoard : path.join(srcBoardsDir, `${idStr}.png`);
    const boardPng = decodePNG(fs.readFileSync(boardPath));
    const { rows, palette } = mergeSimilarColors(boardPng.rgba, boardPng.width, boardPng.height, {
      maxColors: cfg.maxColors,
      minDist: cfg.maxColors <= 3 ? 105 : 86,
      minPixels: 6
    });

    // Copy 100% original full-color monster sprite to runtime assets folder (prefer custom override if present)
    const customMonster = path.join(srcCustomMonstersDir, `${idStr}.png`);
    const monsterSrcPath = fs.existsSync(customMonster) ? customMonster : path.join(srcMonstersDir, `${idStr}.png`);
    const monsterRelPath = `assets/monsters/ch01/${idStr}.png`;
    fs.copyFileSync(monsterSrcPath, path.join(root, monsterRelPath));

    const occupied = new Set();

    // 1. Merged Armor Groups (2x2=4, 2x3=6, 3x3=9 cells strictly inside one tile)
    const armorRects = cfg.armor > 0
      ? findSameColorBlocks(rows, cfg.tileSize, cfg.armor, [[3, 3], [2, 3], [3, 2], [2, 2]], occupied)
      : [];
    const armorGroups = armorRects.map((g, gi) => ({
      id: `a${gi + 1}`,
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      color: g.color,
      hp: Math.round(g.w * g.h * 1.5) // e.g. 2x2 -> 6 HP, 2x3 -> 9 HP, 3x3 -> 14 HP
    }));

    // 2. Merged 2x2 Bomb Groups (centered big countdown number!)
    const timerRects = cfg.timers > 0
      ? findSameColorBlocks(rows, cfg.tileSize, cfg.timers, [[2, 2]], occupied)
      : [];
    const timerGroups = timerRects.map((g, gi) => ({
      id: `t${gi + 1}`,
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      color: g.color,
      timer: cfg.id === 20 ? 9 : 8
    }));

    // 3. Direction Shields (on bottom exposed cells, facing E so 1 CW turn exposes S)
    const shields = [];
    if (cfg.shields > 0) {
      const exposed = findExposedCells(rows, occupied);
      for (let i = 0; i < Math.min(cfg.shields, exposed.length); i++) {
        shields.push([exposed[i].x, exposed[i].y, 'E']);
        occupied.add(`${exposed[i].x},${exposed[i].y}`);
      }
    }

    // 4. Chapter 1 themed vines (frozen is reserved for Chapter 4 Frostfire Peaks!)
    const vines = cfg.vines > 0 ? findFrozenCandidates(rows, cfg.vines, occupied) : [];

    // 5. Build balanced queues (normal + rainbow only)
    const queueResult = buildQueues(rows, armorGroups, {
      difficulty: cfg.diff,
      rainbowCount: cfg.rainbow
    });

    catCounters[storyItem.category] = (catCounters[storyItem.category] || 0) + 1;
    const catCode = `${storyItem.category.slice(0, 3).toUpperCase()}-${String(catCounters[storyItem.category]).padStart(2, '0')}`;

    const levelObj = {
      id: cfg.id,
      chapter: 1,
      chapterName: '晨露林地',
      wave: Math.ceil(cfg.id / 5),
      waveTier: cfg.tier,
      isPeak: cfg.tier === '峰',
      title: storyItem.title,
      label: `第 ${String(cfg.id).padStart(2, '0')} 关 · ${cfg.tier === '峰' ? (cfg.id === 20 ? '章末Boss' : '精英波峰') : storyItem.collectionName}`,
      mode: cfg.mode,
      princess: cfg.id === 20 ? '晨露公主' : '林地小公主',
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
      dress: DRESS_COLORS[idx % DRESS_COLORS.length],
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
      frozen: [],
      lockedTiles: cfg.locked,
      fogVisible: cfg.fog,
      counter: cfg.counter,
      guides: buildGuides(cfg)
    };

    console.log(
      `[L${String(cfg.id).padStart(2, '0')} ${cfg.tier}] ${storyItem.title} (${storyItem.collectionName}) | ${Object.keys(palette).length}色 | tile=${cfg.tileSize} | armor=${armorGroups.length} bomb=${timerGroups.length} shield=${shields.length} vines=${vines.length} rainbow=${cfg.rainbow}`
    );
    return levelObj;
  });

  // Prepend Prologue (序章 · 王城演武) to introduce core gameplay!
  const prologuePng = decodePNG(fs.readFileSync(path.join(root, 'assets_src/ch00/boards/000.png')));
  const prologueBoard = mergeSimilarColors(prologuePng.rgba, prologuePng.width, prologuePng.height, {
    maxColors: 3,
    minDist: 105,
    minPixels: 6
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
    princess: '星辉见习公主',
    guardName: '蜂蜜史莱姆',
    monsterImage: 'assets/monsters/ch00/000.png',
    collection: {
      category: 'encounter',
      code: 'PRO-00',
      name: '王城演武箭靶'
    },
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

  const allLevels = [prologueLevel, ...levels];
  fs.writeFileSync(path.join(root, 'levels.json'), JSON.stringify(allLevels, null, 2) + '\n', 'utf8');
  console.log(`\nGenerated levels.json (Prologue + Chapter 1 = ${allLevels.length} levels)!`);
}

main();
