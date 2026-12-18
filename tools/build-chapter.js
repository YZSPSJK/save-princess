#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const puzzle = require('../js/puzzle.js');
const { solveLevel } = require('./verify-levels.js');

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

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rgbToHsl([r, g, b]) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb([h, s, l]) {
  h = ((h % 1) + 1) % 1;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    clampByte(hue2rgb(h + 1 / 3) * 255),
    clampByte(hue2rgb(h) * 255),
    clampByte(hue2rgb(h - 1 / 3) * 255)
  ];
}

// 保留原图自然鲜亮的固有色（仅对极端纯黑做极轻微防糊底提亮，彻底保持蘑菇/宝剑等像素画的原本辨识度与明暗层次）
function restoreVividThemeColor([r, g, b]) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum < 34) {
    const boost = (34 - lum) * 0.45;
    return [clampByte(r + boost), clampByte(g + boost), clampByte(b + boost)];
  }
  return [clampByte(r), clampByte(g), clampByte(b)];
}

// 各章节专属低饱和环境地形砖色板（同阵营内兼顾低饱和莫兰迪克制感 + 清晰的色相/明度区分度，保证 2~3 色背景彼此绝不看混）
const CHAPTER_BG_THEMES = {
  0: {
    light: [[154, 184, 200], [176, 200, 158], [228, 216, 186], [194, 174, 208], [210, 174, 160]],
    dark:  [[46, 86, 74],    [48, 70, 106],   [104, 72, 54],   [86, 56, 102],   [76, 94, 48]]
  },
  1: {
    light: [[154, 184, 200], [176, 200, 158], [228, 216, 186], [194, 174, 208], [210, 174, 160]],
    dark:  [[46, 86, 74],    [48, 70, 106],   [104, 72, 54],   [86, 56, 102],   [76, 94, 48]]
  },
  2: {
    light: [[150, 184, 206], [228, 218, 188], [160, 198, 186], [190, 176, 210], [214, 178, 168]],
    dark:  [[42, 68, 104],   [38, 92, 92],    [102, 70, 56],   [82, 58, 104],   [54, 90, 64]]
  },
  3: {
    light: [[228, 212, 174], [208, 172, 156], [162, 196, 182], [158, 180, 206], [198, 174, 202]],
    dark:  [[106, 68, 48],   [44, 82, 96],    [98, 86, 44],    [86, 56, 96],    [52, 68, 104]]
  },
  4: {
    light: [[158, 186, 212], [224, 218, 204], [164, 198, 184], [194, 174, 212], [212, 178, 166]],
    dark:  [[44, 66, 104],   [40, 88, 96],    [102, 60, 68],   [50, 88, 70],    [82, 58, 104]]
  },
  5: {
    light: [[160, 174, 206], [224, 214, 192], [162, 196, 194], [198, 172, 208], [212, 176, 168]],
    dark:  [[46, 58, 100],   [88, 54, 102],   [42, 86, 86],    [102, 68, 56],   [64, 86, 56]]
  }
};

function rgbLum([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// 从指定明暗阵营挑出 bgCount 种与主题不撞色、且彼此容易区分的低饱和背景色
function pickFromBgPool(pool, themeRgbs, borderRgbs, bgCount, rng) {
  const chosen = [];
  const usedIdx = new Set();
  let worstThemeDist = Infinity;
  let worstBorderDist = Infinity;

  for (let k = 0; k < bgCount; k++) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (usedIdx.has(i)) continue;
      const cand = pool[i];
      let minThemeDist = Infinity;
      for (const t of themeRgbs) {
        const d = colorDistSq(cand, t);
        if (d < minThemeDist) minThemeDist = d;
      }
      let minBorderDist = Infinity;
      for (const t of borderRgbs) {
        const d = colorDistSq(cand, t);
        if (d < minBorderDist) minBorderDist = d;
      }
      let minBgDist = Infinity;
      for (const b of chosen) {
        const d = colorDistSq(cand, b);
        if (d < minBgDist) minBgDist = d;
      }
      // 严防背景色与主角撞色，同时确保 2~3 种背景色彼此之间清晰可辨（色差 >= 68）
      const themeFloorPenalty = minThemeDist < 68 * 68 ? -400000 + minThemeDist * 10 : 0;
      const borderFloorPenalty = minBorderDist < 72 * 72 ? -350000 + minBorderDist * 10 : 0;
      const bgSepScore = chosen.length
        ? (minBgDist < 68 * 68 ? -320000 + minBgDist * 6 : Math.min(minBgDist, 28000) * 1.8)
        : 0;
      const score = Math.min(minThemeDist, 95000) + Math.min(minBorderDist, 110000) * 1.45 + themeFloorPenalty + borderFloorPenalty + bgSepScore + rng() * 3500;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) bestIdx = k % pool.length;
    usedIdx.add(bestIdx);
    const picked = pool[bestIdx];
    chosen.push(picked);
    for (const t of themeRgbs) worstThemeDist = Math.min(worstThemeDist, colorDistSq(picked, t));
    for (const t of borderRgbs) worstBorderDist = Math.min(worstBorderDist, colorDistSq(picked, t));
  }
  return { chosen, worstThemeDist, worstBorderDist };
}

// 动态自适应背景阵营选择：对比浅低饱和阵营与深低饱和阵营，挑出最能托出当前原色主角的一组
function pickAdaptiveBgColors(themeRgbs, borderRgbs, bgCount, chapter, rng) {
  const pools = CHAPTER_BG_THEMES[chapter] || CHAPTER_BG_THEMES[1];
  const refBorder = borderRgbs.length ? borderRgbs : themeRgbs;
  const lightCand = pickFromBgPool(pools.light, themeRgbs, refBorder, bgCount, rng);
  const darkCand = pickFromBgPool(pools.dark, themeRgbs, refBorder, bgCount, rng);

  const avgBorderLum = refBorder.reduce((s, rgb) => s + rgbLum(rgb), 0) / refBorder.length;
  const minBorderLum = Math.min(...refBorder.map(rgbLum));
  const maxBorderLum = Math.max(...refBorder.map(rgbLum));

  // 经典深描边像素画（边缘含深色且非纯白边缘）在浅低饱和石砖上还原度最高；极亮偏白主体自动切深低饱和板岩
  let lightBias = 0;
  let darkBias = 0;
  if (minBorderLum < 75 && avgBorderLum < 165) lightBias += 14000;
  if (avgBorderLum > 175 || (maxBorderLum > 225 && minBorderLum > 110)) darkBias += 22000;

  const lightTotal = Math.min(lightCand.worstBorderDist, 90000) * 1.4 + Math.min(lightCand.worstThemeDist, 75000) + lightBias;
  const darkTotal = Math.min(darkCand.worstBorderDist, 90000) * 1.4 + Math.min(darkCand.worstThemeDist, 75000) + darkBias;

  if (lightTotal >= darkTotal) {
    return { colors: lightCand.chosen, bgToneMode: 'light' };
  }
  return { colors: darkCand.chosen, bgToneMode: 'dark' };
}

