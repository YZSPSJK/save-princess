#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Decode 8-bit RGBA PNG (our saved sprites are 16x16 RGBA)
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
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') break;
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

// Perceptual redmean color distance (much closer to human eye than plain Euclidean RGB)
function colorDistSq(a, b) {
  const rMean = (a[0] + b[0]) * 0.5;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function contrastText([r, g, b]) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 145 ? '#2b1d36' : '#fff8ec';
}

// Agglomerative perceptual color merging:
// Starts from exact unique RGB colors and repeatedly merges the closest pair of colors
// until <= maxColors AND all remaining colors are perceptually distinct (minDist >= threshold)
// AND every cluster has >= minPixels (so no 1-2 pixel stray soldier).
function mergeSimilarColors(rgba, width, height, { maxColors = 5, minDist = 85, minPixels = 4 } = {}) {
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

  // Initial clusters from unique RGBs
  let clusters = [...freq.values()].map((c) => ({
    sumR: c.r * c.count,
    sumG: c.g * c.count,
    sumB: c.b * c.count,
    count: c.count,
    rgb: [c.r, c.g, c.b]
  }));

  function mergePair(i, j) {
    const a = clusters[i], b = clusters[j];
    const total = a.count + b.count;
    a.sumR += b.sumR;
    a.sumG += b.sumG;
    a.sumB += b.sumB;
    a.count = total;
    a.rgb = [a.sumR / total, a.sumG / total, a.sumB / total];
    clusters.splice(j, 1);
  }

  const minDistSq = minDist * minDist;

  // Step 1: Merge closest pairs while > maxColors OR closest pair is visually too similar
  while (clusters.length > 2) {
    let bestI = 0, bestJ = 1, bestD = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = colorDistSq(clusters[i].rgb, clusters[j].rgb);
        if (d < bestD) {
          bestD = d; bestI = i; bestJ = j;
        }
      }
    }
    if (clusters.length > maxColors || bestD < minDistSq) {
      mergePair(bestI, bestJ);
    } else {
      break;
    }
  }

  // Step 2: Run 4 iterations of K-Means refinement so each pixel snaps to its true nearest centroid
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

  // Step 3: Absorb tiny clusters (< minPixels) into their nearest larger color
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
    const lo = Math.min(tinyIdx, bestOther);
    const hi = Math.max(tinyIdx, bestOther);
    mergePair(lo, hi);
  }

function liftBrightRgb([r, g, b]) {
  const clampB = (v) => Math.max(0, Math.min(255, Math.round(v)));
  let lr = r, lg = g, lb = b;
  const lum = 0.299 * lr + 0.587 * lg + 0.114 * lb;
  if (lum < 72) {
    const boost = (72 - lum) * 0.65;
    lr = clampB(lr + boost * 1.05);
    lg = clampB(lg + boost * 0.92);
    lb = clampB(lb + boost * 0.98);
  }
  const avg = (lr + lg + lb) / 3;
  return [
    clampB(avg + (lr - avg) * 1.14),
    clampB(avg + (lg - avg) * 1.14),
    clampB(avg + (lb - avg) * 1.14)
  ];
}

  // Sort clusters by pixel count descending and assign clean color IDs A, B, C, D, E...
  clusters.sort((a, b) => b.count - a.count);
  const CODES = ['A', 'B', 'C', 'D', 'E', 'F'];
  const levelPalette = {};
  clusters.forEach((c, idx) => {
    const code = CODES[idx];
    const rgb = liftBrightRgb(c.rgb.map(Math.round));
    levelPalette[code] = {
      hex: rgbToHex(rgb),
      text: contrastText(rgb),
      count: 0
    };
  });

  // Build native 16x16 rows
  const rows = [];
  let filled = 0;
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
        const code = CODES[best];
        row += code;
        levelPalette[code].count++;
        filled++;
      }
    }
    rows.push(row);
  }

  // Asymmetry score
  let diff = 0, total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < Math.floor(width / 2); x++) {
      const a = rows[y][x], b = rows[y][width - 1 - x];
      if (a !== '.' || b !== '.') {
        total++;
        if (a !== b) diff++;
      }
    }
  }

  return {
    rows,
    palette: levelPalette,
    colorCount: clusters.length,
    filled,
    asymmetry: total > 0 ? Number((diff / total).toFixed(2)) : 0
  };
}

