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

// Game's 10-color palette (excluding wild W)
const PALETTE = {
  R: [0xee, 0x82, 0x6f],
  r: [0x8e, 0x35, 0x4a],
  G: [0x91, 0xd3, 0xa2],
  g: [0x31, 0x5d, 0x4f],
  B: [0x8f, 0xb6, 0xed],
  b: [0x3d, 0x51, 0x8c],
  Y: [0xee, 0xc6, 0x72],
  y: [0x8b, 0x60, 0x36],
  V: [0xc2, 0x94, 0xde],
  v: [0x5f, 0x3d, 0x7a]
};

// Pure-Node CRC32 & 16x16 RGBA PNG encoder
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
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, rowOff + 1);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function curlBuffer(url) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-fsSL', '--retry', '2', '--retry-delay', '1', '--max-time', '20', url],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(stdout);
      });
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
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    return zlib.gunzipSync(raw);
  }
  return raw;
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

function nearestPaletteCode(r, g, b) {
  let best = 'R';
  let bestDist = Infinity;
  for (const [code, [pr, pg, pb]] of Object.entries(PALETTE)) {
    const dr = r - pr, dg = g - pg, db = b - pb;
    const dist = dr * dr * 0.30 + dg * dg * 0.59 + db * db * 0.11;
    if (dist < bestDist) {
      bestDist = dist;
      best = code;
    }
  }
  return best;
}

function quantizeToGrid(rgba, targetSize) {
  const rows = [];
  const colorCounts = {};
  let filled = 0;
  for (let ty = 0; ty < targetSize; ty++) {
    let row = '';
    for (let tx = 0; tx < targetSize; tx++) {
      const sx = Math.min(15, Math.floor((tx + 0.5) * 16 / targetSize));
      const sy = Math.min(15, Math.floor((ty + 0.5) * 16 / targetSize));
      const off = (sy * 16 + sx) * 4;
      if (rgba[off + 3] < 100) {
        row += '.';
      } else {
        const code = nearestPaletteCode(rgba[off], rgba[off + 1], rgba[off + 2]);
        row += code;
        colorCounts[code] = (colorCounts[code] || 0) + 1;
        filled++;
      }
    }
    rows.push(row);
  }
  let diff = 0, total = 0;
  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < Math.floor(targetSize / 2); x++) {
      const a = rows[y][x], b = rows[y][targetSize - 1 - x];
      if (a !== '.' || b !== '.') {
        total++;
        if (a !== b) diff++;
      }
    }
  }
  return {
    rows,
    colorCount: Object.keys(colorCounts).length,
    coverage: filled / (targetSize * targetSize),
    asymmetry: total > 0 ? diff / total : 0
  };
}

function findMatchingSubjects(subjects, queries) {
  const scored = new Map();
  queries.forEach((q, qi) => {
    const query = q.toLowerCase().trim();
    const tokens = query.split(/\s+/).filter(Boolean);
    for (let s = 0; s < subjects.length; s++) {
      const subj = subjects[s].toLowerCase();
      if (!subj) continue;
      let score = 0;
      if (subj === query) score += 120;
      else if (subj.includes(query)) score += 75;
      let matched = 0;
      for (const t of tokens) {
        const wordRe = new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
        if (wordRe.test(subj)) { score += 32; matched++; }
        else if (subj.includes(t)) { score += 14; matched++; }
      }
      if (matched === 0) continue;
      if (matched === tokens.length) score += 35;
      score -= qi * 10;
      score -= Math.max(0, subj.length - query.length) * 0.4;
      const prev = scored.get(s);
      if (!prev || score > prev.score) {
        scored.set(s, { subjectId: s, subject: subjects[s], score, query: q });
      }
    }
  });
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, 6);
}