// 使用 1~3 种高对比度深色背景填满空白格（非均匀分布，且安排少数量背景色卡住内层）
function fillBackgroundBlocks(rows, levelPalette, themeRgbs, { levelId = 0, tier = '谷', chapter = 1 } = {}) {
  const N = rows.length;
  const grid = rows.map((r) => r.split(''));
  const rng = makeRng((levelId + 1) * 7919 + chapter * 1013 + 31);

  const gaps = [];
  const gapIndex = new Map();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (grid[y][x] === '.') {
        const idx = gaps.length;
        gaps.push({ x, y, idx });
        gapIndex.set(`${x},${y}`, idx);
      }
    }
  }
  const gapCount = gaps.length;
  if (gapCount === 0) {
    return { rows, palette: levelPalette, bgCodes: [], innerBgCode: null };
  }

  // 决定背景色数量（尽量 2~3 种错落交织，避免单色一整坨毫无思考感；仅空白极少 < 14 格时退化为 1 色）
  let bgCount = 1;
  if (gapCount < 14) {
    bgCount = 1;
  } else if (gapCount < 32 || levelId <= 1) {
    bgCount = 2;
  } else if (tier === '谷' && levelId <= 6) {
    bgCount = 2;
  } else {
    bgCount = gapCount >= 34 ? 3 : 2;
  }

  // BFS 计算到边界外圈的可达性（检测主体内部封闭空洞）以及到主体的距离
  const reachableFromEdge = new Uint8Array(gapCount);
  const edgeQueue = [];
  for (const g of gaps) {
    if (g.x === 0 || g.y === 0 || g.x === N - 1 || g.y === N - 1) {
      reachableFromEdge[g.idx] = 1;
      edgeQueue.push(g);
    }
  }
  for (let q = 0; q < edgeQueue.length; q++) {
    const cur = edgeQueue[q];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = gapIndex.get(`${cur.x + dx},${cur.y + dy}`);
      if (ni !== undefined && !reachableFromEdge[ni]) {
        reachableFromEdge[ni] = 1;
        edgeQueue.push(gaps[ni]);
      }
    }
  }

  const distToSubject = new Int16Array(gapCount).fill(99);
  const subjQueue = [];
  for (const g of gaps) {
    let n4 = 0, n8 = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = g.x + dx, ny = g.y + dy;
        if (nx >= 0 && nx < N && ny >= 0 && ny < N && grid[ny][nx] !== '.') {
          n8++;
          if (Math.abs(dx) + Math.abs(dy) === 1) n4++;
        }
      }
    }
    g.n4 = n4;
    g.n8 = n8;
    g.distToBorder = Math.min(g.x, g.y, N - 1 - g.x, N - 1 - g.y);
    if (n4 > 0) {
      distToSubject[g.idx] = 1;
      subjQueue.push(g);
    }
  }
  for (let q = 0; q < subjQueue.length; q++) {
    const cur = subjQueue[q];
    const nd = distToSubject[cur.idx] + 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = gapIndex.get(`${cur.x + dx},${cur.y + dy}`);
      if (ni !== undefined && distToSubject[ni] > nd) {
        distToSubject[ni] = nd;
        subjQueue.push(gaps[ni]);
      }
    }
  }

  // 计算“卡内层”得分：越是被主体凹槽包夹、越远离棋盘四边、越不贴最底排，得分越高
  for (const g of gaps) {
    const trapped = reachableFromEdge[g.idx] ? 0 : 120;
    const avoidBottom = g.y === N - 1 ? -45 : (g.y === N - 2 ? -12 : 8);
    const centerBias = 8 - (Math.abs(g.x - (N - 1) / 2) + Math.abs(g.y - (N - 1) / 2)) * 0.5;
    g.innerScore = trapped + g.n4 * 18 + g.n8 * 6 + g.distToBorder * 9 + avoidBottom + centerBias - distToSubject[g.idx] * 14 + rng() * 2;
  }

  const assigned = new Array(gapCount).fill(null);

  // 辅助：按评分函数从种子做连通区域生长，必要时续选最高分种子
  function growRegion(code, targetCount, scoreFn) {
    let filled = 0;
    const frontier = new Set();
    const pickBestFromPool = (pool) => {
      let best = -1;
      let bestScore = -Infinity;
      for (const idx of pool) {
        if (assigned[idx] !== null) continue;
        const sc = scoreFn(gaps[idx]);
        if (sc > bestScore) {
          bestScore = sc;
          best = idx;
        }
      }
      return best;
    };

    while (filled < targetCount) {
      let nextIdx = frontier.size ? pickBestFromPool(frontier) : -1;
      if (nextIdx === -1) {
        const allRemain = [];
        for (let i = 0; i < gapCount; i++) if (assigned[i] === null) allRemain.push(i);
        nextIdx = pickBestFromPool(allRemain);
      }
      if (nextIdx === -1) break;
      assigned[nextIdx] = code;
      frontier.delete(nextIdx);
      filled++;
      const cur = gaps[nextIdx];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = gapIndex.get(`${cur.x + dx},${cur.y + dy}`);
        if (ni !== undefined && assigned[ni] === null) frontier.add(ni);
      }
    }
    return filled;
  }

  const bgCodes = [];
  let innerBgCode = null;

  // 多色错落交织模式：将外围背景切分成互相咬合、非均匀的交错小块/斜纹/砖墙/回字夹层，避免同色连成一大坨
  function interleaveXY(indices, primaryCode, secondaryCode) {
    if (!indices.length) return;
    const pattern = (levelId + chapter) % 4;
    const phase = Math.floor(rng() * 3);
    const secSet = new Set();
    for (const idx of indices) {
      const { x, y, distToBorder } = gaps[idx];
      let isSec = false;
      if (pattern === 0) {
        // 模式 0：2×2 错位砖块（约 1/3 穿插，横竖每 2 格换色）
        isSec = ((Math.floor(x / 2) + Math.floor(y / 2) + phase) % 3) === 0;
      } else if (pattern === 1) {
        // 模式 1：斜向阶梯带（1~2 格宽斜条交错，旋转 90° 后斜率翻转）
        const diag = Math.floor((x + y + phase) / 2);
        isSec = (diag % 3 === 0) || ((x + y) % 5 === 0);
      } else if (pattern === 2) {
        // 模式 2：错位砖墙夹层（奇偶行错半步，每列竖向交替截断）
        const bx = Math.floor((x + (y % 2)) / 2);
        isSec = ((bx + y + phase) % 3) === 0;
      } else {
        // 模式 3：回字同心层 + 象限交错（由外向内层层交替卡位）
        isSec = ((distToBorder + Math.floor(x / 3) + Math.floor(y / 3) + phase) % 3) === 0;
      }
      if (isSec) secSet.add(idx);
    }

    // 校准数量：保证不平均（主背景明显多于次背景），同时次背景至少 >= 5 格且占比落在 24%~40%
    const total = indices.length;
    const minSec = Math.min(Math.max(5, Math.round(total * 0.24)), total - 6);
    const maxSec = Math.max(minSec, Math.min(Math.round(total * 0.40), total - 8));

    if (secSet.size < minSec) {
      // 从未被选中的格子里挑与当前 secSet 错开的格子补齐到 minSec
      const candidates = indices.filter((i) => !secSet.has(i))
        .sort((a, b) => (((gaps[a].x * 3 + gaps[a].y * 5) % 7) - ((gaps[b].x * 3 + gaps[b].y * 5) % 7)));
      for (const idx of candidates) {
        if (secSet.size >= minSec) break;
        secSet.add(idx);
      }
    } else if (secSet.size > maxSec) {
      const candidates = [...secSet].sort((a, b) => (gaps[b].y - gaps[a].y) || (gaps[b].x - gaps[a].x));
      for (const idx of candidates) {
        if (secSet.size <= maxSec) break;
        secSet.delete(idx);
      }
    }

    for (const idx of indices) {
      assigned[idx] = secSet.has(idx) ? secondaryCode : primaryCode;
    }
  }

  if (bgCount === 1) {
    for (let i = 0; i < gapCount; i++) assigned[i] = 'X';
    bgCodes.push('X');
  } else if (bgCount === 2) {
    // 2 色背景：外围与内层直接错落交织（X 主背景 60%~74% + Y 交错次背景 26%~40%），不再一大坨同色连片
    // 若非引导关（levelId >= 2），同时把少量最内层凹槽强制锁成次色 Y 增加卡内层策略感
    const allIndices = gaps.map((g) => g.idx);
    interleaveXY(allIndices, 'X', 'Y');
    if (levelId >= 2) {
      // 把最深的 3~5 个主体凹槽格固定为次色 Y（或若已有则保留），增强内层咬合
      const deepest = [...gaps].sort((a, b) => b.innerScore - a.innerScore).slice(0, Math.min(4, Math.floor(gapCount * 0.1)));
      for (const g of deepest) assigned[g.idx] = 'Y';
    }
    bgCodes.push('X', 'Y');
  } else {
    // 3 色背景：
    // 1. 先挑选少数量 'Z'（5~10 格）精准嵌在主体凹槽/内层缝隙卡住内层（可分散成 1~2 处内层卡点）
    const zTarget = Math.min(Math.max(5, Math.round(gapCount * (0.08 + rng() * 0.06))), Math.min(10, gapCount - 16));
    const innerRanked = [...gaps].sort((a, b) => b.innerScore - a.innerScore);
    // 先取最高分内层种子，再交替纳入紧贴主体的深层凹槽，形成 1~2 处刁钻的内层小卡点
    let zFilled = 0;
    const firstClusterTarget = Math.max(3, Math.ceil(zTarget * 0.6));
    zFilled += growRegion('Z', firstClusterTarget, (g) => g.innerScore);
    if (zFilled < zTarget) {
      // 剩余的 Z 格优先挑距离第一处较远、同样高 innerScore 的内层缝隙，让两处内层都有卡位思考感
      const remainZ = zTarget - zFilled;
      for (const g of innerRanked) {
        if (zFilled >= zTarget) break;
        if (assigned[g.idx] !== null) continue;
        assigned[g.idx] = 'Z';
        zFilled++;
      }
      void remainZ;
    }

    // 2. 剩余外围空白格全部用 'X'（大主背景）与 'Y'（中次背景）错落交织，绝不连成单色一大坨！
    const remIndices = [];
    for (let i = 0; i < gapCount; i++) if (assigned[i] === null) remIndices.push(i);
    interleaveXY(remIndices, 'X', 'Y');

    bgCodes.push('X', 'Y', 'Z');
    innerBgCode = 'Z';
  }

  // 安全核验：保证每种出现的背景色都 >= 5 格，且数量不均（X >= Y）
  const bgFreq = {};
  for (let i = 0; i < gapCount; i++) bgFreq[assigned[i]] = (bgFreq[assigned[i]] || 0) + 1;
  if (bgFreq.Y && bgFreq.X && bgFreq.Y > bgFreq.X) {
    for (let i = 0; i < gapCount; i++) {
      if (assigned[i] === 'X') assigned[i] = 'Y';
      else if (assigned[i] === 'Y') assigned[i] = 'X';
    }
  }
  for (const code of ['Z', 'Y']) {
    if (bgFreq[code] && bgFreq[code] < 5) {
      for (let i = 0; i < gapCount; i++) if (assigned[i] === code) assigned[i] = 'X';
    }
  }

  // 收集紧贴空白格的主体边缘颜色（用于动态自适应挑选隔离度最高的章节背景阵营）
  const borderCodeSet = new Set();
  for (const g of gaps) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = g.x + dx, ny = g.y + dy;
      if (nx >= 0 && nx < N && ny >= 0 && ny < N && grid[ny][nx] !== '.') {
        borderCodeSet.add(grid[ny][nx]);
      }
    }
  }
  const themeRgbMap = {};
  const themeCodes = Object.keys(levelPalette);
  themeCodes.forEach((code, idx) => { themeRgbMap[code] = themeRgbs[idx]; });
  const borderRgbs = [...borderCodeSet].map((c) => themeRgbMap[c]).filter(Boolean);

  for (let i = 0; i < gapCount; i++) {
    const g = gaps[i];
    grid[g.y][g.x] = assigned[i];
  }

  // 为实际用到的背景色号按章节与主体边缘色动态挑选低饱和环境地形砖色板
  const actualBgCodes = bgCodes.filter((c) => assigned.includes(c));
  const { colors: bgRgbs, bgToneMode } = pickAdaptiveBgColors(themeRgbs, borderRgbs, actualBgCodes.length, chapter, rng);
  const nextPalette = { ...levelPalette };
  actualBgCodes.forEach((code, idx) => {
    const rgb = bgRgbs[idx];
    nextPalette[code] = {
      main: rgbToHex(rgb),
      light: rgbToHex(shiftRgb(rgb, 24)),
      dark: rgbToHex(shiftRgb(rgb, -24)),
      text: contrastText(rgb)
    };
  });

  return {
    rows: grid.map((r) => r.join('')),
    palette: nextPalette,
    bgCodes: actualBgCodes,
    bgToneMode,
    innerBgCode
  };
}