function buildPreviewHtml(manifest) {
  const cards = manifest.levels.map((lvl) => {
    const idStr = String(lvl.id).padStart(3, '0');
    const pal = lvl.board.palette || {};
    const gridCells = (lvl.board.rows || []).map((row) =>
      [...row].map((ch) => {
        if (ch === '.') return `<span class="dot"></span>`;
        return `<span style="background:${pal[ch].hex}"></span>`;
      }).join('')
    ).join('');

    const swatches = Object.entries(pal).map(([code, info]) =>
      `<span class="swatch" style="background:${info.hex};color:${info.text}">${code} · ${info.count}格</span>`
    ).join('');

    const candsHtml = (lvl.board.candidates || []).map((c) =>
      `<figure class="${c.file === lvl.board.selectedCandidate ? 'picked' : ''}">
         <img src="candidates/boards/${c.file}" alt="${c.subject}">
         <figcaption>#${c.candIndex} ${c.subject}</figcaption>
       </figure>`
    ).join('');

    const monCandsHtml = (lvl.monster.candidates || []).map((c) =>
      `<figure class="${c.file === lvl.monster.selectedCandidate ? 'picked' : ''}">
         <img src="candidates/monsters/${c.file}" alt="${c.subject}">
         <figcaption>#${c.candIndex} ${c.subject}</figcaption>
       </figure>`
    ).join('');

    return `
      <section class="card">
        <header>
          <span class="num">${idStr}</span>
          <div>
            <h3>${lvl.title} · <em>${lvl.collectionName}</em></h3>
            <small>分类：${lvl.category} · 原生 16×16（${lvl.board.filled} 格）· 合并为 ${lvl.board.colorCount} 色 · 非对称度 ${Math.round((lvl.board.asymmetry || 0) * 100)}%</small>
          </div>
        </header>
        <div class="main-row">
          <div class="box">
            <label>原图 (16×16 全彩)</label>
            <img class="big" src="boards/${idStr}.png" alt="">
            <div class="cap">${lvl.board.subject || ''}</div>
          </div>
          <div class="box">
            <label>游戏棋盘 (16×16 · ${lvl.board.colorCount} 主色)</label>
            <div class="grid">${gridCells}</div>
            <div class="cap">近色合并 · 保留原图本色</div>
          </div>
          <div class="box">
            <label>右上角守卫 (16×16 原图)</label>
            <img class="big" src="monsters/${idStr}.png" alt="">
            <div class="cap">${lvl.guardName ? `${lvl.guardName} (${lvl.monster.subject || ''})` : (lvl.monster.subject || '')}</div>
          </div>
        </div>
        <div class="swatches"><b>本关士兵颜色：</b>${swatches}</div>
        ${lvl.story ? `<div class="story-box"><b>通关情节：</b>${lvl.story}</div>` : ''}
        <details>
          <summary>查看备选候选图（主体 ${(lvl.board.candidates || []).length} 张 / 怪物 ${(lvl.monster.candidates || []).length} 张）</summary>
          <div class="cand-group"><b>主体候选：</b><div class="cands">${candsHtml}</div></div>
          <div class="cand-group"><b>守卫候选：</b><div class="cands">${monCandsHtml}</div></div>
        </details>
      </section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${manifest.name} · 原图本色 16×16 棋盘预览</title>
<style>
  body { margin: 0; padding: 24px; background: #1d172c; color: #fff2dc; font-family: "PingFang SC", "Microsoft YaHei", sans-serif; }
  h1 { margin: 0 0 6px; color: #ffda93; }
  .sub { color: #bbaac8; margin-bottom: 20px; font-size: 13px; line-height: 1.6; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(410px, 1fr)); gap: 16px; }
  .card { background: #2a2040; border: 1px solid #594673; border-radius: 12px; padding: 14px; }
  .card header { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; }
  .num { background: #ffda93; color: #2b1d36; font-weight: 900; padding: 4px 8px; border-radius: 6px; font-size: 13px; }
  .card h3 { margin: 0; font-size: 15px; }
  .card h3 em { font-style: normal; color: #ffda93; }
  .card small { color: #bbaac8; font-size: 11px; }
  .main-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; align-items: start; }
  .box { background: #1f1731; border: 1px solid #44355a; border-radius: 8px; padding: 8px; text-align: center; }
  .box label { display: block; font-size: 11px; color: #d6c2e4; margin-bottom: 6px; }
  img { image-rendering: pixelated; }
  img.big { width: 96px; height: 96px; background: #191326; border-radius: 6px; padding: 3px; box-sizing: border-box; }
  .cap { font-size: 10px; color: #a996b8; margin-top: 4px; word-break: break-word; }
  .grid { width: 96px; height: 96px; margin: 0 auto; display: grid; grid-template-columns: repeat(16, 1fr); gap: 0.5px; background: #191326; padding: 3px; border-radius: 6px; box-sizing: border-box; }
  .grid span { display: block; aspect-ratio: 1; }
  .grid span.dot { background: transparent; }
  .swatches { margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11px; color: #d6c2e4; }
  .swatch { padding: 2px 7px; border-radius: 5px; font-weight: 800; border: 1px solid #00000040; }
  .story-box { margin-top: 8px; padding: 7px 9px; background: #1d1530; border: 1px solid #493862; border-radius: 7px; font-size: 11px; line-height: 1.5; color: #f3e4d0; }
  .story-box b { color: #ffda93; }
  details { margin-top: 10px; font-size: 12px; color: #d6c2e4; }
  summary { cursor: pointer; color: #ffda93; }
  .cand-group { margin-top: 8px; }
  .cands { display: flex; gap: 8px; margin-top: 4px; flex-wrap: wrap; }
  .cands figure { margin: 0; padding: 4px; background: #1c152c; border: 1px solid #45365b; border-radius: 6px; text-align: center; width: 76px; }
  .cands figure.picked { border-color: #ffda93; box-shadow: 0 0 0 1px #ffda93; }
  .cands img { width: 48px; height: 48px; }
  .cands figcaption { font-size: 9px; color: #bbaac8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
</head>
<body>
  <h1>${manifest.name} · 原生 16×16 近色合并保真预览</h1>
  <p class="sub">保留原生 16×16 像素分辨率，并直接基于每张原图自身做「相近色合并」（每关 3～5 种高辨识度主色）。棋盘图案与原图几乎一模一样，下方士兵直接采用本关主色板，右上角守卫怪 100% 原图显示。</p>
  <div class="cards">${cards}</div>
</body>
</html>`;
}

function parseChapterStory(mdPath) {
  if (!fs.existsSync(mdPath)) return [];
  const text = fs.readFileSync(mdPath, 'utf8');
  return text.split(/\n### /).slice(1).map((block) => {
    const header = block.match(/^第 (\d{3}) 关 · 《([^》]+)》/);
    const cat = block.match(/\*\*收藏分类\*\*：`([a-z]+)`/);
    const item = block.match(/\*\*收藏条目\*\*：(.+)/);
    const guard = block.match(/\*\*右上角守卫怪\*\*：(.+)/);
    const story = block.match(/\*\*通关情节\*\*：(.+)/);
    return {
      id: Number(header[1]),
      title: header[2].trim(),
      category: cat[1].trim(),
      collectionName: item[1].trim(),
      guardName: guard[1].trim(),
      story: story[1].trim()
    };
  });
}

function main() {
  const slug = process.argv[2] || 'ch01';
  const baseDir = path.resolve(__dirname, '..', 'assets_src', slug);
  const manifestPath = path.join(baseDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const storyItems = slug === 'ch01'
    ? parseChapterStory(path.resolve(__dirname, '..', 'docs/story/chapters/chapter-01-morning-woods.md'))
    : [];

  manifest.levels.forEach((lvl, idx) => {
    const idStr = String(lvl.id).padStart(3, '0');
    const customPng = path.join(baseDir, 'custom', 'boards', `${idStr}.png`);
    const pngPath = fs.existsSync(customPng) ? customPng : path.join(baseDir, 'boards', `${idStr}.png`);
    const png = decodePNG(fs.readFileSync(pngPath));
    const res = mergeSimilarColors(png.rgba, png.width, png.height, {
      maxColors: 5,
      minDist: 88,
      minPixels: 4
    });
    if (storyItems[idx]) {
      lvl.title = storyItems[idx].title;
      lvl.category = storyItems[idx].category;
      lvl.collectionName = storyItems[idx].collectionName;
      lvl.guardName = storyItems[idx].guardName;
      lvl.story = storyItems[idx].story;
    }
    lvl.gridSize = 16;
    lvl.board.rows = res.rows;
    lvl.board.palette = res.palette;
    lvl.board.colorCount = res.colorCount;
    lvl.board.filled = res.filled;
    lvl.board.asymmetry = res.asymmetry;
    console.log(`[${idStr}] ${lvl.title} (${lvl.board.subject}): ${res.filled} cells, ${res.colorCount} colors (${Object.values(res.palette).map((p) => p.hex).join(', ')})`);
  });

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(baseDir, 'preview.html'), buildPreviewHtml(manifest), 'utf8');
  console.log(`\nUpdated ${manifestPath} and preview.html!`);
}

main();