function computeBrightnessStats(rgba) {
  let filled = 0, lumSum = 0, satSum = 0, darkCount = 0;
  for (let i = 0; i < 256; i++) {
    const off = i * 4;
    if (rgba[off + 3] < 100) continue;
    const r = rgba[off], g = rgba[off + 1], b = rgba[off + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    filled++;
    lumSum += lum;
    satSum += sat;
    if (lum < 52) darkCount++;
  }
  if (!filled) return { avgLum: 0, avgSat: 0, darkRatio: 1 };
  return {
    avgLum: lumSum / filled,
    avgSat: satSum / filled,
    darkRatio: darkCount / filled
  };
}

async function selectBestSprites(subjects, subjectStarts, palette, queries, outDir, prefix, targetSize, brightMode = true) {
  const matches = findMatchingSubjects(subjects, queries);
  const candidates = [];
  const sampledIds = new Set();

  for (const m of matches) {
    const start = subjectStarts[m.subjectId];
    const end = subjectStarts[m.subjectId + 1];
    const span = end - start;
    if (span <= 0) continue;
    // Sample up to 12 sprites from the first page of this subject (zero extra network calls per page!)
    const firstPage = Math.floor(start / PAGE_SPRITES);
    const pageEnd = Math.min(end, (firstPage + 1) * PAGE_SPRITES);
    const localSpan = pageEnd - start;
    const sampleCount = Math.min(brightMode ? 12 : 4, localSpan);
    for (let k = 0; k < sampleCount; k++) {
      const spriteId = start + Math.floor((k * localSpan) / sampleCount);
      if (sampledIds.has(spriteId)) continue;
      sampledIds.add(spriteId);
      const page = Math.floor(spriteId / PAGE_SPRITES);
      try {
        const pageBytes = await fetchDataFile(`pages/${page}.bin.z`);
        const rgba = decodeSpriteFromPage(pageBytes, page, spriteId, palette);
        const qStats = quantizeToGrid(rgba, targetSize);
        if (qStats.coverage < 0.18) continue;
        const bStats = computeBrightnessStats(rgba);
        const brightBonus = brightMode
          ? (bStats.avgLum * 0.28 + bStats.avgSat * 36 - bStats.darkRatio * 55)
          : 0;
        const qualityScore = m.score
          + (qStats.coverage >= 0.28 && qStats.coverage <= 0.85 ? 14 : 0)
          + Math.min(6, qStats.colorCount) * 2.5
          + qStats.asymmetry * 10
          + brightBonus;
        candidates.push({
          spriteId,
          subject: m.subject,
          query: m.query,
          rgba,
          qualityScore: Number(qualityScore.toFixed(1)),
          avgLum: Math.round(bStats.avgLum),
          asymmetry: Number(qStats.asymmetry.toFixed(2)),
          coverage: Number(qStats.coverage.toFixed(2)),
          colorCount: qStats.colorCount,
          rows: qStats.rows
        });
      } catch (err) {
        console.warn(`  [warn] page ${page} failed: ${err.message}`);
      }
    }
    if (candidates.length >= 12) break;
  }

  candidates.sort((a, b) => b.qualityScore - a.qualityScore);
  const top = candidates.slice(0, 3);
  return top.map((c, idx) => {
    const candIndex = idx + 1;
    const file = `${prefix}_${candIndex}.png`;
    const buf = encodePNG(16, 16, c.rgba);
    fs.writeFileSync(path.join(outDir, file), buf);
    return { ...c, candIndex, file, buf };
  });
}

function buildPreviewHtml(cfg, manifest) {
  const paletteCss = Object.entries(PALETTE)
    .map(([k, [r, g, b]]) => `.c-${k}{background:rgb(${r},${g},${b});}`)
    .join('\n');

  const cards = manifest.levels.map((lvl) => {
    const idStr = String(lvl.id).padStart(3, '0');
    const gridCells = (lvl.board.rows || []).map((row) =>
      [...row].map((ch) => `<span class="${ch === '.' ? 'c-dot' : 'c-' + ch}"></span>`).join('')
    ).join('');
    const candsHtml = lvl.board.candidates.map((c) =>
      `<figure class="${c.file === lvl.board.selectedCandidate ? 'picked' : ''}">
         <img src="candidates/boards/${c.file}" alt="${c.subject}">
         <figcaption>#${c.candIndex} ${c.subject}</figcaption>
       </figure>`
    ).join('');
    const monCandsHtml = lvl.monster.candidates.map((c) =>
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
            <small>分类：${lvl.category} · 网格：${lvl.gridSize}×${lvl.gridSize} · 非对称度：${Math.round((lvl.board.asymmetry || 0) * 100)}%</small>
          </div>
        </header>
        <div class="main-row">
          <div class="box">
            <label>已选主体 (16×16)</label>
            <img class="big" src="boards/${idStr}.png" alt="">
            <div class="cap">${lvl.board.subject || '未命中'}</div>
          </div>
          <div class="box">
            <label>量化 10 色棋盘 (${lvl.gridSize}×${lvl.gridSize})</label>
            <div class="grid" style="--n:${lvl.gridSize}">${gridCells}</div>
          </div>
          <div class="box">
            <label>已选守卫怪 (16×16)</label>
            <img class="big" src="monsters/${idStr}.png" alt="">
            <div class="cap">${lvl.monster.subject || '未命中'}</div>
          </div>
        </div>
        <details>
          <summary>查看备选候选图（主体 ${lvl.board.candidates.length} 张 / 怪物 ${lvl.monster.candidates.length} 张）</summary>
          <div class="cand-group"><b>主体候选：</b><div class="cands">${candsHtml}</div></div>
          <div class="cand-group"><b>守卫候选：</b><div class="cands">${monCandsHtml}</div></div>
        </details>
      </section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${cfg.name} · 素材挑选与量化预览</title>
<style>
  body { margin: 0; padding: 24px; background: #1d172c; color: #fff2dc; font-family: "PingFang SC", "Microsoft YaHei", sans-serif; }
  h1 { margin: 0 0 6px; color: #ffda93; }
  .sub { color: #bbaac8; margin-bottom: 20px; font-size: 13px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 16px; }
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
  img.big { width: 80px; height: 80px; background: repeating-conic-gradient(#2c2342 0% 25%, #231b36 0% 50%) 50% / 12px 12px; border-radius: 6px; }
  .cap { font-size: 10px; color: #a996b8; margin-top: 4px; word-break: break-word; }
  .grid { width: 80px; height: 80px; margin: 0 auto; display: grid; grid-template-columns: repeat(var(--n), 1fr); gap: 1px; background: #191326; padding: 2px; border-radius: 4px; }
  .grid span { display: block; aspect-ratio: 1; }
  .c-dot { background: #211a31; }
  ${paletteCss}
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
  <h1>${cfg.name} · 自动检索像素素材与 10 色量化预览</h1>
  <p class="sub">数据来源：cfahlgren1/pixel-search (Angais/pixel-art-atlas-1.4m，原生 16×16 透明背景)。如对某关默认选中图不满意，可从下方候选图中复制对应 PNG 覆盖 boards/ 或 monsters/。</p>
  <div class="cards">${cards}</div>
</body>
</html>`;
}

async function main() {
  const configPath = process.argv[2] || path.join(__dirname, 'ch01-queries.json');
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const baseDir = path.resolve(__dirname, '..', 'assets_src', cfg.slug);
  const boardsDir = path.join(baseDir, 'boards');
  const monstersDir = path.join(baseDir, 'monsters');
  const candBoardsDir = path.join(baseDir, 'candidates', 'boards');
  const candMonstersDir = path.join(baseDir, 'candidates', 'monsters');

  [boardsDir, monstersDir, candBoardsDir, candMonstersDir].forEach((d) => fs.mkdirSync(d, { recursive: true }));

  console.log('Loading pixel-search static catalog index (59 KB)...');
  const [subjectsBuf, subjectStartsBuf, paletteBuf] = await Promise.all([
    fetchDataFile('subjects.txt.z'),
    fetchDataFile('catalog-subjects.bin.z'),
    fetchDataFile('palette.bin.z')
  ]);
  const subjects = subjectsBuf.toString('utf8').split('\n');
  const subjectStarts = new Uint32Array(
    subjectStartsBuf.buffer,
    subjectStartsBuf.byteOffset,
    subjectStartsBuf.byteLength / 4
  );
  const palette = new Uint8Array(paletteBuf.buffer, paletteBuf.byteOffset, paletteBuf.byteLength);
  console.log(`Loaded ${subjects.length} subjects & ${palette.length / 3} palette colors.\n`);

  const manifest = {
    chapter: cfg.chapter,
    slug: cfg.slug,
    name: cfg.name,
    source: 'cfahlgren1/pixel-search (Angais/pixel-art-atlas-1.4m)',
    generatedAt: new Date().toISOString(),
    levels: []
  };

  for (const lvl of cfg.levels) {
    const idStr = String(lvl.id).padStart(3, '0');
    const useBright = cfg.brightMode !== false;
    const [boardCands, monsterCands] = await Promise.all([
      selectBestSprites(subjects, subjectStarts, palette, lvl.boardQueries, candBoardsDir, idStr, lvl.gridSize, useBright),
      selectBestSprites(subjects, subjectStarts, palette, lvl.monsterQueries, candMonstersDir, idStr, 10, useBright)
    ]);

    const bestBoard = boardCands[0] || null;
    const bestMonster = monsterCands[0] || null;

    if (bestBoard) fs.writeFileSync(path.join(boardsDir, `${idStr}.png`), bestBoard.buf);
    if (bestMonster) fs.writeFileSync(path.join(monstersDir, `${idStr}.png`), bestMonster.buf);

    console.log(
      `[${idStr}/020] ${lvl.title} | board: ${bestBoard ? `${bestBoard.subject} (asym=${bestBoard.asymmetry}, colors=${bestBoard.colorCount})` : 'NONE'} | monster: ${bestMonster ? bestMonster.subject : 'NONE'}`
    );

    manifest.levels.push({
      id: lvl.id,
      title: lvl.title,
      category: lvl.category,
      collectionName: lvl.collectionName,
      gridSize: lvl.gridSize,
      board: {
        file: bestBoard ? `boards/${idStr}.png` : null,
        selectedCandidate: bestBoard ? bestBoard.file : null,
        spriteId: bestBoard ? bestBoard.spriteId : null,
        subject: bestBoard ? bestBoard.subject : null,
        asymmetry: bestBoard ? bestBoard.asymmetry : 0,
        coverage: bestBoard ? bestBoard.coverage : 0,
        colorCount: bestBoard ? bestBoard.colorCount : 0,
        rows: bestBoard ? bestBoard.rows : [],
        candidates: boardCands.map(({ buf, rgba, rows, ...rest }) => rest)
      },
      monster: {
        file: bestMonster ? `monsters/${idStr}.png` : null,
        selectedCandidate: bestMonster ? bestMonster.file : null,
        spriteId: bestMonster ? bestMonster.spriteId : null,
        subject: bestMonster ? bestMonster.subject : null,
        candidates: monsterCands.map(({ buf, rgba, rows, ...rest }) => rest)
      }
    });
  }

  fs.writeFileSync(path.join(baseDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(baseDir, 'preview.html'), buildPreviewHtml(cfg, manifest), 'utf8');
  console.log(`\nAll 20 levels complete! Saved manifest & preview.html to ${baseDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