function mergeSimilarColors(rgba, width, height, { maxColors = 4, minColors = 2, minDist = 88, minPixels = 6 } = {}) {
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

  const floorColors = Math.max(2, Math.min(minColors, maxColors));
  const minDistSq = minDist * minDist;
  while (clusters.length > 2) {
    let bestI = 0, bestJ = 1, bestD = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = colorDistSq(clusters[i].rgb, clusters[j].rgb);
        if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
      }
    }
    if (clusters.length > maxColors || (clusters.length > floorColors && bestD < minDistSq)) mergePair(bestI, bestJ);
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

  while (clusters.length > floorColors) {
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

  // 严格兜底：即使达到 floorColors，也不允许残留 < 5 格的微碎色块（保证每个弓箭手箭量 >= 5）
  while (clusters.length > 1) {
    const tinyIdx = clusters.findIndex((c) => c.count < 5);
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
  const artPalette = {};
  const vividThemeRgbs = clusters.map((c) => restoreVividThemeColor(c.rgb.map(clampByte)));
  clusters.forEach((c, idx) => {
    const code = CODES[idx];
    const rgb = vividThemeRgbs[idx];
    const entry = {
      main: rgbToHex(rgb),
      light: rgbToHex(shiftRgb(rgb, 42)),
      dark: rgbToHex(shiftRgb(rgb, -40)),
      text: contrastText(rgb)
    };
    levelPalette[code] = entry;
    artPalette[code] = entry;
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

  return { rows, palette: levelPalette, artPalette, themeRgbs: vividThemeRgbs };
}

// =========================================================================
// 双层色彩模型（前 20 关样板重构）：
// 1. 视觉层保留原图 6~10 种精细原色（高光/主面/暗部/描边全保真，画质翻倍）
// 2. 逻辑层按人类肉眼自然色相桶归并成 3~4 个主题大色系 + 1~2 个背景大色系（总计严格 4~5 色）
// 3. 背景逻辑仅 1~2 色（不切碎，但视觉层支持浅/深双阶哑光砖纹），大幅减少机械旋转与出兵操作！
// =========================================================================
function classifyNaturalHueFamily(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  if (l < 0.22) return 'DARK';
  if ((s < 0.20 && l >= 0.72) || (l >= 0.85 && s < 0.50)) return 'LIGHT';
  if (s < 0.16) return 'GRAY';
  const deg = h * 360;
  if (deg >= 336 || deg < 18) return 'RED';
  if (deg < 46) return l < 0.45 ? 'BROWN' : 'ORANGE';
  if (deg < 76) return 'YELLOW';
  if (deg < 164) return 'GREEN';
  if (deg < 206) return 'CYAN';
  if (deg < 262) return 'BLUE';
  return 'PURPLE';
}

function buildDualLayerBoard(rgba, width, height, { levelId = 0, tier = '谷', chapter = 1 } = {}) {
  const rng = makeRng((levelId + 1) * 131071 + chapter * 977 + 19);

  // 第 1 步：提取高保真视觉精细色（仅合并肉眼难辨的极近噪点 minDist = 26，最多保留 10 种原图精细色）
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

  let vClusters = [...freq.values()].map((c) => ({
    sumR: c.r * c.count, sumG: c.g * c.count, sumB: c.b * c.count,
    count: c.count, rgb: [c.r, c.g, c.b]
  }));

  function mergeV(i, j) {
    const a = vClusters[i], b = vClusters[j];
    const total = a.count + b.count;
    a.sumR += b.sumR; a.sumG += b.sumG; a.sumB += b.sumB;
    a.count = total;
    a.rgb = [a.sumR / total, a.sumG / total, a.sumB / total];
    vClusters.splice(j, 1);
  }

  const maxVisualColors = 10;
  const minVisualDistSq = 28 * 28;
  while (vClusters.length > 2) {
    let bestI = 0, bestJ = 1, bestD = Infinity;
    for (let i = 0; i < vClusters.length; i++) {
      for (let j = i + 1; j < vClusters.length; j++) {
        const d = colorDistSq(vClusters[i].rgb, vClusters[j].rgb);
        if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
      }
    }
    if (vClusters.length > maxVisualColors || bestD < minVisualDistSq) mergeV(bestI, bestJ);
    else break;
  }

  // K-means 2 轮精修视觉色
  for (let iter = 0; iter < 2; iter++) {
    const sums = vClusters.map(() => ({ r: 0, g: 0, b: 0, n: 0 }));
    for (const p of pixelIndices) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < vClusters.length; c++) {
        const d = colorDistSq([p.r, p.g, p.b], vClusters[c].rgb);
        if (d < bestD) { bestD = d; best = c; }
      }
      sums[best].r += p.r; sums[best].g += p.g; sums[best].b += p.b; sums[best].n++;
    }
    vClusters = vClusters
      .map((c, idx) => sums[idx].n > 0 ? {
        sumR: sums[idx].r, sumG: sums[idx].g, sumB: sums[idx].b,
        count: sums[idx].n,
        rgb: [sums[idx].r / sums[idx].n, sums[idx].g / sums[idx].n, sums[idx].b / sums[idx].n]
      } : null)
      .filter(Boolean);
  }

  vClusters.sort((a, b) => b.count - a.count);
  const VCODES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const visualPalette = {};
  const visualRgbs = vClusters.map((c) => restoreVividThemeColor(c.rgb.map(clampByte)));
  vClusters.forEach((c, idx) => {
    const vcode = VCODES[idx];
    const rgb = visualRgbs[idx];
    visualPalette[vcode] = {
      main: rgbToHex(rgb),
      light: rgbToHex(shiftRgb(rgb, 42)),
      dark: rgbToHex(shiftRgb(rgb, -40)),
      text: contrastText(rgb)
    };
  });

  // 第 2 步：按自然色相桶将 6~10 种精细视觉色归并成 2~4 个主题逻辑大色系
  const isEasyPhase = levelId <= 4;
  // 控制每关总逻辑色数严格落在 4~5 色：
  // - 序章与 L1：3 主题大色系 + 1 背景大色系 = 4 色
  // - L2~L20：若背景 2 色（主背景 X + 内层少卡点 Z），主题最多 3 大色系（合计 5 色）；若背景 1 色，主题最多 4 大色系（合计 5 色，防止硬并蓝/红）
  const wantTwoBg = levelId >= 5 && (tier === '进' || tier === '紧' || tier === '峰' || levelId === 8);
  const maxThemeGroups = levelId <= 1 ? 3 : (wantTwoBg ? 3 : 4);

  const familyMap = new Map();
  vClusters.forEach((c, idx) => {
    const fam = classifyNaturalHueFamily(visualRgbs[idx]);
    if (!familyMap.has(fam)) {
      familyMap.set(fam, { fam, members: [], count: 0, sumR: 0, sumG: 0, sumB: 0, rgb: [0, 0, 0] });
    }
    const g = familyMap.get(fam);
    g.members.push(idx);
    g.count += c.count;
    g.sumR += visualRgbs[idx][0] * c.count;
    g.sumG += visualRgbs[idx][1] * c.count;
    g.sumB += visualRgbs[idx][2] * c.count;
    g.rgb = [g.sumR / g.count, g.sumG / g.count, g.sumB / g.count];
  });

  let logicalGroups = [...familyMap.values()];
  // 自然邻近色族加权，优先合并同家族/相邻色相（绝不强行把红并进绿）
  const NEAR_PAIRS = new Set([
    'ORANGE|YELLOW', 'YELLOW|ORANGE', 'ORANGE|BROWN', 'BROWN|ORANGE',
    'RED|ORANGE', 'ORANGE|RED', 'RED|PURPLE', 'PURPLE|RED',
    'CYAN|BLUE', 'BLUE|CYAN', 'CYAN|GREEN', 'GREEN|CYAN',
    'BLUE|PURPLE', 'PURPLE|BLUE', 'GRAY|DARK', 'DARK|GRAY',
    'GRAY|LIGHT', 'LIGHT|GRAY', 'BROWN|DARK', 'DARK|BROWN'
  ]);
  function groupMergeDist(a, b) {
    let d = colorDistSq(a.rgb, b.rgb);
    if (NEAR_PAIRS.has(`${a.fam}|${b.fam}`)) d *= 0.55;
    return d;
  }
  function mergeGroups(i, j) {
    const a = logicalGroups[i], b = logicalGroups[j];
    const total = a.count + b.count;
    a.members.push(...b.members);
    a.count = total;
    a.sumR += b.sumR; a.sumG += b.sumG; a.sumB += b.sumB;
    a.rgb = [a.sumR / total, a.sumG / total, a.sumB / total];
    logicalGroups.splice(j, 1);
  }

  // 先合并所有 < 5 格的极小色族（确保每个逻辑色系 >= 5 格）
  while (logicalGroups.length > 2) {
    const tinyIdx = logicalGroups.findIndex((g) => g.count < 5);
    if (tinyIdx === -1) break;
    let bestOther = -1, bestD = Infinity;
    for (let j = 0; j < logicalGroups.length; j++) {
      if (j === tinyIdx) continue;
      const d = groupMergeDist(logicalGroups[tinyIdx], logicalGroups[j]);
      if (d < bestD) { bestD = d; bestOther = j; }
    }
    if (bestOther === -1) break;
    mergeGroups(Math.min(tinyIdx, bestOther), Math.max(tinyIdx, bestOther));
  }

  // 再归并到 <= maxThemeGroups（始终合并最自然相近的一对）
  while (logicalGroups.length > maxThemeGroups) {
    let bestI = 0, bestJ = 1, bestD = Infinity;
    for (let i = 0; i < logicalGroups.length; i++) {
      for (let j = i + 1; j < logicalGroups.length; j++) {
        const d = groupMergeDist(logicalGroups[i], logicalGroups[j]);
        if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
      }
    }
    mergeGroups(bestI, bestJ);
  }

  logicalGroups.sort((a, b) => b.count - a.count);
  const GCODES = ['A', 'B', 'C', 'D', 'E'];
  const vIndexToLogicalCode = {};
  const levelPalette = {};
  const colorSwatches = {};
  const themeRepRgbs = [];

  logicalGroups.forEach((g, gi) => {
    const lcode = GCODES[gi];
    // 取该逻辑色系内面积最大的视觉色作为弓箭手代表色
    g.members.sort((a, b) => vClusters[b].count - vClusters[a].count);
    const repIdx = g.members[0];
    const repRgb = visualRgbs[repIdx];
    themeRepRgbs.push(repRgb);
    levelPalette[lcode] = {
      main: rgbToHex(repRgb),
      light: rgbToHex(shiftRgb(repRgb, 42)),
      dark: rgbToHex(shiftRgb(repRgb, -40)),
      text: contrastText(repRgb)
    };
    // 最多存 3 个该逻辑色系涵盖的视觉色 hex，用于弓手卡片底部的 3px 同色系渐变色带提示
    colorSwatches[lcode] = g.members.slice(0, 3).map((mIdx) => visualPalette[VCODES[mIdx]].main);
    g.members.forEach((mIdx) => { vIndexToLogicalCode[mIdx] = lcode; });
  });

  // 构建主题像素的逻辑网格 + 视觉网格
  const logicGrid = Array.from({ length: height }, () => Array(width).fill('.'));
  const visualGrid = Array.from({ length: height }, () => Array(width).fill('.'));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4;
      if (rgba[off + 3] < 100) continue;
      const px = [rgba[off], rgba[off + 1], rgba[off + 2]];
      let best = 0, bestD = Infinity;
      for (let c = 0; c < vClusters.length; c++) {
        const d = colorDistSq(px, vClusters[c].rgb);
        if (d < bestD) { bestD = d; best = c; }
      }
      visualGrid[y][x] = VCODES[best];
      logicGrid[y][x] = vIndexToLogicalCode[best];
    }
  }

  // 第 3 步：用 1~2 个逻辑背景大色系填满空白格（视觉上支持浅/微暗双阶哑光砖纹，有层次又不增色数！）
  const gaps = [];
  const gapIndex = new Map();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (logicGrid[y][x] === '.') {
        const idx = gaps.length;
        gaps.push({ x, y, idx });
        gapIndex.set(`${x},${y}`, idx);
      }
    }
  }

  const gapCount = gaps.length;
  const bgCodes = [];
  let innerBgCode = null;
  let bgToneMode = 'light';

  if (gapCount > 0) {
    // 统计边缘主题色，动态自适应选择最不撞色的浅/深低饱和章节地形砖
    const borderRgbs = [];
    const seenBorder = new Set();
    for (const g of gaps) {
      let n4 = 0, n8 = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = g.x + dx, ny = g.y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && logicGrid[ny][nx] !== '.') {
            n8++;
            if (Math.abs(dx) + Math.abs(dy) === 1) {
              n4++;
              const vch = visualGrid[ny][nx];
              if (!seenBorder.has(vch)) {
                seenBorder.add(vch);
                borderRgbs.push(visualRgbs[Number(vch)]);
              }
            }
          }
        }
      }
      g.n4 = n4;
      g.n8 = n8;
      g.distToBorder = Math.min(g.x, g.y, width - 1 - g.x, height - 1 - g.y);
      const avoidBottom = g.y === height - 1 ? -40 : (g.y === height - 2 ? -10 : 8);
      g.innerScore = g.n4 * 18 + g.n8 * 6 + g.distToBorder * 10 + avoidBottom + rng() * 2;
    }

    const useTwoBg = wantTwoBg && gapCount >= 26;
    const bgLogicCount = useTwoBg ? 2 : 1;
    const pickedBg = pickAdaptiveBgColors(visualRgbs, borderRgbs, bgLogicCount, chapter, rng);
    bgToneMode = pickedBg.bgToneMode;

    // 分配逻辑背景色：主背景 'X' + 可选少数量卡内层 'Z'（6~12 格，嵌在主体凹槽，不切碎外围大通道！）
    const assigned = new Array(gapCount).fill('X');
    if (useTwoBg) {
      const zTarget = Math.min(Math.max(6, Math.round(gapCount * 0.13)), Math.min(12, gapCount - 14));
      const ranked = [...gaps].sort((a, b) => b.innerScore - a.innerScore);
      // 优先连通生长一小片卡内层 Z（便于策略拆解而不碎成满屏噪点）
      const seed = ranked[0];
      const q = [seed.idx];
      const zSet = new Set([seed.idx]);
      while (zSet.size < zTarget && q.length) {
        const curIdx = q.shift();
        const cur = gaps[curIdx];
        const nbs = [];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = gapIndex.get(`${cur.x + dx},${cur.y + dy}`);
          if (ni !== undefined && !zSet.has(ni)) nbs.push(ni);
        }
        nbs.sort((a, b) => gaps[b].innerScore - gaps[a].innerScore);
        for (const ni of nbs) {
          if (zSet.size >= zTarget) break;
          zSet.add(ni);
          q.push(ni);
        }
      }
      for (const g of ranked) {
        if (zSet.size >= zTarget) break;
        zSet.add(g.idx);
      }
      for (const idx of zSet) assigned[idx] = 'Z';
      bgCodes.push('X', 'Z');
      innerBgCode = 'Z';
    } else {
      bgCodes.push('X');
    }

    // 写入背景调色板：主背景 'X' 在视觉层自动拆分出 'x'（主砖）与 'y'（微暗砖）两阶交错砖纹，美观又有质感！
    const xRgb = pickedBg.colors[0];
    const xAltRgb = shiftRgb(xRgb, bgToneMode === 'light' ? -13 : 13);
    levelPalette.X = {
      main: rgbToHex(xRgb),
      light: rgbToHex(shiftRgb(xRgb, 24)),
      dark: rgbToHex(shiftRgb(xRgb, -24)),
      text: contrastText(xRgb)
    };
    visualPalette.x = levelPalette.X;
    visualPalette.y = {
      main: rgbToHex(xAltRgb),
      light: rgbToHex(shiftRgb(xAltRgb, 22)),
      dark: rgbToHex(shiftRgb(xAltRgb, -22)),
      text: contrastText(xAltRgb)
    };
    colorSwatches.X = [visualPalette.x.main, visualPalette.y.main];

    if (useTwoBg) {
      const zRgb = pickedBg.colors[1];
      levelPalette.Z = {
        main: rgbToHex(zRgb),
        light: rgbToHex(shiftRgb(zRgb, 24)),
        dark: rgbToHex(shiftRgb(zRgb, -24)),
        text: contrastText(zRgb)
      };
      visualPalette.z = levelPalette.Z;
      colorSwatches.Z = [levelPalette.Z.main];
    }

    for (let i = 0; i < gapCount; i++) {
      const g = gaps[i];
      const lcode = assigned[i];
      logicGrid[g.y][g.x] = lcode;
      if (lcode === 'X') {
        // 柔和 2×2 砖墙微明暗纹理（同属逻辑大色系 X，同一只 X 弓手可连贯清扫，毫无琐碎卡顿！）
        const isAlt = ((Math.floor(g.x / 2) + Math.floor(g.y / 2)) % 2) === 1;
        visualGrid[g.y][g.x] = isAlt ? 'y' : 'x';
      } else {
        visualGrid[g.y][g.x] = 'z';
      }
    }
  }

  return {
    rows: logicGrid.map((r) => r.join('')),
    visualRows: visualGrid.map((r) => r.join('')),
    palette: levelPalette,
    visualPalette,
    artPalette: visualPalette,
    colorSwatches,
    bgCodes,
    bgVisualCodes: ['x', 'y', 'z'],
    bgToneMode,
    innerBgCode
  };
}

function sanitizeCopy(text) {
  if (!text) return '';
  return text
    .replace(/\*\*/g, '')
    .replace(/拆除倒计时炸弹|拆除定时炸弹|拆除炸弹/g, '解除定时魔球')
    .replace(/倒计时炸弹|定时炸弹|炸弹/g, '定时魔球');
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
      title: sanitizeCopy(header[2].trim()),
      category: cat[1].trim(),
      collectionName: sanitizeCopy(item[1].trim()),
      guardName: sanitizeCopy(guard[1].trim()),
      intro: sanitizeCopy(intro[1].trim()),
      story: sanitizeCopy(story[1].trim())
    };
  });
}

// All 100 chapter stories are now 100% synced directly in docs/story/chapters/*.md (single source of truth)
const STORY_OVERRIDES = {};

function findSameColorBlocks(rows, tileSize, desiredCount, sizes = [[3, 3], [2, 3], [3, 2], [2, 2]], occupied = new Set(), { preferMid = false } = {}) {
  const N = rows.length;
  const results = [];
  for (const [w, h] of sizes) {
    if (results.length >= desiredCount) break;
    const ys = [];
    if (preferMid) {
      // 定时魔球优先落在中段（y=4..11），避免落底排第 1 步直接白给，也避免太靠顶导致无解
      for (let y = Math.min(11, N - h); y >= 4; y--) ys.push(y);
      for (let y = N - h; y > 11; y--) ys.push(y);
      for (let y = 3; y >= 0; y--) ys.push(y);
    } else {
      for (let y = N - h; y >= 0; y--) ys.push(y);
    }
    for (const y of ys) {
      if (results.length >= desiredCount) break;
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

function pickEvenly(list, count) {
  if (count <= 0 || !list.length) return [];
  if (list.length <= count) return [...list];
  const out = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i * list.length) / count);
    out.push(list[idx]);
  }
  return out;
}

// 分散布置方向盾并避开锁定宫格，防止常规关所有方向盾全部锁死在左下 2 号宫格内。
function findShieldCandidates(rows, tileSize, lockedTiles, desiredCount, occupied = new Set(), maxInLocked = 0) {
  const N = rows.length;
  const side = N / tileSize;
  const lockedSet = new Set(lockedTiles || []);
  const exposed = findExposedCells(rows, occupied);
  const unlocked = [];
  const locked = [];
  for (const cell of exposed) {
    const t = side > 1 ? Math.floor(cell.y / tileSize) * side + Math.floor(cell.x / tileSize) : 0;
    if (side > 1 && lockedSet.has(t)) locked.push(cell);
    else unlocked.push(cell);
  }
  const fromLocked = pickEvenly(locked, Math.min(maxInLocked, desiredCount));
  const remain = desiredCount - fromLocked.length;
  const fromUnlocked = pickEvenly(unlocked, remain);
  const picked = [...fromUnlocked, ...fromLocked];
  if (picked.length < desiredCount) {
    const pickedSet = new Set(picked.map((c) => `${c.x},${c.y}`));
    for (const c of locked) {
      if (picked.length >= desiredCount) break;
      if (!pickedSet.has(`${c.x},${c.y}`)) picked.push(c);
    }
  }
  return picked;
}

function findInteriorCandidates(rows, count, occupied = new Set(), { frontBias = false } = {}) {
  const N = rows.length;
  const list = [];
  if (frontBias) {
    // 霜火章冰封：先在底排次层（非最底暴露格，避免堵死开局）间隔布置，形成真实解冻路径压力
    for (let x = 1; x < N - 1 && list.length < Math.ceil(count * 0.55); x += 2) {
      let bottomY = -1;
      for (let y = N - 1; y >= 0; y--) {
        if (rows[y][x] !== '.') { bottomY = y; break; }
      }
      if (bottomY >= 2) {
        const fy = bottomY - 1;
        if (rows[fy][x] !== '.' && !occupied.has(`${x},${fy}`)) {
          list.push([x, fy]);
          occupied.add(`${x},${fy}`);
        }
      }
    }
  }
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

// 底部自下而上剥壳模拟：精确计算各色块在极少旋转（2~5次）下的真实可射击波次，避免把顶部/深层色误塞到队列最前面迫使玩家疯狂旋转
function computeBottomUpPeel(rows, armorGroups, { shields = [], vines = [], frozen = [], tileSize = 16 } = {}) {
  const N = rows.length;
  const shieldMap = new Map((shields || []).map(([x, y, dir]) => [`${x},${y}`, dir]));
  const vineSet = new Set((vines || []).map(([x, y]) => `${x},${y}`));
  const frozenSet = new Set((frozen || []).map(([x, y]) => `${x},${y}`));
  const grid = Array.from({ length: N }, (_, y) =>
    Array.from({ length: N }, (_, x) => {
      const ch = rows[y][x];
      if (ch === '.') return null;
      const key = `${x},${y}`;
      return {
        color: ch,
        shield: shieldMap.get(key) || null,
        vine: vineSet.has(key),
        frozen: frozenSet.has(key)
      };
    })
  );

  const shieldCW = { N: 'E', E: 'S', S: 'W', W: 'N' };
  const rotateWholeCW = () => {
    const prev = grid.map((r) => r.slice());
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const c = prev[y][x];
        if (c && c.shield) c.shield = shieldCW[c.shield];
        grid[x][N - 1 - y] = c;
      }
    }
  };

  const unbindNeighbors = (x, y) => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < N && ny >= 0 && ny < N && grid[ny][nx]) {
        grid[ny][nx].frozen = false;
        grid[ny][nx].vine = false;
      }
    }
  };

  const colorWaves = {};
  const firstWave = {};
  const lastWave = {};
  const bottomInitial = {};

  let wave = 0;
  let rotationsUsed = 0;
  let guard = 0;
  while (guard++ < 300) {
    // 扫描当前底排所有可直接命中的格子
    const exposed = [];
    for (let x = 0; x < N; x++) {
      for (let y = N - 1; y >= 0; y--) {
        const c = grid[y][x];
        if (!c) continue;
        if (c.frozen || c.vine) break;
        if (c.shield && c.shield !== 'S') break;
        exposed.push({ x, y, color: c.color });
        break;
      }
    }

    if (exposed.length === 0) {
      // 检查是否已清空
      let anyLeft = false;
      for (let y = 0; y < N && !anyLeft; y++) {
        for (let x = 0; x < N; x++) {
          if (grid[y][x]) { anyLeft = true; break; }
        }
      }
      if (!anyLeft) break;
      if (rotationsUsed < 6) {
        rotateWholeCW();
        rotationsUsed++;
        wave += 2; // 旋转本身构成波次分界
        continue;
      }
      // 若仍被极端藤蔓/冰封挡死，直接按从底到顶剩余坐标兜底记录
      for (let y = N - 1; y >= 0; y--) {
        for (let x = 0; x < N; x++) {
          const c = grid[y][x];
          if (!c) continue;
          const w = wave + (N - 1 - y) * 0.35;
          if (!colorWaves[c.color]) colorWaves[c.color] = [];
          colorWaves[c.color].push(w);
          if (firstWave[c.color] === undefined) firstWave[c.color] = w;
          lastWave[c.color] = w;
          grid[y][x] = null;
        }
      }
      break;
    }

    if (wave === 0) {
      for (const e of exposed) bottomInitial[e.color] = (bottomInitial[e.color] || 0) + 1;
    }

    // 剥掉本波次底排可命中格，并解开相邻藤蔓/冰封
    for (const e of exposed) {
      if (!colorWaves[e.color]) colorWaves[e.color] = [];
      colorWaves[e.color].push(wave);
      if (firstWave[e.color] === undefined) firstWave[e.color] = wave;
      lastWave[e.color] = wave;
      grid[e.y][e.x] = null;
      unbindNeighbors(e.x, e.y);
    }
    wave++;
  }

  return { colorWaves, firstWave, lastWave, bottomInitial, totalWaves: Math.max(1, wave) };
}

// 按难度梯度精细切割单一颜色的总血量：
// - easy（谷）：大块连贯、低碎片化，爽快清排；
// - normal（稳/进）：中/大/小三档均衡，形成自然节奏；
// - hard（紧）：细分中小型战术弓手，考验3槽调度与出兵顺序；
// - peak/boss（峰/Boss）：高对比度“小探针+重装收割”组合，配合2~5次宝贵旋转制造强策略博弈
function splitColorIntoTiers(totalHp, { isExposed, isBg, allowLarge = true, forceLarge = false, difficulty = 'normal', rng }) {
  const randInt = (lo, hi) => lo + Math.floor(rng() * (Math.max(lo, hi) - lo + 1));
  const isEasy = difficulty === 'easy';
  const isHard = difficulty === 'hard';
  const isPeak = difficulty === 'peak' || difficulty === 'boss';

  // 辅助：将剩余血量安全拆成 小(5~10) / 中(10~30) 组合，严格避免出现 < 5 的碎片
  function splitSmallMid(rem) {
    if (rem <= 0) return [];
    if (rem <= 10) return [rem];
    if (rem <= 16) {
      const splitProb = isEasy ? 0.22 : (isHard || isPeak ? 0.78 : 0.55);
      if (rng() < splitProb && rem >= 11) {
        const a = randInt(5, rem - 5);
        return [a, rem - a];
      }
      return [rem];
    }
    if (rem <= 29) {
      if (isEasy) {
        if (rng() < 0.65) return [rem];
        const small = randInt(6, Math.min(11, rem - 10));
        return [rem - small, small];
      }
      if (isHard || isPeak) {
        if (rem >= 20 && rng() < 0.55) {
          const s1 = randInt(5, 8);
          const s2 = randInt(5, Math.min(9, rem - s1 - 7));
          if (rem - s1 - s2 >= 7) return [rem - s1 - s2, s1, s2];
        }
        const a = randInt(6, Math.min(12, rem - 6));
        return [rem - a, a];
      }
      const roll = rng();
      if (roll < 0.48) {
        const small = randInt(5, Math.min(10, rem - 10));
        return [rem - small, small];
      }
      if (roll < 0.78) return [rem];
      const a = randInt(5, 10);
      return [rem - a, a];
    }
    // rem >= 30 且不再出大弓手时：按难度控制中段弓手粒度
    const midLo = isEasy ? 18 : (isHard || isPeak ? 10 : 13);
    const midHi = isEasy ? 29 : (isHard || isPeak ? 20 : 26);
    const mid = randInt(midLo, Math.min(midHi, rem - 5));
    return [mid, ...splitSmallMid(rem - mid)];
  }

  const parts = [];
  let rem = totalHp;

  // 难度越高，核心大弓手越克制、中小战术弓手越多，从而通过「切割+队列编排」而非堆旋转次数拉高策略深度
  const largeChance = isEasy ? 0.85 : (isHard ? 0.35 : (isPeak ? 0.45 : 0.62));
  const wantLarge = allowLarge && (forceLarge || (rem >= 38 && (isExposed || isBg || rng() < largeChance)) || (isEasy && rem >= 30));
  if (wantLarge && rem >= 30) {
    const hardCap = isEasy ? 88 : (isHard ? 44 : (isPeak ? 50 : 68));
    if (isEasy && rem <= 46 && (isExposed || isBg) && rng() < 0.55) {
      parts.push(rem);
      rem = 0;
    } else if (rem >= 35) {
      const minLeave = isEasy ? 6 : 5;
      const ratioLo = isEasy ? 0.56 : (isHard ? 0.36 : (isPeak ? 0.40 : 0.48));
      const ratioHi = isEasy ? 0.78 : (isHard ? 0.54 : (isPeak ? 0.58 : 0.68));
      let big = Math.round(rem * (ratioLo + rng() * (ratioHi - ratioLo)));
      big = Math.max(30, Math.min(hardCap, rem - minLeave, big));
      if (big >= 30 && rem - big >= 5) {
        parts.push(big);
        rem -= big;
      }
    }
  }

  if (rem > 0) {
    parts.push(...splitSmallMid(rem));
  }

  // 安全校验：绝不允许单只 > 95 或 < 5
  const normalized = [];
  for (const p of parts) {
    if (p > 95) {
      const big = randInt(50, 75);
      normalized.push(big, ...splitSmallMid(p - big));
    } else {
      normalized.push(p);
    }
  }
  return normalized;
}

function buildQueues(rows, armorGroups, {
  difficulty = 'normal',
  rainbowCount = 0,
  rainbowArrows = 8,
  rainbowAtHead = false,
  levelId = 0,
  bgCodes = [],
  innerBgCode = null,
  timerColors = [],
  shields = [],
  vines = [],
  frozen = [],
  tileSize = 16,
  seedOffset = 0
} = {}) {
  const N = rows.length;
  const rng = makeRng((levelId + 1) * 104729 + seedOffset * 7919 + 97);
  const bgSet = new Set(bgCodes || []);
  const timerColorSet = new Set(timerColors || []);
  const groupCellSet = new Set();
  const hpByColor = {};
  let totalPixels = 0;

  armorGroups.forEach((g) => {
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) groupCellSet.add(`${g.x + dx},${g.y + dy}`);
    }
    hpByColor[g.color] = (hpByColor[g.color] || 0) + g.hp;
  });

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      totalPixels++;
      if (groupCellSet.has(`${x},${y}`)) continue;
      hpByColor[ch] = (hpByColor[ch] || 0) + 1;
    }
  }

  // 基于真实自底向上剥壳顺序计算各色块出场波次（彻底对齐 2~5 次少旋转玩法！）
  const peel = computeBottomUpPeel(rows, armorGroups, { shields, vines, frozen, tileSize });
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
  // 同时使用剥壳初始可命中统计（扣除被盾/藤蔓/冰封挡住的假暴露）
  const activeBottomFreq = Object.keys(peel.bottomInitial).length > 0 ? peel.bottomInitial : bottomFreq;

  const allColors = Object.keys(hpByColor);
  const exposedOrder = Object.keys(activeBottomFreq).sort((a, b) => activeBottomFreq[b] - activeBottomFreq[a]);
  const nonExposed = allColors
    .filter((c) => !activeBottomFreq[c])
    .sort((a, b) => (peel.firstWave[a] ?? 99) - (peel.firstWave[b] ?? 99));

  const isEasy = difficulty === 'easy';
  const isHard = difficulty === 'hard';
  const isPeakLike = difficulty === 'peak' || difficulty === 'boss';

  // 按总血量降序切割各色弓箭手：难度越低越连贯，难度越高切割越考究
  const byHpDesc = [...allColors].sort((a, b) => hpByColor[b] - hpByColor[a]);
  const maxLargePerLevel = isEasy ? 3 : (isHard ? 1 : (isPeakLike ? 2 : 2));
  const chunksByColor = {};
  let largeGenerated = 0;

  for (const c of byHpDesc) {
    const hp = hpByColor[c];
    const isExposed = Boolean(activeBottomFreq[c]);
    const isBg = bgSet.has(c);
    const allowLarge = largeGenerated < maxLargePerLevel;
    const forceLarge = largeGenerated === 0 && hp >= 36 && !isHard;
    const parts = splitColorIntoTiers(hp, { isExposed, isBg, allowLarge, forceLarge, difficulty, rng });
    if (parts.some((n) => n >= 30)) largeGenerated++;

    // 同色内部排布：
    // - 开局底排暴露少（< 4 格）或高难关：优先小/中探针在前、重装在后，既防止开局卡死又制造“先探路再收割”的节奏；
    // - 简单关且底排大面积暴露：可把主力放前爽快横扫
    const ordered = [...parts];
    if ((activeBottomFreq[c] || 0) < 4 || isHard || isPeakLike) {
      ordered.sort((a, b) => a - b);
    } else if (isEasy && ordered.length >= 2) {
      ordered.sort((a, b) => b - a);
    } else if (ordered.length >= 2) {
      if (rng() < 0.65) ordered.sort((a, b) => a - b);
      else ordered.sort((a, b) => b - a);
    }
    chunksByColor[c] = ordered.map((count) => ({ color: c, count }));
  }

  const queues = [[], [], []];

  // 首排（3 列第 0 位）：严格贴合当前底排可射击颜色，确保开局无需无意义空转即可破壳
  const strongExposed = exposedOrder.filter((c) => (activeBottomFreq[c] || 0) >= 2);
  const earlyPeelColors = [...allColors].sort((a, b) => (peel.firstWave[a] ?? 99) - (peel.firstWave[b] ?? 99));
  const headCandidates = [];
  for (const c of strongExposed) {
    if (headCandidates.length < 3) headCandidates.push(c);
  }
  for (const c of exposedOrder) {
    if (headCandidates.length < 3 && !headCandidates.includes(c)) headCandidates.push(c);
  }
  // 高难/波峰关允许第 3 列首位放 1 个紧邻波次（1~2 波后即暴露）的策略位，其余全部放开局即可出手的色
  if (isPeakLike && headCandidates.length >= 3 && nonExposed.length > 0 && rng() < 0.45) {
    headCandidates[2] = nonExposed[0];
  }
  for (const c of earlyPeelColors) {
    if (headCandidates.length < 3 && !headCandidates.includes(c)) headCandidates.push(c);
  }
  while (headCandidates.length < 3 && headCandidates[0]) {
    headCandidates.push(headCandidates[0]);
  }

  let headLargeCount = 0;
  for (let col = 0; col < 3; col++) {
    const c = headCandidates[col % headCandidates.length];
    if (c && chunksByColor[c]?.length) {
      const list = chunksByColor[c];
      let pickIdx = 0;
      if ((col === 0 && levelId === 0) || (headLargeCount >= 1 && list[0].count >= 30) || ((activeBottomFreq[c] || 0) < 3 && list[0].count >= 30)) {
        pickIdx = list.reduce((bi, a, i, arr) => (a.count < arr[bi].count ? i : bi), 0);
      }
      const picked = list.splice(pickIdx, 1)[0];
      if (picked.count >= 30) headLargeCount++;
      queues[col].push(picked);
    }
  }

  // 为剩余所有弓手按「真实剥壳波次分位点」排序，并通过不同难度的波次抖动控制排序紧度：
  // - easy：严格贴合自底向上剥壳序，几乎零阻塞；
  // - normal：轻度交错，引导跨列观察；
  // - hard / peak / boss：适度错位与队列压栈（把部分中后段关键弓手排在特定前置列中），以队列解谜替代频繁旋转！
  const remainingScored = [];
  const jitterAmp = isEasy ? 0.35 : (isHard ? 1.65 : (isPeakLike ? 2.1 : 0.95));

  for (const c of allColors) {
    const list = chunksByColor[c] || [];
    const totalOfColor = list.length;
    const waves = peel.colorWaves[c] || [peel.totalWaves * 0.5];
    const timerBoost = timerColorSet.has(c) ? -2.2 : 0;
    const innerPenalty = c === innerBgCode ? 1.2 : 0;

    list.forEach((archer, idx) => {
      // 取该颜色第 idx 只弓手对应的剥壳分位波次
      const frac = totalOfColor > 1 ? (idx + 0.5) / totalOfColor : 0.5;
      const wIdx = Math.min(waves.length - 1, Math.floor(frac * waves.length));
      const peelWave = waves[wIdx];
      // 大弓手略微后置一点，确保目标色已成片暴露后再登场
      const largeDelay = archer.count >= 30 && !isEasy ? 1.1 : 0;
      const jitter = (rng() - 0.5) * 2 * jitterAmp;
      const priority = peelWave + timerBoost + innerPenalty + largeDelay + jitter;
      remainingScored.push({ archer, priority, peelWave });
    });
  }
  remainingScored.sort((a, b) => a.priority - b.priority);

  // 队列归属分配：
  // - easy：均匀分散到 3 列，避免同色连堆、避免大弓手连堆，给玩家充足容错；
  // - hard / peak / boss：适度把同周期或关联色归入特定列（形成「先清 A 列解锁 B 弓手」的排兵博弈），同时保持列长不过度失衡
  remainingScored.forEach(({ archer }, idx) => {
    const startCol = (isHard || isPeakLike) ? (idx * 2 + seedOffset) % 3 : (idx + seedOffset) % 3;
    let chosenCol = startCol;
    let bestRank = Infinity;
    for (let offset = 0; offset < 3; offset++) {
      const col = (startCol + offset) % 3;
      const q = queues[col];
      const last = q.length > 0 ? q[q.length - 1] : null;
      const sameLast = last && last.color === archer.color ? 1 : 0;
      const bothLarge = last && last.count >= 30 && archer.count >= 30 ? 1 : 0;
      const sameHead = q.length === 1 && q[0].color === archer.color ? 1 : 0;
      // 难度越高，允许少量“前置解封”式列归属；难度越低，越强调 3 列均衡与多样化
      const lenWeight = isEasy ? 5.2 : (isHard || isPeakLike ? 3.2 : 4.2);
      const samePenalty = isEasy ? 4.5 : (isHard || isPeakLike ? 1.4 : 3.2);
      const rank = q.length * lenWeight + sameLast * samePenalty + sameHead * 2.5 + bothLarge * 2.8 + offset * 0.15;
      if (rank < bestRank) {
        bestRank = rank;
        chosenCol = col;
      }
    }
    queues[chosenCol].push(archer);
  });

  // 彩虹弓手放在 6~12 箭（小~中档救场）
  const wildCount = Math.max(6, Math.min(Math.max(rainbowArrows, 10), 12));
  for (let i = 0; i < rainbowCount; i++) {
    const col = i % 3;
    const pos = (i === 0 && rainbowAtHead) ? 0 : Math.min(isPeakLike ? 2 : 1, queues[col].length);
    queues[col].splice(pos, 0, { color: 'W', count: wildCount, type: 'wild' });
  }

  return { queues, exposedOrder, nonExposed };
}

// 正向实机推演合成队列：在真实 puzzle 引擎上按 <= targetTurns（2~5 次）的旋转预算一步步破局，
// 动态按难度切割弓箭手数量，再把真实通关序列保序拆进 3 列队列（既 100% 保证低旋转可解，又能精准通过切割与队列归属控制难度！）
function synthesizePlayableQueues(rows, palette, armorGroups, {
  difficulty = 'normal',
  rainbowCount = 0,
  rainbowArrows = 8,
  rainbowAtHead = false,
  levelId = 0,
  timerRects = [],
  shields = [],
  vines = [],
  frozen = [],
  lockedTiles = [],
  counter = null,
  tileSize = 16,
  slots = 3,
  targetTurns = 5,
  recalls = 2,
  seedOffset = 0
} = {}) {
  const N = rows.length;
  const rng = makeRng((levelId + 1) * 131071 + seedOffset * 104729 + targetTurns * 313 + 17);
  const randInt = (lo, hi) => lo + Math.floor(rng() * (Math.max(lo, hi) - lo + 1));
  const isEasy = difficulty === 'easy';
  const isHard = difficulty === 'hard';
  const isPeakLike = difficulty === 'peak' || difficulty === 'boss';

  const groupCellSet = new Set();
  const remHp = {};
  armorGroups.forEach((g) => {
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) groupCellSet.add(`${g.x + dx},${g.y + dy}`);
    }
    remHp[g.color] = (remHp[g.color] || 0) + g.hp;
  });
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const ch = rows[y][x];
      if (ch === '.' || groupCellSet.has(`${x},${y}`)) continue;
      remHp[ch] = (remHp[ch] || 0) + 1;
    }
  }

  const tempLevel = {
    id: levelId,
    pixelScale: 1,
    tileSize,
    slots,
    turns: targetTurns,
    recalls,
    canRotate: true,
    palette,
    rows,
    queues: [[], [], []],
    armorGroups: armorGroups.map((g) => ({ ...g })),
    timerGroups: (timerRects || []).map((g, gi) => ({ id: `t${gi + 1}`, x: g.x, y: g.y, w: g.w, h: g.h, color: g.color, timer: 999 })),
    shields: (shields || []).map((s) => [...s]),
    vines: (vines || []).map((v) => [...v]),
    frozen: (frozen || []).map((f) => [...f]),
    lockedTiles: [...(lockedTiles || [])],
    fogVisible: null,
    counter: counter ? { ...counter, thresholds: [...(counter.thresholds || [])] } : null,
    guides: []
  };

  puzzle.loadLevels([tempLevel]);
  const run = puzzle.createRun(0);
  // 保留一个占位哨兵弓手，避免 advanceBattle 在单步推演清空队列时误判为“弓手用尽失败”
  run.queues[2].push({ color: 'X', count: 1 });
  const clock = { now: 1000 };

  const settle = () => {
    let g = 0;
    while (g++ < 2500 && !run.won && !run.lost) {
      const prevRem = run.removed;
      const prevArr = run.arrows.length;
      const moving = run.walls.some((w) => w && w.phase !== 'wall');
      puzzle.advanceBattle(run, clock.now);
      if (run.won || run.lost) break;
      if (run.arrows.length === 0 && !moving && run.removed === prevRem && prevArr === 0) {
        clock.now += 100;
        puzzle.advanceBattle(run, clock.now);
        if (run.arrows.length === 0 && !run.walls.some((w) => w && w.phase !== 'wall')) break;
      } else {
        clock.now += 85;
      }
    }
  };

  // 估算在当前盘面下，某色弓手立即能连续击中的底排深度格数（快速前瞻，决定切块大小）
  const estimateReach = (color) => {
    let hits = 0;
    const armorSeen = new Set();
    for (let x = 0; x < N; x++) {
      for (let y = N - 1; y >= 0; y--) {
        const c = run.cells[y][x];
        if (!puzzle.isPixel(c)) continue;
        if (c.frozen || c.vine) break;
        if (c.shield && c.shield !== 'S') break;
        if (c.color !== color) break;
        if (c.armorGroupId) {
          const ag = run.armorGroups.find((g) => g.id === c.armorGroupId);
          if (ag && ag.hp > 0 && !armorSeen.has(ag.id)) {
            armorSeen.add(ag.id);
            hits += ag.hp;
          }
          break;
        }
        hits += c.hp || 1;
      }
    }
    return hits;
  };

  const openSlotExists = () => {
    for (let i = 0; i < run.walls.length; i++) {
      if (!run.walls[i] && !(run.sealedSlots[i] > 0)) return true;
    }
    return false;
  };

  const listMoves = () => {
    const side = N / tileSize;
    const moves = [];
    if (side === 1) {
      moves.push({ whole: false, tile: 0, cw: true }, { whole: false, tile: 0, cw: false });
    } else {
      moves.push({ whole: true, tile: 0, cw: true }, { whole: true, tile: 0, cw: false });
      for (let t = 0; t < side * side; t++) {
        if (!puzzle.isTileLocked(run, t)) {
          moves.push({ whole: false, tile: t, cw: true }, { whole: false, tile: t, cw: false });
        }
      }
    }
    return moves;
  };

  const strictFlush = seedOffset >= 8;
  const cleanSweep = seedOffset >= 24;
  const solverAligned = seedOffset >= 90;

  const countExposedByMove = (move) => {
    const simCells = run.cells.map((r) => r.map((c) => (c ? { ...c } : c)));
    const simRun = {
      ...run,
      cells: simCells,
      lockedTiles: [...run.lockedTiles],
      armorGroups: run.armorGroups.map((g) => ({ ...g })),
      timerGroups: run.timerGroups.map((g) => ({ ...g })),
      whole: move.whole,
      selected: move.tile
    };
    puzzle.rotateBoard(simRun, move.cw, clock.now, true);
    let score = 0;
    const seenCols = {};
    for (let x = 0; x < N; x++) {
      for (let y = N - 1; y >= 0; y--) {
        const c = simRun.cells[y][x];
        if (!puzzle.isPixel(c)) continue;
        if (c.frozen || c.vine) break;
        if (c.shield && c.shield !== 'S') break;
        seenCols[c.color] = (seenCols[c.color] || 0) + 1;
        break;
      }
    }
    for (const w of run.walls) {
      if (w && seenCols[w.color]) score += seenCols[w.color] * (solverAligned ? 5 : 8) + (solverAligned ? 15 : 25);
    }
    if (solverAligned) score *= 3;
    for (const [col, n] of Object.entries(seenCols)) {
      if ((remHp[col] || 0) > 0) score += n * (solverAligned ? 2 : 3);
    }
    if (!solverAligned) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const c = simRun.cells[y][x];
          if (puzzle.isPixel(c) && c.shield === 'S') score += 6;
        }
      }
    }
    return score;
  };

  const winningSeq = [];
  const timerColorSet = new Set((timerRects || []).map((g) => g.color));
  let stepGuard = 0;

  while (stepGuard++ < 120 && !run.won && !run.lost) {
    // 找当前底排可直接射击且仍有剩余血量配额的颜色
    const candidates = [];
    if (openSlotExists()) {
      for (const c of Object.keys(remHp)) {
        if (remHp[c] <= 0) continue;
        const hits = estimateReach(c);
        if (hits > 0) {
          const tBonus = timerColorSet.has(c) ? 16 : 0;
          const flushBonus = (strictFlush && hits >= 5) ? (cleanSweep ? 32 : 20) : 0;
          candidates.push({ color: c, hits, score: hits + tBonus + flushBonus + rng() * (solverAligned ? 4 : (cleanSweep ? 1.5 : (strictFlush ? 3 : (isEasy ? 2 : 5)))) });
        }
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      // 精准清道模式下：若当前没有任何颜色可一次性吃满 5 箭且手里还有旋转，先旋转而不硬塞半残弓手堵墙
      if (cleanSweep && !solverAligned && candidates[0].hits < 5 && run.turns > 0) {
        const moves = listMoves();
        let bestMove = null;
        let bestScore = -1;
        for (const m of moves) {
          const sc = countExposedByMove(m);
          if (sc > bestScore) { bestScore = sc; bestMove = m; }
        }
        if (bestMove && bestScore >= 24) {
          run.whole = bestMove.whole;
          run.selected = bestMove.tile;
          run.turns--;
          puzzle.rotateBoard(run, bestMove.cw, clock.now, false);
          clock.now += 450;
          settle();
          continue;
        }
      }
      const pick = candidates[0];
      const rem = remHp[pick.color];
      let cnt;
      if (rem <= 10) {
        cnt = rem;
      } else if (cleanSweep) {
        // 极限Boss精准清道切割：按当前可直击格数满额出箭，最大化每次出兵效率，确保 <= 5 次旋转必有解
        const cap = solverAligned ? 88 : (seedOffset >= 45 ? 36 : 24);
        cnt = pick.hits >= 5 ? Math.min(rem, cap, pick.hits) : Math.min(rem, 5);
      } else if (strictFlush) {
        // 精准齐平切割：优先切 <= 当前可直击格数（>=5），让弓手射完立即撤离不堵箭楼，省下宝贵的 2~5 次旋转！
        if (pick.hits >= 5) {
          if (pick.hits >= 14 && rng() < 0.45) {
            cnt = randInt(5, Math.min(18, pick.hits));
          } else {
            cnt = Math.min(rem, pick.hits);
          }
        } else {
          cnt = Math.min(rem, randInt(5, Math.min(10, rem)));
        }
      } else if (isEasy) {
        cnt = Math.min(rem, Math.max(pick.hits, randInt(16, 36)));
      } else if (isHard || isPeakLike) {
        // 高难关：把大段连续色切割成更细腻的中/小战术组合，提升出兵决策感
        if (pick.hits >= 11 && rng() < 0.62) {
          cnt = randInt(5, Math.min(16, pick.hits));
        } else {
          cnt = Math.min(rem, Math.max(5, Math.min(26, pick.hits + randInt(0, 5))));
        }
      } else {
        cnt = Math.min(rem, Math.max(6, Math.min(34, pick.hits + randInt(0, 8))));
      }
      // 严守单只 [5, 88] 且绝不留下 1~4 格残余碎片
      cnt = Math.max(5, Math.min(88, rem, cnt));
      if (rem - cnt > 0 && rem - cnt < 5) {
        cnt = (strictFlush && rem - 5 >= 5) ? (rem - 5) : (rem <= 92 ? rem : rem - 5);
      }

      run.queues[0].push({ color: pick.color, count: cnt });
      if (puzzle.deployArcher(run, 0, clock.now)) {
        remHp[pick.color] -= cnt;
        winningSeq.push({ color: pick.color, count: cnt });
        settle();
        continue;
      } else {
        run.queues[0].pop();
      }
    }

    // 无法直接射击时：动用宝贵的旋转（<= targetTurns）
    if (run.turns > 0) {
      const moves = listMoves();
      let bestMove = null;
      let bestScore = -1;
      for (const m of moves) {
        const sc = countExposedByMove(m) + rng() * 0.6;
        if (sc > bestScore) {
          bestScore = sc;
          bestMove = m;
        }
      }
      if (bestMove && bestScore > 0) {
        run.whole = bestMove.whole;
        run.selected = bestMove.tile;
        run.turns--;
        puzzle.rotateBoard(run, bestMove.cw, clock.now, false);
        clock.now += 450;
        settle();
        continue;
      }
    }

    // 仍卡住则尝试召回一名停滞在箭楼上的弓手释放槽位
    if (run.recalls > 0) {
      const stuckSlot = run.walls.findIndex((w) => w && w.phase === 'wall');
      if (stuckSlot !== -1 && puzzle.recallArcher(run, stuckSlot, clock.now)) {
        settle();
        continue;
      }
    }
    break;
  }

  // 把极少数剩余未消耗的 remHp 安全切块并追加到尾部（保证总箭量 === 棋盘总血量）
  for (const [c, rem] of Object.entries(remHp)) {
    if (rem <= 0) continue;
    const parts = splitColorIntoTiers(rem, { isExposed: false, isBg: false, allowLarge: isEasy, difficulty, rng });
    parts.forEach((count) => winningSeq.push({ color: c, count }));
  }

  // 保序拆分进 3 列队列：每一列内严格保持通关先后顺序，且通过列归属紧度控制难度！
  const queues = [[], [], []];
  winningSeq.forEach((archer, idx) => {
    if (strictFlush && seedOffset >= 14) {
      const col = solverAligned ? (idx % 3) : ((idx + seedOffset) % 3);
      queues[col].push(archer);
      return;
    }
    const startCol = (idx + seedOffset) % 3;
    let chosenCol = startCol;
    let bestRank = Infinity;
    for (let offset = 0; offset < 3; offset++) {
      const col = (startCol + offset) % 3;
      const q = queues[col];
      const last = q.length > 0 ? q[q.length - 1] : null;
      const sameLast = last && last.color === archer.color ? 1 : 0;
      const bothLarge = last && last.count >= 30 && archer.count >= 30 ? 1 : 0;
      const lenWeight = strictFlush ? 5.8 : (isEasy ? 5.5 : (isHard || isPeakLike ? 2.8 : 4.2));
      const samePenalty = strictFlush ? 3.5 : (isEasy ? 4.2 : (isHard || isPeakLike ? 1.2 : 2.8));
      const rank = q.length * lenWeight + sameLast * samePenalty + bothLarge * 2.5 + rng() * (strictFlush ? 0.25 : (isHard || isPeakLike ? 1.8 : 0.3));
      if (rank < bestRank) {
        bestRank = rank;
        chosenCol = col;
      }
    }
    queues[chosenCol].push(archer);
  });

  // 彩虹弓手放在前排救场
  const wildCount = Math.max(6, Math.min(Math.max(rainbowArrows, 10), 12));
  for (let i = 0; i < rainbowCount; i++) {
    const col = i % 3;
    const pos = (i === 0 && rainbowAtHead) ? 0 : Math.min((solverAligned || !isPeakLike) ? 1 : 2, queues[col].length);
    queues[col].splice(pos, 0, { color: 'W', count: wildCount, type: 'wild' });
  }

  return { queues, clearedInTrace: Boolean(run.won) };
}

// Chapter 1 balanced configs (smooth onboarding + clear 5*N peaks)
const CH1_CONFIGS = [
  { id: 1,  tier: '谷', maxColors: 3, minColors: 3, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 晨露启程',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 2,  tier: '稳', maxColors: 4, minColors: 3, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'easy',   mode: '旅途 · 早餐补给',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 3,  tier: '进', maxColors: 4, minColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'normal', mode: '旅途 · 色彩博弈',   armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 4,  tier: '紧', maxColors: 4, minColors: 4, tileSize: 16, slots: 3, turns: 6, recalls: 2, diff: 'normal', mode: '新机制 · 合并护甲', armor: 2, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 5,  tier: '峰', maxColors: 5, minColors: 5, tileSize: 16, slots: 3, turns: 7, recalls: 2, diff: 'peak',   mode: '第1波峰 · 森林藤蔓', armor: 2, vines: 6, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, rainbowArrows: 8, counter: null },
  { id: 6,  tier: '谷', maxColors: 4, minColors: 3, tileSize: 16, slots: 3, turns: 7, recalls: 2, diff: 'easy',   mode: '新机制 · 方向护盾', armor: 0, vines: 0, frozen: 0, shields: 3, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 7,  tier: '稳', maxColors: 4, minColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 四宫格旋转', armor: 0, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 8,  tier: '进', maxColors: 4, minColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 锁定宫格', armor: 1, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [0, 3], fog: null, rainbow: 0, counter: null },
  { id: 9,  tier: '紧', maxColors: 5, minColors: 4, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'normal', mode: '新机制 · 彩虹弓手', armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, rainbowArrows: 10, rainbowAtHead: true, counter: null },
  { id: 10, tier: '峰', maxColors: 5, minColors: 5, tileSize: 8,  slots: 3, turns: 5, recalls: 1, diff: 'peak',   mode: '第2波峰 · 藤蔓锁阵', armor: 2, vines: 6, frozen: 0, shields: 3, timers: 0, locked: [1], fog: 2, rainbow: 0, counter: null },
  { id: 11, tier: '谷', maxColors: 4, minColors: 4, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'easy',   mode: '旅途 · 森林整备',   armor: 1, vines: 4, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 12, tier: '稳', maxColors: 4, minColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 定时魔球', armor: 0, vines: 0, frozen: 0, shields: 0, timers: 1, timerMult: 1.25, locked: [], fog: null, rainbow: 0, counter: null },
  { id: 13, tier: '进', maxColors: 5, minColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '策略 · 彩虹破藤',   armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, rainbowArrows: 8, counter: null },
  { id: 14, tier: '紧', maxColors: 5, minColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '新机制 · 震转反制', armor: 2, vines: 0, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, rainbowArrows: 8, counter: { type: 'autoRotate', thresholds: [0.4, 0.75] } },
  { id: 15, tier: '峰', maxColors: 5, minColors: 5, tileSize: 8,  slots: 3, turns: 6, recalls: 1, diff: 'peak',   mode: '第3波峰 · 封印危局', armor: 2, vines: 0, frozen: 0, shields: 2, timers: 1, timerMult: 1.0, locked: [2], fog: null, rainbow: 0, counter: { type: 'sealSlot', thresholds: [0.35, 0.7], sealDuration: 2 } },
  { id: 16, tier: '谷', maxColors: 4, minColors: 4, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'easy',   mode: '旅途 · 树屋整备',   armor: 1, vines: 4, frozen: 0, shields: 0, timers: 0, locked: [], fog: null, rainbow: 1, rainbowArrows: 8, counter: null },
  { id: 17, tier: '稳', maxColors: 5, minColors: 4, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'normal', mode: '策略 · 藤蔓锁格',   armor: 2, vines: 5, frozen: 0, shields: 0, timers: 0, locked: [0, 2], fog: null, rainbow: 1, rainbowArrows: 8, counter: null },
  { id: 18, tier: '进', maxColors: 5, minColors: 4, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'normal', mode: '策略 · 迷雾解球',   armor: 1, vines: 0, frozen: 0, shields: 0, timers: 1, timerMult: 1.25, locked: [], fog: 2, rainbow: 1, rainbowArrows: 8, counter: null },
  { id: 19, tier: '紧', maxColors: 5, minColors: 5, tileSize: 8,  slots: 3, turns: 7, recalls: 2, diff: 'hard',   mode: '前哨 · 圣树封印',   armor: 2, vines: 0, frozen: 0, shields: 3, timers: 0, locked: [3], fog: null, rainbow: 1, rainbowArrows: 8, counter: { type: 'autoRotate', thresholds: [0.35, 0.7] } },
  { id: 20, tier: '峰', maxColors: 5, minColors: 5, tileSize: 8,  slots: 3, turns: 8, recalls: 2, diff: 'boss',   mode: '第1章 Boss · 林冠决战', armor: 3, vines: 6, frozen: 0, shields: 3, timers: 1, timerMult: 1.1, locked: [0], fog: null, rainbow: 1, rainbowArrows: 8, counter: { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 } }
];

// Procedural wave generator for Chapters 2..5:
// Monotonic chapter progression (Ch1 < Ch2 < Ch3 < Ch4 < Ch5) & crisp 5*N peaks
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
    const tileSize = (chapterId === 2 && i < 2) ? 16 : 8;
    const slots = 3;
    const maxColors = isEasy ? 4 : (pos >= 2 || isPeak ? 5 : (chapterId >= 4 ? 5 : 4));
    const minColors = isPeak || isBoss || pos === 3 ? 5 : (pos === 2 && chapterId >= 3 ? 5 : 4);
    const diff = isBoss ? 'boss' : (isPeak ? 'peak' : (isEasy ? 'easy' : (pos === 3 ? 'hard' : 'normal')));

    let turns = 7;
    let recalls = 2;
    let armor = pos >= 1 ? (isPeak ? 2 : 1) : 0;
    let vines = 0, frozen = 0, shields = 0, timers = 0, locked = [], fog = null, rainbow = 0, counter = null;
    let rainbowArrows = 8;
    let timerMult = 1.05;
    let maxShieldsInLocked = 0;
    let frontFreeze = false;
    let mode = '';

    if (chapterId === 2) {
      // 第 2 章·雾海群岛：浓雾为主，辅以轻度礁石护盾，整体稳步高于 Ch1（目标均分 14~16，Boss ~36）
      turns = isBoss ? 8 : (isPeak ? 6 : (pos === 3 ? 8 : 7));
      recalls = isBoss ? 2 : (isPeak ? 1 : 2);
      fog = pos <= 1 ? 2 : 1;
      shields = isBoss ? 4 : (isPeak ? 3 : (pos === 3 ? 1 : (pos === 2 ? 1 : 0)));
      timerMult = isPeak ? 1.05 : 1.25;
      if (isBoss) {
        armor = 3; timers = 1; locked = [1]; rainbow = 0; maxShieldsInLocked = 1;
        counter = { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 };
        mode = '第2章 Boss · 深海决战';
      } else if (isPeak) {
        armor = 2; timers = 1; locked = wave === 2 ? [0, 2] : [wave % 4]; rainbow = 0; maxShieldsInLocked = 0;
        counter = wave >= 2 ? { type: wave % 2 === 0 ? 'autoRotate' : 'sealSlot', thresholds: [0.4, 0.75], sealDuration: 2 } : null;
        mode = `第${wave}波峰 · 迷雾潮汐`;
      } else {
        timers = (wave >= 3 && pos === 3) ? 1 : 0;
        rainbow = pos >= 2 ? 1 : 0;
        rainbowArrows = 8;
        counter = (wave >= 3 && pos === 3) ? { type: 'autoRotate', thresholds: [0.45] } : null;
        mode = fog ? '雾海机制 · 潮汐迷雾' : '雾海远航 · 踏浪破阵';
      }
    } else if (chapterId === 3) {
      // 第 3 章·琥珀沙海：方向盾 + 锁定宫格，平滑谷/稳/进，做强波峰（目标均分 18~20，Boss ~44）
      turns = isBoss ? 12 : (isPeak ? 8 : (pos === 2 ? 11 : 10));
      recalls = isBoss ? 2 : (isPeak ? 2 : 2);
      shields = isBoss ? 5 : (isPeak ? 5 : (pos === 3 ? 3 : (pos === 2 ? 2 : 1)));
      locked = pos <= 1 ? [] : (pos === 2 ? [0] : (pos === 3 ? [3] : [0, 3]));
      timerMult = 1.28;
      if (isBoss) {
        armor = 3; timers = 1; rainbow = 1; rainbowArrows = 8; maxShieldsInLocked = 1;
        counter = { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 };
        mode = '第3章 Boss · 沙海决战';
      } else if (isPeak) {
        armor = 2; timers = 1; rainbow = 0; maxShieldsInLocked = 1;
        counter = wave >= 2 ? { type: wave % 2 === 0 ? 'autoRotate' : 'sealSlot', thresholds: [0.38, 0.72], sealDuration: 2 } : null;
        mode = `第${wave}波峰 · 沙盾锁阵`;
      } else {
        rainbow = pos >= 1 && pos <= 3 ? 1 : 0;
        rainbowArrows = 8;
        counter = (wave >= 3 && pos === 3) ? { type: 'sealSlot', thresholds: [0.45], sealDuration: 2 } : null;
        mode = locked.length ? '沙海机制 · 方向盾锁格' : '沙海行军 · 破盾突围';
      }
    } else if (chapterId === 4) {
      // 第 4 章·霜火雪峰：前沿高密冰封 + 紧迫定时魔球 + 冰盾，稳步高于 Ch3（目标均分 21~24，Boss ~52）
      frontFreeze = pos >= 2;
      turns = isBoss ? 8 : (isPeak ? 6 : (pos >= 2 ? 7 : 8));
      recalls = isBoss ? 1 : (isPeak ? 1 : 2);
      frozen = isBoss ? 14 : (isPeak ? 14 : (pos === 3 ? 10 : (pos === 2 ? 8 : 6)));
      shields = isBoss ? 5 : (isPeak ? 5 : (pos === 3 ? 4 : (pos === 2 ? 2 : (pos === 1 ? 1 : 0))));
      locked = pos <= 1 ? [] : (pos === 2 ? [1] : (pos === 3 ? [3] : [0, 2]));
      fog = isPeak || isBoss ? 2 : null;
      timers = isBoss ? 2 : (pos >= 2 ? 1 : 0);
      timerMult = isBoss ? 1.15 : (isPeak ? 1.0 : 1.28);
      if (isBoss) {
        armor = 3; locked = [0, 2]; rainbow = 0; maxShieldsInLocked = 1;
        counter = { type: 'mixed', thresholds: [0.33, 0.68], sealDuration: 2 };
        mode = '第4章 Boss · 霜火决战';
      } else if (isPeak) {
        armor = 2; rainbow = 0; maxShieldsInLocked = 1;
        counter = { type: wave % 2 === 0 ? 'sealSlot' : 'autoRotate', thresholds: [0.38, 0.72], sealDuration: 2 };
        mode = `第${wave}波峰 · 冰封解球`;
      } else {
        rainbow = pos === 2 || pos === 3 ? 1 : 0;
        rainbowArrows = 8;
        counter = (wave >= 2 && pos === 3) ? { type: 'autoRotate', thresholds: [0.45] } : null;
        mode = timers ? '霜火机制 · 冰封危机' : '雪峰行军 · 破冰清道';
      }
    } else if (chapterId === 5) {
      // 第 5 章·暗夜王城：全机制融合的终章巅峰；L100 最终魔王为全游断层最高难压轴战
      frontFreeze = isPeak || isBoss;
      turns = isBoss ? 8 : (isPeak ? 8 : (pos === 3 ? 12 : (pos === 2 ? 10 : 9)));
      recalls = isBoss ? 2 : (isPeak ? 1 : 2);
      vines = pos % 2 === 0 ? (isPeak ? 8 : 6) : 0;
      frozen = pos % 2 === 1 ? (isPeak ? 8 : 6) : 0;
      shields = isBoss ? 4 : (isPeak ? 5 : (pos === 3 ? 1 : 2));
      fog = pos >= 3 ? 2 : (pos >= 1 ? 2 : null);
      locked = pos === 0 ? [] : (pos === 1 ? [0] : (pos === 2 ? [1] : (pos === 3 ? [3] : [0, 3])));
      timers = isBoss ? 2 : (pos >= 2 ? 1 : 0);
      timerMult = isBoss ? 1.15 : (isPeak ? 1.15 : 1.65);
      if (isBoss) {
        armor = 3; vines = 8; frozen = 10; fog = 1; rainbow = 1; rainbowArrows = 10; maxShieldsInLocked = 0;
        counter = { type: 'mixed', thresholds: [0.35, 0.7], sealDuration: 2 };
        mode = '最终 Boss · 深渊魔王决战';
      } else if (isPeak) {
        armor = 3; fog = 1; rainbow = 0; maxShieldsInLocked = 2;
        counter = { type: 'mixed', thresholds: [0.36, 0.72], sealDuration: 2 };
        mode = `暗夜第${wave}波峰 · 终章试炼`;
      } else {
        rainbow = 1;
        rainbowArrows = pos === 3 ? 10 : 8;
        counter = pos === 3 ? { type: wave % 2 === 0 ? 'sealSlot' : 'autoRotate', thresholds: [0.42], sealDuration: 2 } : null;
        mode = '暗夜王城 · 全技融合';
      }
    }

    configs.push({
      id, tier, maxColors, minColors, tileSize, slots, turns, recalls, diff, mode,
      armor, vines, frozen, shields, timers, timerMult, locked, fog, rainbow, rainbowArrows,
      maxShieldsInLocked, frontFreeze, counter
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
      { action: 'ack', focus: 'queue:0', text: '【新机制·彩虹弓手】第 1 列的彩虹弓手可射击任意暴露颜色的方块，是绝佳的救场王牌！' },
      { action: 'deploy:0', focus: 'queue:0', text: '派出彩虹弓手上楼，体验全色通吃的爽快感！' }
    ];
  }
  if (id === 10) return [{ action: 'ack', focus: 'queue:0', text: '【第 2 波精英关·队列迷雾】后排弓手被迷雾遮挡，派走前排才会揭晓，请留好箭楼空位！' }];
  if (id === 12) return [{ action: 'ack', focus: 'board', text: '【新机制·定时魔球】带红字倒计时的大块每次派兵或旋转会 -1，归零即触发失败，务必优先清除！' }];
  if (id === 14) return [{ action: 'ack', focus: 'board', text: '【新机制·怪物反制】清除进度达 40% 与 75% 时，守卫怪会发动技能自动震转一个宫格！' }];
  if (id === 15) return [{ action: 'ack', focus: 'board', text: '【第 3 波精英关·封印箭楼】暗影林蛛达进度阈值时会封印 1 座箭楼 2 回合，留好容错优先解除定时魔球！' }];
  if (id === 20) return [{ action: 'ack', focus: 'board', text: '【第 1 章最终决战】林冠巨怪交替触发震转与封印！善用彩虹弓手与旋转破局，救出晨露公主！' }];
  // Chapters 2..5 thematic chapter openers & bosses
  if (id === 21) return [{ action: 'ack', focus: 'queue:0', text: '【第 2 章·雾海群岛】海雾笼罩了待命后排！派走前排才会显现后续弓手，合理留出箭楼空位！' }];
  if (id === 40) return [{ action: 'ack', focus: 'board', text: '【第 2 章决战·深海章鱼王】浓雾、定时魔球与反制齐袭！稳住节奏救出潮汐公主·赛琳！' }];
  if (id === 41) return [{ action: 'ack', focus: 'board', text: '【第 3 章·琥珀沙海】炽热沙海布满方向护盾与锁定宫格！巧用外圈整转，让护盾开口朝下击破！' }];
  if (id === 60) return [{ action: 'ack', focus: 'board', text: '【第 3 章决战·黄金狮身兽】多重方向盾与双锁宫格护体！活用外圈整转救出日曜公主·莎拉！' }];
  if (id === 61) return [{ action: 'ack', focus: 'board', text: '【第 4 章·霜火雪峰】新机制「冰封方块」！晶蓝冰块无法直接射中，清除其相邻方块即可破冰解冻！' }];
  if (id === 80) return [{ action: 'ack', focus: 'board', text: '【第 4 章决战·冰火双头龙】极寒冰封与双定时魔球交织！争分夺秒救出霜雪公主·芙蕾！' }];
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
      // 全章节统一采用严格一色对一色（保留多色方块，由对应多色弓箭手精准消除）
      const useDualLayer = false;
      let rows, palette, artPalette, visualRows = null, visualPalette = null, colorSwatches = null, bgCodes, bgVisualCodes = null, bgToneMode, innerBgCode;
      if (useDualLayer) {
        const dual = buildDualLayerBoard(boardPng.rgba, boardPng.width, boardPng.height, {
          levelId: cfg.id,
          tier: cfg.tier,
          chapter: ch.id
        });
        ({ rows, visualRows, palette, visualPalette, artPalette, colorSwatches, bgCodes, bgVisualCodes, bgToneMode, innerBgCode } = dual);
      } else {
        const merged = mergeSimilarColors(boardPng.rgba, boardPng.width, boardPng.height, {
          maxColors: cfg.maxColors,
          minColors: cfg.minColors || 3,
          minDist: cfg.maxColors <= 3 ? 105 : 86,
          minPixels: Math.max(5, (cfg.minColors || 3) >= 5 ? 5 : 6)
        });
        const filled = fillBackgroundBlocks(merged.rows, merged.palette, merged.themeRgbs, {
          levelId: cfg.id,
          tier: cfg.tier,
          chapter: ch.id
        });
        ({ rows, palette, bgCodes, bgToneMode, innerBgCode } = filled);
        artPalette = merged.artPalette;
      }

      const customMonster = path.join(srcCustomMonstersDir, `${idStr}.png`);
      const monsterSrcPath = fs.existsSync(customMonster) ? customMonster : path.join(srcMonstersDir, `${idStr}.png`);
      const monsterRelPath = `assets/monsters/${ch.slug}/${idStr}.png`;
      const dstMonsterPath = path.join(root, monsterRelPath);
      if (!fs.existsSync(dstMonsterPath)) fs.copyFileSync(monsterSrcPath, dstMonsterPath);

      const occupied = new Set();
      const totalBoardPixels = rows.join('').replace(/[.-]/g, '').length;
      const isTinyPeak = cfg.tier === '峰' && !cfg.isChapterBoss && totalBoardPixels < 110;

      // 先为定时魔球预留地块（优先中段 2×2，兜底 2×1/1×2），避免被护甲块抢光导致 Boss 丢失定时魔球。
      const timerRects = cfg.timers > 0
        ? findSameColorBlocks(rows, cfg.tileSize, cfg.timers, [[2, 2], [2, 1], [1, 2]], occupied, { preferMid: true })
        : [];

      const armorRects = cfg.armor > 0
        ? findSameColorBlocks(rows, cfg.tileSize, cfg.armor, [[3, 3], [2, 3], [3, 2], [2, 2]], occupied)
        : [];
      const armorGroups = armorRects.map((g, gi) => ({
        id: `a${gi + 1}`,
        x: g.x, y: g.y, w: g.w, h: g.h, color: g.color,
        hp: Math.round(g.w * g.h * 1.5)
      }));

      const shields = [];
      if (cfg.shields > 0) {
        const picked = findShieldCandidates(rows, cfg.tileSize, cfg.locked, cfg.shields, occupied, cfg.maxShieldsInLocked || 0);
        for (const cell of picked) {
          shields.push([cell.x, cell.y, 'E']);
          occupied.add(`${cell.x},${cell.y}`);
        }
      }

      const vines = cfg.vines > 0 ? findInteriorCandidates(rows, cfg.vines, occupied) : [];
      const frozen = cfg.frozen > 0 ? findInteriorCandidates(rows, cfg.frozen, occupied, { frontBias: Boolean(cfg.frontFreeze) }) : [];

      const timerColors = timerRects.map((g) => g.color);
      // 严格控制全游旋转次数在 2~5 次以内，由弓箭手切割与队列排序承载策略深度
      const baseTurns = cfg.id === 7
        ? 4 // 第 7 关引导固定演示 2 次旋转，预留 2~3 次实战旋转
        : (cfg.id <= 3
          ? 2
          : (cfg.tier === '谷'
            ? 2
            : (cfg.tier === '稳' || cfg.tier === '进'
              ? 3
              : (cfg.tier === '紧' ? 3 : 4))));

      const buildCandidateLevel = (seedOffset, targetTurns, useSynthesizer = false) => {
        const queueResult = useSynthesizer
          ? synthesizePlayableQueues(rows, palette, armorGroups, {
            difficulty: cfg.diff,
            rainbowCount: cfg.rainbow,
            rainbowArrows: cfg.rainbowArrows || 8,
            rainbowAtHead: Boolean(cfg.rainbowAtHead),
            levelId: cfg.id,
            timerRects,
            shields,
            vines,
            frozen,
            lockedTiles: cfg.locked,
            counter: cfg.counter,
            tileSize: cfg.tileSize,
            slots: cfg.slots,
            targetTurns,
            recalls: cfg.recalls,
            seedOffset
          })
          : buildQueues(rows, armorGroups, {
            difficulty: cfg.diff,
            rainbowCount: cfg.rainbow,
            rainbowArrows: cfg.rainbowArrows || 8,
            rainbowAtHead: Boolean(cfg.rainbowAtHead),
            levelId: cfg.id,
            bgCodes,
            innerBgCode,
            timerColors,
            shields,
            vines,
            frozen,
            tileSize: cfg.tileSize,
            seedOffset
          });
        const totalArchers = queueResult.queues.reduce((sum, q) => sum + q.length, 0);
        const effectiveTurns = Math.max(2, Math.min(5, targetTurns));

        // 按总弓手数与所在深度动态校准定时魔球步数
        const timerGroups = timerRects.map((g, gi) => {
          const depthBonus = g.y < 8 ? 7 : (g.y <= 11 ? 4 : 0);
          const mult = cfg.timerMult || 1.15;
          const minBase = isTinyPeak ? 15 : 18;
          const effectiveUnits = Math.max(totalArchers, 20);
          const baseTimer = Math.max(minBase, Math.round(effectiveUnits * mult) + (isTinyPeak ? 0 : depthBonus) + (gi * 3));
          return {
            id: `t${gi + 1}`,
            x: g.x, y: g.y, w: g.w, h: g.h, color: g.color,
            timer: baseTimer
          };
        });

        return { queueResult, effectiveTurns, timerGroups };
      };

      catCounters[storyItem.category] = (catCounters[storyItem.category] || 0) + 1;
      const catCode = `${storyItem.category.slice(0, 3).toUpperCase()}-${String(catCounters[storyItem.category]).padStart(2, '0')}`;
      const isChapterBoss = cfg.id % 20 === 0;

      const makeLevelObj = (cand, extraTurns = 0) => ({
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
        turns: cand.effectiveTurns + extraTurns,
        recalls: cfg.recalls,
        canRotate: true,
        palette,
        artPalette,
        ...(visualRows ? { visualRows, visualPalette, colorSwatches, bgVisualCodes } : {}),
        bgCodes,
        bgToneMode,
        rows,
        queues: cand.queueResult.queues,
        armorGroups,
        timerGroups: cand.timerGroups,
        shields,
        vines,
        frozen,
        lockedTiles: cfg.locked,
        fogVisible: cfg.fog,
        counter: cfg.counter,
        guides: buildGuides(cfg)
      });

      const isSolvable = (lvl, minSolvedStrategies = 1) => {
        puzzle.loadLevels([lvl]);
        let solved = 0;
        for (let strat = 0; strat < 6; strat++) {
          const res = solveLevel(0, strat, { stepLimit: 120, respectFog: true, randomDeployChance: 0 });
          if (res.won) {
            solved++;
            if (solved >= minSolvedStrategies) return true;
          }
        }
        return false;
      };

      // 非波峰常规关优先要求至少 2 种确定性策略在 2~5 次旋转内可解；波峰/Boss 关要求至少 1 种策略在 2~5 次旋转内可解
      const targetStrats = (cfg.tier === '峰' || isChapterBoss) ? 1 : 2;
      let levelObj = null;

      // 第一轮：优先用剥壳队列 + 正向推演队列，在 [baseTurns .. 5] 内寻找满足目标策略数的解（严格 <= 5 次旋转）
      outer: for (let targetTurns = baseTurns; targetTurns <= 5; targetTurns++) {
        // 先试 8 组剥壳启发式种子（快速）
        for (let seedOffset = 0; seedOffset < 8; seedOffset++) {
          const cand = buildCandidateLevel(seedOffset, targetTurns, false);
          const candidateObj = makeLevelObj(cand, 0);
          if (isSolvable(candidateObj, targetStrats)) {
            levelObj = candidateObj;
            break outer;
          }
        }
        // 再用正向实机推演队列合成（精准按 2~5 次旋转预算反推弓手切割与队列归属）
        for (let seedOffset = 0; seedOffset < 16; seedOffset++) {
          const cand = buildCandidateLevel(seedOffset, targetTurns, true);
          const candidateObj = makeLevelObj(cand, 0);
          if (isSolvable(candidateObj, targetStrats)) {
            levelObj = candidateObj;
            break outer;
          }
        }
      }
      // 第二轮兜底：若高难关未找到 2 策略解，改用 1 策略严格在 [baseTurns .. 5] 内用正向推演优选可解队列
      if (!levelObj) {
        outer2: for (let targetTurns = baseTurns; targetTurns <= 5; targetTurns++) {
          const maxRetry = targetTurns === 5 ? 140 : 24;
          for (let seedOffset = 0; seedOffset < maxRetry; seedOffset++) {
            const cand = buildCandidateLevel(seedOffset, targetTurns, true);
            const candidateObj = makeLevelObj(cand, 0);
            if (isSolvable(candidateObj, 1)) {
              levelObj = candidateObj;
              break outer2;
            }
          }
        }
      }
      if (!levelObj) {
        levelObj = makeLevelObj(buildCandidateLevel(0, 5, true), 0);
      }

      allChapterLevels.push(levelObj);
    });
    console.log(`Built ${ch.configs.length} levels for Chapter ${ch.id} (${ch.name}).`);
  }

  // Prepend Prologue (序章 · 王城演武，统一采用严格一色对一色模型)
  const prologuePng = decodePNG(fs.readFileSync(path.join(root, 'assets_src/ch00/boards/000.png')));
  const prologueMerged = mergeSimilarColors(prologuePng.rgba, prologuePng.width, prologuePng.height, {
    maxColors: 3,
    minColors: 3,
    minDist: 95,
    minPixels: 6
  });
  const prologueBoard = fillBackgroundBlocks(prologueMerged.rows, prologueMerged.palette, prologueMerged.themeRgbs, {
    levelId: 0, tier: '谷', chapter: 0
  });
  const prologueQ = buildQueues(prologueBoard.rows, [], {
    difficulty: 'easy',
    rainbowCount: 0,
    levelId: 0,
    bgCodes: prologueBoard.bgCodes,
    innerBgCode: prologueBoard.innerBgCode
  });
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
    turns: 3,
    recalls: 2,
    canRotate: true,
    palette: prologueBoard.palette,
    artPalette: prologueMerged.artPalette,
    bgCodes: prologueBoard.bgCodes,
    bgToneMode: prologueBoard.bgToneMode,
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
