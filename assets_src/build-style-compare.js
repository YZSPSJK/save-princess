const fs = require('fs');
const path = require('path');

const archerSprite = require('../js/archer-sprite.js');
const levels = require('../levels.json');
const level10 = levels.find((l) => l.id === 10);

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>《拯救公主》微信小游戏美术升级 · 三屏实时交互对比台</title>
<style>
  :root {
    --bg-deep: #141218;
    --bg-card: #1e1b24;
    --border-subtle: rgba(255, 236, 200, 0.12);
    --gold: #f0b849;
    --gold-soft: #ffe29a;
    --cream: #f9f3e6;
    --muted: #a3998b;
    --accent-a: #46b886;
    --accent-b: #689bf2;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background:
      radial-gradient(circle at 18% 12%, rgba(240, 184, 73, 0.09), transparent 38%),
      radial-gradient(circle at 82% 18%, rgba(104, 155, 242, 0.09), transparent 42%),
      var(--bg-deep);
    color: var(--cream);
    font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
    min-height: 100vh;
    padding: 24px 20px 56px;
  }
  .topbar {
    max-width: 1340px;
    margin: 0 auto 22px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    background: rgba(30, 27, 36, 0.86);
    border: 1px solid var(--border-subtle);
    border-radius: 18px;
    padding: 16px 22px;
    backdrop-filter: blur(12px);
    box-shadow: 0 16px 40px rgba(0,0,0,0.35);
  }
  .brand h1 {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: 0.5px;
    color: var(--gold-soft);
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .brand p {
    font-size: 13px;
    color: var(--muted);
    margin-top: 4px;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
  }
  .seg-group {
    display: inline-flex;
    background: #121016;
    padding: 4px;
    border-radius: 12px;
    border: 1px solid rgba(255,255,255,0.08);
  }
  .seg-btn {
    background: transparent;
    color: var(--muted);
    border: none;
    padding: 8px 15px;
    font-size: 13px;
    font-weight: 700;
    border-radius: 9px;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .seg-btn:hover { color: var(--cream); }
  .seg-btn.active {
    background: linear-gradient(180deg, #f6c458, #d99326);
    color: #2c1804;
    box-shadow: 0 3px 10px rgba(240, 184, 73, 0.32);
  }
  .action-btn {
    background: rgba(255, 236, 200, 0.08);
    color: var(--gold-soft);
    border: 1px solid rgba(240, 184, 73, 0.35);
    padding: 8px 14px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.16s ease;
  }
  .action-btn:hover {
    background: rgba(240, 184, 73, 0.18);
    transform: translateY(-1px);
  }

  .stage-grid {
    max-width: 1340px;
    margin: 0 auto;
    display: grid;
    grid-template-columns: repeat(3, minmax(340px, 1fr));
    gap: 22px;
    align-items: start;
  }
  @media (max-width: 1160px) {
    .stage-grid { grid-template-columns: 1fr; justify-items: center; }
  }
  .phone-col {
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    border-radius: 22px;
    padding: 16px 16px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-shadow: 0 20px 50px rgba(0,0,0,0.42);
    position: relative;
  }
  .phone-col.featured-a { border-color: rgba(70, 184, 134, 0.45); }
  .phone-col.featured-b { border-color: rgba(104, 155, 242, 0.45); }

  .col-header {
    width: 100%;
    margin-bottom: 12px;
    text-align: left;
  }
  .tag-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  .pill {
    font-size: 11px;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 999px;
    letter-spacing: 0.4px;
  }
  .pill-old { background: rgba(163,153,139,0.18); color: #c7bdb0; }
  .pill-a { background: rgba(70,184,134,0.2); color: #7ef0b8; border: 1px solid rgba(70,184,134,0.4); }
  .pill-b { background: rgba(104,155,242,0.2); color: #9ec2ff; border: 1px solid rgba(104,155,242,0.4); }
  .col-title {
    font-size: 16.5px;
    font-weight: 800;
    color: var(--cream);
  }
  .col-desc {
    font-size: 12px;
    color: var(--muted);
    margin-top: 3px;
    line-height: 1.45;
  }

  .phone-shell {
    width: 376px;
    padding: 8px;
    border-radius: 34px;
    background: linear-gradient(145deg, #2e2a36, #15131a);
    box-shadow:
      inset 0 1px 2px rgba(255,255,255,0.16),
      0 14px 32px rgba(0,0,0,0.55);
    position: relative;
  }
  .screen-wrap {
    width: 360px;
    height: 684px;
    border-radius: 26px;
    overflow: hidden;
    position: relative;
    background: #87cefa;
  }
  canvas {
    display: block;
    width: 360px;
    height: 684px;
    cursor: pointer;
  }
  /* Simulated WeChat Mini-Game Capsule */
  .wx-capsule {
    position: absolute;
    top: 10px;
    right: 12px;
    width: 78px;
    height: 28px;
    border-radius: 14px;
    background: rgba(0, 0, 0, 0.22);
    border: 1px solid rgba(255, 255, 255, 0.28);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: space-around;
    padding: 0 8px;
    pointer-events: none;
    color: #fff;
    font-size: 12px;
    z-index: 5;
  }
  .wx-capsule .div {
    width: 1px;
    height: 14px;
    background: rgba(255,255,255,0.28);
  }

  .highlights {
    width: 100%;
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid rgba(255,255,255,0.07);
    font-size: 12px;
    color: #cfc6b8;
    line-height: 1.6;
  }
  .highlights strong { color: var(--gold-soft); }

  .summary-card {
    max-width: 1340px;
    margin: 26px auto 0;
    background: rgba(30, 27, 36, 0.88);
    border: 1px solid var(--border-subtle);
    border-radius: 18px;
    padding: 20px 24px;
  }
  .summary-card h2 {
    font-size: 16px;
    color: var(--gold-soft);
    margin-bottom: 12px;
  }
  .compare-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  .compare-table th, .compare-table td {
    padding: 10px 12px;
    text-align: left;
    border-bottom: 1px solid rgba(255,255,255,0.07);
  }
  .compare-table th { color: var(--muted); font-weight: 700; }
</style>
</head>
<body>

<div class="topbar">
  <div class="brand">
    <h1>✦ 《拯救公主》美术升级 · 1:1 实机同屏对比台</h1>
    <p>可直接点击下方三台手机内的任意按钮切换页面，或在「战斗页」点击下方弓手实测飞箭拖尾与粒子爆裂反馈</p>
  </div>
  <div class="controls">
    <div class="seg-group">
      <button class="seg-btn active" data-scene="play">② 核心战斗页（差距最明显）</button>
      <button class="seg-btn" data-scene="home">① 游戏首页</button>
      <button class="seg-btn" data-scene="chapters">③ 故事书架页</button>
    </div>
    <button class="action-btn" id="fireDemoBtn">🏹 齐射一轮看特效</button>
    <button class="action-btn" id="zoomBoardBtn">🔍 放大看棋盘材质</button>
  </div>
</div>

<div class="stage-grid">
  <!-- Column 0: Current Programmer Art -->
  <div class="phone-col">
    <div class="col-header">
      <div class="tag-row">
        <span class="pill pill-old">BEFORE · 当前版本</span>
        <span style="font-size:11px;color:#8e8579">直角色块原型风</span>
      </div>
      <div class="col-title">当前原版（参考基准）</div>
      <div class="col-desc">全屏 90° 尖角 1px 细线框、纯平单色方格、横条色块天空、单薄无描边黑体字。</div>
    </div>
    <div class="phone-shell">
      <div class="screen-wrap">
        <div class="wx-capsule"><span>•••</span><span class="div"></span><span>◎</span></div>
        <canvas id="cv-legacy" width="720" height="1368"></canvas>
      </div>
    </div>
    <div class="highlights">
      • <strong>问题点</strong>：棋盘像表格填色，按钮缺乏可点击立体感，背景和方块人公主显得粗糙廉价。
    </div>
  </div>

  <!-- Column 1: Style A - Handcrafted Papercraft Storybook & Enamel Tiles -->
  <div class="phone-col featured-a">
    <div class="col-header">
      <div class="tag-row">
        <span class="pill pill-a">方案 A · 破除同质化升级版</span>
        <span style="font-size:11px;color:#7ef0b8">高亲和度 · 独特手作质感</span>
      </div>
      <div class="col-title">手工纸雕绘本 × 温润珐琅块</div>
      <div class="col-desc">不做烂大街塑料果冻风！紧扣“翻开立体童话书”设定，层叠剪纸光影森林 + 手缝羊皮纸 + 温润立体釉面拼豆瓷砖。</div>
    </div>
    <div class="phone-shell">
      <div class="screen-wrap">
        <div class="wx-capsule"><span>•••</span><span class="div"></span><span>◎</span></div>
        <canvas id="cv-styleA" width="720" height="1368"></canvas>
      </div>
    </div>
    <div class="highlights">
      • <strong>差异化亮点</strong>：燕尾烫金丝带横幅、车缝虚线羊皮纸、圆润釉面高光珐琅块、丁达尔斜射阳光与飘浮花粉、手绘感圆润公主。
    </div>
  </div>

  <!-- Column 2: Style B - HD-2D High-Craft Fantasy Pixel Art -->
  <div class="phone-col featured-b">
    <div class="col-header">
      <div class="tag-row">
        <span class="pill pill-b">方案 B · 独立游戏精品感</span>
        <span style="font-size:11px;color:#9ec2ff">纯正像素 · 宝石切面光影</span>
      </div>
      <div class="col-title">高精奇幻像素 × 切面晶石块</div>
      <div class="col-desc">致敬《星露谷》《星之海》高精像素美学：抖动渐变云海松林、黄铜铆钉木牌边框、四切面立体像素晶石与萤火粒子。</div>
    </div>
    <div class="phone-shell">
      <div class="screen-wrap">
        <div class="wx-capsule"><span>•••</span><span class="div"></span><span>◎</span></div>
        <canvas id="cv-styleB" width="720" height="1368"></canvas>
      </div>
    </div>
    <div class="highlights">
      • <strong>差异化亮点</strong>：全套像素画风 100% 统一不割裂、四角黄铜铆钉 RPG 卷轴框、晶莹四切面宝石像素块、像素流光箭迹。
    </div>
  </div>
</div>

<div class="summary-card">
  <h2>💡 为什么这两个升级方案都不会“廉价”或“烂大街”？怎么选？</h2>
  <table class="compare-table">
    <thead>
      <tr>
        <th>对比维度</th>
        <th>方案 A：手工纸雕绘本 × 温润珐琅块</th>
        <th>方案 B：高精奇幻像素 × 切面晶石块</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>如何避免同质化</strong></td>
        <td>避开廉价页游的高饱和荧光果冻框，采用<strong>立体剪纸景深 + 手工车缝线羊皮纸 + 温润拼豆珐琅釉面</strong>，与你原有的「翻阅故事书」架构天衣无缝。</td>
        <td>国内微信小游戏里粗制滥造的很多，但真正做到<strong>抖动光影天空 + 黄铜铆钉木框 + 四切面宝石像素块</strong>的精品独立像素风极少，辨识度拉满。</td>
      </tr>
      <tr>
        <td><strong>核心受众吸引力</strong></td>
        <td><strong>泛用户通吃（尤其女性、亲子、轻度休闲玩家转化率极高）</strong>，微信社交分享卡片第一眼非常治愈讨喜。</td>
        <td><strong>核心玩家与年轻怀旧群体最爱</strong>，与游戏本身的“像素画收集图鉴”概念天然合一，风格零割裂。</td>
      </tr>
      <tr>
        <td><strong>微信包体增量</strong></td>
        <td><strong>几乎 0 KB 增量</strong>（多层剪纸光影与材质支持离屏烘焙，也可混合少量绘本原画，主包稳稳 &lt; 1.5MB）。</td>
        <td><strong>几乎 0 KB 增量</strong>（180×253 原生像素离屏烘焙，锐利不糊，主包 &lt; 1.2MB）。</td>
      </tr>
    </tbody>
  </table>
</div>

<script>
const ARCHER_DATA = ${JSON.stringify(archerSprite)};
const SAMPLE_LEVEL = ${JSON.stringify(level10)};

const W = 360, H = 684, DPR = 2;
let currentScene = 'play'; // 'home' | 'play' | 'chapters'
let zoomBoard = false;
let demoProjectiles = [];
let demoParticles = [];
let pressedBtnId = null;
let pressedUntil = 0;

// Pre-bake archer offscreen sprites per palette color
const archerCache = {};
function getArcherCanvas(light, main, dark) {
  const key = light + '|' + main + '|' + dark;
  if (archerCache[key]) return archerCache[key];
  const c = document.createElement('canvas');
  c.width = ARCHER_DATA.size;
  c.height = ARCHER_DATA.size;
  const xctx = c.getContext('2d');
  for (const [x, y, w, tok] of ARCHER_DATA.runs) {
    xctx.fillStyle = tok === '$L' ? light : (tok === '$M' ? main : (tok === '$D' ? dark : tok));
    xctx.fillRect(x, y, w, 1);
  }
  archerCache[key] = c;
  return c;
}

// ============================================================================
// OFF-SCREEN BACKGROUND BAKERS (Legacy vs Style A Papercraft vs Style B HD-Pixel)
// ============================================================================
const bgCache = {};

function getLegacyBg() {
  if (bgCache.legacy) return bgCache.legacy;
  const c = document.createElement('canvas');
  c.width = W; c.height = 506;
  const g = c.getContext('2d');
  const bands = [[0,64,'#7ac7f6'],[64,66,'#96d6fa'],[130,70,'#b7e5fd'],[200,74,'#d6f1ff'],[274,78,'#eef9ff'],[352,74,'#f5fae6'],[426,80,'#d8f0c8']];
  bands.forEach(([y,h,col]) => { g.fillStyle = col; g.fillRect(0, y, 360, h); });
  g.fillStyle = '#fff5c2'; g.fillRect(12, 108, 30, 30);
  g.fillStyle = '#ffe484'; g.fillRect(16, 112, 22, 22);
  [[8,168,42,12],[308,136,44,12],[304,248,48,14]].forEach(([cx,cy,cw,ch]) => {
    g.fillStyle = '#fff'; g.fillRect(cx, cy+4, cw, ch-4); g.fillRect(cx+7, cy, cw-14, ch-2);
  });
  [[0,390,110,116],[82,376,130,130],[186,384,120,122],[270,370,90,136]].forEach(([x,y,w,h]) => {
    g.fillStyle = '#a6de9f'; g.fillRect(x, y+6, w, h);
    g.fillStyle = '#b9e8b0'; g.fillRect(x+10, y, w-20, 10);
  });
  [[0,420,128,86],[108,410,144,96],[234,416,126,90]].forEach(([x,y,w,h]) => {
    g.fillStyle = '#84cf86'; g.fillRect(x, y+5, w, h);
  });
  g.fillStyle = '#6cc273'; g.fillRect(0, 460, 360, 46);
  g.fillStyle = '#5cb565'; g.fillRect(0, 484, 360, 22);
  bgCache.legacy = c;
  return c;
}

function getStyleABg() {
  if (bgCache.styleA) return bgCache.styleA;
  const c = document.createElement('canvas');
  c.width = W * 2; c.height = 506 * 2;
  const g = c.getContext('2d');
  g.scale(2, 2);

  // 1. Warm gouache morning sky gradient
  const sky = g.createLinearGradient(0, 0, 0, 430);
  sky.addColorStop(0, '#5eb5e8');
  sky.addColorStop(0.35, '#98dbf7');
  sky.addColorStop(0.72, '#dff6e8');
  sky.addColorStop(1, '#fff7d6');
  g.fillStyle = sky;
  g.fillRect(0, 0, 360, 506);

  // 2. Soft glowing sun halo
  const sunG = g.createRadialGradient(52, 92, 6, 52, 92, 110);
  sunG.addColorStop(0, 'rgba(255, 252, 224, 0.95)');
  sunG.addColorStop(0.28, 'rgba(255, 236, 162, 0.55)');
  sunG.addColorStop(1, 'rgba(255, 236, 162, 0)');
  g.fillStyle = sunG;
  g.fillRect(0, 0, 220, 240);

  // 3. Soft papercraft clouds with drop shadow
  const drawPaperCloud = (cx, cy, s) => {
    g.save();
    g.shadowColor = 'rgba(42, 92, 128, 0.14)';
    g.shadowBlur = 8;
    g.shadowOffsetY = 4;
    g.fillStyle = '#fffdf7';
    g.beginPath();
    g.arc(cx, cy, 16 * s, 0, Math.PI * 2);
    g.arc(cx + 15 * s, cy - 4 * s, 19 * s, 0, Math.PI * 2);
    g.arc(cx + 33 * s, cy + 1 * s, 14 * s, 0, Math.PI * 2);
    g.arc(cx - 13 * s, cy + 3 * s, 12 * s, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  drawPaperCloud(305, 86, 0.95);
  drawPaperCloud(38, 152, 0.78);

  // 4. Distant fairytale ivory castle silhouette on mist hill
  g.save();
  g.fillStyle = '#b9e0d4';
  g.beginPath();
  g.moveTo(0, 360);
  g.bezierCurveTo(90, 318, 220, 312, 360, 352);
  g.lineTo(360, 506); g.lineTo(0, 506); g.closePath();
  g.fill();

  // Castle spires
  g.fillStyle = '#eef5ec';
  g.fillRect(288, 286, 28, 52);
  g.fillRect(276, 302, 12, 36);
  g.fillRect(316, 298, 12, 40);
  g.fillStyle = '#7eb5c4';
  const cone = (x, y, w, h) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + w/2, y - h); g.lineTo(x + w, y); g.closePath(); g.fill(); };
  cone(286, 286, 32, 26);
  cone(274, 302, 16, 16);
  cone(314, 298, 16, 18);
  g.restore();

  // 5. Layered papercraft hills with tactile elevation shadows
  const hillLayer = (pts, topCol, botCol, shadowAlpha) => {
    g.save();
    g.shadowColor = 'rgba(22, 58, 38, ' + shadowAlpha + ')';
    g.shadowBlur = 12;
    g.shadowOffsetY = -3;
    const grd = g.createLinearGradient(0, pts[1], 0, 506);
    grd.addColorStop(0, topCol);
    grd.addColorStop(1, botCol);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, pts[0]);
    g.bezierCurveTo(95, pts[1], 165, pts[2], 255, pts[3]);
    g.bezierCurveTo(310, pts[4], 340, pts[5], 360, pts[6]);
    g.lineTo(360, 506); g.lineTo(0, 506); g.closePath();
    g.fill();
    g.restore();
  };
  hillLayer([382, 344, 392, 356, 342, 366, 362], '#95d69c', '#6fb87c', 0.16);
  hillLayer([418, 392, 428, 402, 386, 412, 406], '#76c479', '#4fa35b', 0.22);

  // Cute papercraft round trees on ridges
  const drawPaperTree = (tx, ty, r, col1, col2) => {
    g.save();
    g.fillStyle = '#6e472b';
    g.fillRect(tx - 2, ty, 4, r + 6);
    g.shadowColor = 'rgba(20,52,30,0.22)';
    g.shadowBlur = 6; g.shadowOffsetY = 3;
    g.fillStyle = col1;
    g.beginPath(); g.arc(tx, ty - 2, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = col2;
    g.beginPath(); g.arc(tx - r * 0.25, ty - r * 0.28, r * 0.65, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  drawPaperTree(22, 404, 15, '#4da35a', '#7be084');
  drawPaperTree(48, 414, 11, '#3f8f4d', '#68cc73');
  drawPaperTree(336, 398, 16, '#4da35a', '#7be084');
  drawPaperTree(312, 412, 11, '#3f8f4d', '#68cc73');

  // 6. Sunlit foreground meadow + volumetric sunbeams
  const lawn = g.createLinearGradient(0, 452, 0, 506);
  lawn.addColorStop(0, '#78cf6d');
  lawn.addColorStop(1, '#52ab52');
  g.fillStyle = lawn;
  g.beginPath();
  g.moveTo(0, 458);
  g.quadraticCurveTo(180, 446, 360, 460);
  g.lineTo(360, 506); g.lineTo(0, 506); g.closePath();
  g.fill();

  // Diagonal Tyndall sunbeams
  g.save();
  const beam = g.createLinearGradient(20, 0, 210, 440);
  beam.addColorStop(0, 'rgba(255, 250, 210, 0.22)');
  beam.addColorStop(1, 'rgba(255, 250, 210, 0)');
  g.fillStyle = beam;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(120, 0); g.lineTo(280, 460); g.lineTo(130, 460); g.closePath(); g.fill();
  g.restore();

  // Wildflowers on meadow
  const flCols = ['#fff9e6', '#ff9eb5', '#ffe066', '#b8f2ff'];
  for (let i = 0; i < 20; i++) {
    const fx = (i * 47 + 16) % 340 + 10;
    const fy = 464 + (i * 13) % 28;
    g.fillStyle = flCols[i % flCols.length];
    g.beginPath(); g.arc(fx, fy, 2.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffbe3b';
    g.beginPath(); g.arc(fx, fy, 1, 0, Math.PI * 2); g.fill();
  }

  // Subtle paper grain texture
  g.fillStyle = 'rgba(255, 245, 220, 0.04)';
  for (let y = 0; y < 506; y += 3) {
    for (let x = (y % 6); x < 360; x += 7) g.fillRect(x, y, 1, 1);
  }

  bgCache.styleA = c;
  return c;
}

function getStyleBBg() {
  if (bgCache.styleB) return bgCache.styleB;
  // Native 180x253 pixel art canvas scaled 2x crisp!
  const pw = 180, ph = 253;
  const c = document.createElement('canvas');
  c.width = pw; c.height = ph;
  const g = c.getContext('2d');

  // Bayer 4x4 dithering sky
  const bayer = [[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]];
  const skyStops = ['#2a5ca8', '#3c7ed4', '#5ba4eb', '#8ad0f7', '#c4f0e8', '#e8f7d4'];
  for (let y = 0; y < 200; y++) {
    const pos = (y / 200) * (skyStops.length - 1);
    const idx = Math.min(skyStops.length - 2, Math.floor(pos));
    const frac = pos - idx;
    for (let x = 0; x < pw; x++) {
      const threshold = (bayer[y % 4][x % 4] + 0.5) / 16;
      g.fillStyle = frac > threshold ? skyStops[idx + 1] : skyStops[idx];
      g.fillRect(x, y, 1, 1);
    }
  }

  // Pixel sun with dithered ring
  const dot = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  for (let dy = -16; dy <= 16; dy++) {
    for (let dx = -16; dx <= 16; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= 9) dot(24 + dx, 48 + dy, 1, 1, '#fffbe0');
      else if (d <= 12) dot(24 + dx, 48 + dy, 1, 1, '#ffe478');
      else if (d <= 16 && (dx + dy) % 2 === 0) dot(24 + dx, 48 + dy, 1, 1, '#fff3b0');
    }
  }

  // Crisp pixel clouds with highlight & blue-grey underside
  const pxCloud = (cx, cy, w) => {
    dot(cx + 4, cy - 4, w - 8, 4, '#ffffff');
    dot(cx + 2, cy - 2, w - 4, 4, '#ffffff');
    dot(cx, cy, w, 5, '#ffffff');
    dot(cx + 1, cy + 4, w - 2, 2, '#b8d8f0');
  };
  pxCloud(128, 38, 38);
  pxCloud(12, 78, 30);
  pxCloud(136, 98, 34);

  // Distant pixel castle & mountain peaks
  for (let x = 0; x < pw; x++) {
    const mh = Math.round(172 - Math.sin(x * 0.045) * 14 - Math.cos(x * 0.09) * 6);
    dot(x, mh, 1, 220 - mh, '#6b9c9e');
    if (x % 2 === 0) dot(x, mh, 1, 2, '#a8d8d0');
  }
  // Pixel spire on right hill
  dot(146, 136, 12, 24, '#d8e2eb');
  dot(148, 136, 4, 24, '#ffffff');
  for (let i = 0; i < 8; i++) dot(145 + i, 136 - i * 1.5, 14 - i * 2, 2, '#4a6ea8');
  dot(151, 142, 2, 4, '#ffda66');

  // Layered pixel pine forest silhouettes
  for (let x = 0; x < pw; x += 6) {
    const ty = 178 + ((x * 7) % 11);
    for (let r = 0; r < 5; r++) {
      dot(x - r, ty + r * 3, r * 2 + 3, 3, r < 2 ? '#58ab6e' : '#377a52');
    }
    dot(x, ty + 15, 2, 30, '#26543c');
  }

  // Rich pixel meadow turf with rim highlight
  dot(0, 206, pw, 47, '#3c8f4e');
  dot(0, 206, pw, 4, '#7be072');
  dot(0, 210, pw, 5, '#58b85a');
  for (let x = 0; x < pw; x += 3) {
    if ((x * 13) % 5 === 0) dot(x, 205, 2, 1, '#a6f78b');
    if ((x * 17) % 7 === 0) dot(x, 214 + (x % 24), 2, 2, '#2d703d');
  }
  // Pixel flowers
  const pFlowers = ['#ff7597', '#ffe052', '#ffffff', '#8ce8ff'];
  for (let i = 0; i < 24; i++) {
    const fx = (i * 23 + 7) % (pw - 8) + 4;
    const fy = 216 + (i * 11) % 26;
    dot(fx, fy, 2, 2, pFlowers[i % pFlowers.length]);
    dot(fx, fy + 2, 1, 2, '#286638');
  }

  bgCache.styleB = c;
  return c;
}

// ============================================================================
// DRAWING HELPERS FOR THE 3 STYLES
// ============================================================================
function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function pixelBevelBox(ctx, x, y, w, h, bg, borderDark, borderLight, rivet = false) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  // Drop shadow
  ctx.fillStyle = 'rgba(14, 9, 22, 0.36)';
  ctx.fillRect(x + 2, y + 3, w - 2, h - 1);
  // Outer notched pixel border
  ctx.fillStyle = borderDark;
  ctx.fillRect(x + 2, y, w - 4, h);
  ctx.fillRect(x, y + 2, w, h - 4);
  // Inner highlight rim
  ctx.fillStyle = borderLight;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  // Main body
  ctx.fillStyle = bg;
  ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  if (rivet && w >= 48 && h >= 28) {
    ctx.fillStyle = '#f5c24c';
    [[x + 5, y + 5], [x + w - 7, y + 5], [x + 5, y + h - 7], [x + w - 7, y + h - 7]].forEach(([rx, ry]) => {
      ctx.fillRect(rx, ry, 2, 2);
    });
  }
}

function drawStyledText(ctx, style, str, x, y, size, fill, align = 'center', stroke = null, strokeW = 3, maxW = 340) {
  ctx.save();
  const fontFam = style === 'styleB'
    ? '"PingFang SC", "Microsoft YaHei", monospace'
    : '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  ctx.font = '800 ' + size + 'px ' + fontFam;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (style === 'legacy') {
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.fillStyle = fill;
    ctx.fillText(str, x, y, maxW);
    ctx.restore();
    return;
  }
  if (stroke) {
    if (style === 'styleB') {
      ctx.fillStyle = stroke;
      ctx.fillText(str, x, y + 1.6, maxW);
    }
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeW;
    ctx.strokeText(str, x, y, maxW);
  }
  ctx.fillStyle = fill;
  ctx.fillText(str, x, y, maxW);
  ctx.restore();
}

function drawCard(ctx, style, x, y, w, h, opts = {}) {
  if (style === 'legacy') {
    ctx.fillStyle = opts.bg || 'rgba(255, 250, 238, 0.94)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = opts.border || '#cfa26b';
    ctx.lineWidth = opts.lw || 1.5;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    return;
  }
  if (style === 'styleA') {
    ctx.save();
    ctx.shadowColor = 'rgba(56, 34, 12, 0.18)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    roundRectPath(ctx, x, y, w, h, opts.r || 14);
    const grd = ctx.createLinearGradient(x, y, x, y + h);
    grd.addColorStop(0, opts.bgTop || '#fffdf7');
    grd.addColorStop(1, opts.bgBot || '#f7ebd4');
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, x, y, w, h, opts.r || 14);
    ctx.strokeStyle = opts.border || '#cfa063';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (opts.stitched && w > 80 && h > 40) {
      ctx.save();
      roundRectPath(ctx, x + 5, y + 5, w - 10, h - 10, Math.max(6, (opts.r || 14) - 4));
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(186, 136, 74, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    return;
  }
  // styleB: HD Pixel RPG Frame
  pixelBevelBox(ctx, x, y, w, h, opts.bg || '#f9eed8', '#4a2c14', '#e0b36e', opts.rivet !== false);
}

function drawButton(ctx, style, hitList, id, label, x, y, w, h, onClick, opts = {}) {
  const isPressed = pressedBtnId === id && performance.now() < pressedUntil;
  const pressY = isPressed ? 2.5 : 0;
  hitList.push({ id, x, y, w, h, onClick });

  if (style === 'legacy') {
    ctx.fillStyle = opts.primary ? '#ffb946' : '#fff7e6';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = opts.primary ? '#b86812' : '#cfa26b';
    ctx.lineWidth = opts.primary ? 1.5 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    drawStyledText(ctx, 'legacy', label, x + w / 2, y + h / 2, opts.fontSize || 12, opts.primary ? '#3d2108' : '#3d2817');
    return;
  }

  if (style === 'styleA') {
    const r = Math.min(12, h / 2);
    const lip = isPressed ? 1.5 : 4;
    // 3D bottom lip
    ctx.fillStyle = opts.primary ? '#b56314' : (opts.green ? '#2a7a4c' : '#b88c58');
    roundRectPath(ctx, x, y + pressY + lip, w, h - 2, r);
    ctx.fill();

    // Main tactile cap
    const capG = ctx.createLinearGradient(x, y + pressY, x, y + pressY + h - 2);
    if (opts.primary) {
      capG.addColorStop(0, '#ffd966');
      capG.addColorStop(1, '#f29b2e');
    } else if (opts.green) {
      capG.addColorStop(0, '#72de95');
      capG.addColorStop(1, '#3eb068');
    } else {
      capG.addColorStop(0, '#fffdf7');
      capG.addColorStop(1, '#f3e1c0');
    }
    ctx.fillStyle = capG;
    roundRectPath(ctx, x, y + pressY, w, h - 2, r);
    ctx.fill();
    ctx.strokeStyle = opts.primary ? '#9e510c' : '#b88954';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Top glossy crescent highlight
    ctx.save();
    roundRectPath(ctx, x + 3, y + pressY + 2, w - 6, (h - 4) * 0.42, Math.max(4, r - 2));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fill();
    ctx.restore();

    drawStyledText(
      ctx, 'styleA', label, x + w / 2, y + pressY + (h - 2) / 2 + 0.5,
      opts.fontSize || 12.5,
      opts.primary ? '#fffdf5' : '#4a2c11',
      'center',
      opts.primary ? '#7a3905' : null,
      3, w - 12
    );
    return;
  }

  // styleB: Tactile Pixel RPG Button
  const bx = Math.round(x), by = Math.round(y + pressY), bw = Math.round(w), bh = Math.round(h);
  const shadowH = isPressed ? 1 : 3;
  ctx.fillStyle = '#261509';
  ctx.fillRect(bx + 2, by + shadowH + 1, bw - 4, bh - 2);
  ctx.fillRect(bx + 1, by + shadowH, bw - 2, bh - 2);

  ctx.fillStyle = opts.primary ? '#8f430a' : '#6e4927';
  ctx.fillRect(bx + 2, by, bw - 4, bh - 2);
  ctx.fillRect(bx, by + 2, bw, bh - 6);

  ctx.fillStyle = opts.primary ? '#ffb838' : '#faecd2';
  ctx.fillRect(bx + 2, by + 2, bw - 4, bh - 6);
  // Pixel top highlight & bottom shade
  ctx.fillStyle = opts.primary ? '#ffe885' : '#ffffff';
  ctx.fillRect(bx + 3, by + 2, bw - 6, 2);
  ctx.fillStyle = opts.primary ? '#d97c18' : '#dfc69e';
  ctx.fillRect(bx + 3, by + bh - 6, bw - 6, 2);

  drawStyledText(
    ctx, 'styleB', label, bx + bw / 2, by + (bh - 2) / 2,
    opts.fontSize || 12,
    opts.primary ? '#fff9e6' : '#3b210d',
    'center',
    opts.primary ? '#592504' : null,
    2.6, bw - 10
  );
}

// ============================================================================
// PRINCESS, RIBBON & WATCHTOWER RENDERERS PER STYLE
// ============================================================================
function drawPrincessupgraded(ctx, style, cx, cy, scale = 1, now = 0) {
  if (style === 'legacy') {
    // Original blocky 30x34 programmer-art princess
    const s = 1.9 * scale;
    const ox = cx - 15 * s, oy = cy - 17 * s;
    const r = (col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(ox + x * s, oy + y * s, w * s, h * s); };
    r('#854052', 8, 7, 14, 15);
    r('#ffcf9e', 10, 9, 10, 8);
    r('#37233d', 12, 12, 1, 2); r('#37233d', 17, 12, 1, 2);
    r('#e68184', 11, 14, 2, 1); r('#e68184', 17, 14, 2, 1);
    r('#6ec47f', 10, 18, 10, 7); r('#6ec47f', 8, 23, 14, 6);
    r('#ffda93', 10, 4, 10, 3);
    return;
  }

  if (style === 'styleA') {
    // Handcrafted Storybook Chibi Princess (smooth vector curves + soft shading)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    // Soft ground shadow
    ctx.fillStyle = 'rgba(42, 72, 44, 0.22)';
    ctx.beginPath(); ctx.ellipse(0, 30, 20, 5, 0, 0, Math.PI * 2); ctx.fill();

    // Back chestnut hair curls
    ctx.fillStyle = '#6e3842';
    ctx.beginPath(); ctx.arc(0, -4, 18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-13, 8, 10, 0, Math.PI * 2); ctx.arc(13, 8, 10, 0, Math.PI * 2); ctx.fill();

    // Flowing emerald-mint ballgown
    const dressG = ctx.createLinearGradient(0, 6, 0, 30);
    dressG.addColorStop(0, '#7de398');
    dressG.addColorStop(1, '#3ca362');
    ctx.fillStyle = dressG;
    ctx.beginPath();
    ctx.moveTo(-8, 6);
    ctx.quadraticCurveTo(-22, 22, -20, 29);
    ctx.quadraticCurveTo(0, 33, 20, 29);
    ctx.quadraticCurveTo(22, 22, 8, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#266b3f'; ctx.lineWidth = 1.4; ctx.stroke();

    // Cream lace apron & gold waist ribbon
    ctx.fillStyle = '#fff9e8';
    ctx.beginPath(); ctx.moveTo(-5, 8); ctx.quadraticCurveTo(0, 29, 8, 28); ctx.lineTo(-8, 28); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd15c';
    ctx.fillRect(-8, 9, 16, 3.5);

    // Cute round face
    ctx.fillStyle = '#ffe0c2';
    ctx.beginPath(); ctx.arc(0, -5, 13, 0, Math.PI * 2); ctx.fill();
    // Rosy cheeks
    ctx.fillStyle = 'rgba(255, 130, 150, 0.55)';
    ctx.beginPath(); ctx.ellipse(-7, -2, 3.2, 2, 0, 0, Math.PI * 2); ctx.ellipse(7, -2, 3.2, 2, 0, 0, Math.PI * 2); ctx.fill();
    // Sparkling big eyes
    ctx.fillStyle = '#36202e';
    ctx.beginPath(); ctx.ellipse(-4.8, -5, 2.1, 2.8, 0, 0, Math.PI * 2); ctx.ellipse(4.8, -5, 2.1, 2.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(-5.4, -6, 0.9, 0, Math.PI * 2); ctx.arc(4.2, -6, 0.9, 0, Math.PI * 2); ctx.fill();
    // Gentle smile
    ctx.strokeStyle = '#a85258'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(0, -3, 2.5, 0.2, Math.PI - 0.2); ctx.stroke();

    // Front bangs
    ctx.fillStyle = '#8c4854';
    ctx.beginPath();
    ctx.arc(0, -10, 13, Math.PI, 0);
    ctx.quadraticCurveTo(6, -8, 0, -12);
    ctx.quadraticCurveTo(-6, -8, -13, -10);
    ctx.fill();

    // Golden Tiara Crown
    ctx.fillStyle = '#ffd859';
    ctx.strokeStyle = '#9e5d10'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-9, -17); ctx.lineTo(-7, -25); ctx.lineTo(-2, -20);
    ctx.lineTo(0, -28); ctx.lineTo(2, -20); ctx.lineTo(7, -25); ctx.lineTo(9, -17);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff5e7e';
    ctx.beginPath(); ctx.arc(0, -21, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }

  // styleB: High-craft 24x28 crisp pixel princess sprite
  const rows = [
    ".........YYYY.........",
    "........YYRYYY........",
    ".......YYYYYYYY.......",
    "......ooHHHHHHoo......",
    ".....oHHHHHHHHHHo.....",
    "....oHHHHSSSSHHHHo....",
    "....oHHSSSSSSSSHHo....",
    "....oHSSKSSSSKSSHo....",
    "....oHSSKSSSSKSSHo....",
    "....oHSSPSSSSPSSHo....",
    ".....oHSSSSSSSSHo.....",
    ".....ooHGGGGGGHoo.....",
    "....oHHGGGGGGGGHHo....",
    "....oSSGGGGGGGGSSo....",
    ".....ooYYYYYYYYoo.....",
    "....oGGGGWWWWGGGGo....",
    "...oGGGGGWWWWGGGGGo...",
    "..oGGGGGGWWWWWWGGGGo..",
    "..oDDDDGGWWWWWWGGDDo..",
    "..oDDDDDDDDDDDDDDDDo..",
    "...oooooooooooooooo..."
  ];
  const pal = { o:'#261726', Y:'#ffd852', R:'#ff5277', H:'#8a4252', S:'#ffd8b8', K:'#2e1c2b', P:'#ff94a8', G:'#58c476', D:'#389456', W:'#fff8e6' };
  const ps = 2.6 * scale;
  const sx = cx - (rows[0].length * ps) / 2;
  const sy = cy - (rows.length * ps) / 2;
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const c = pal[rows[y][x]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(sx + x * ps, sy + y * ps, Math.ceil(ps), Math.ceil(ps));
    }
  }
}

function drawRibbonTitle(ctx, style, title, cx, cy, w) {
  if (style === 'styleA') {
    ctx.save();
    // Ribbon swallowtail ends
    ctx.fillStyle = '#c4711b';
    ctx.beginPath();
    ctx.moveTo(cx - w/2 - 16, cy - 10); ctx.lineTo(cx - w/2 + 4, cy - 10); ctx.lineTo(cx - w/2 + 4, cy + 16);
    ctx.lineTo(cx - w/2 - 16, cy + 16); ctx.lineTo(cx - w/2 - 8, cy + 3); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + w/2 + 16, cy - 10); ctx.lineTo(cx + w/2 - 4, cy - 10); ctx.lineTo(cx + w/2 - 4, cy + 16);
    ctx.lineTo(cx + w/2 + 16, cy + 16); ctx.lineTo(cx + w/2 + 8, cy + 3); ctx.closePath(); ctx.fill();

    // Main curved warm ribbon
    ctx.shadowColor = 'rgba(62, 32, 8, 0.25)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
    const rg = ctx.createLinearGradient(cx, cy - 16, cx, cy + 14);
    rg.addColorStop(0, '#ffdf78');
    rg.addColorStop(1, '#e89428');
    ctx.fillStyle = rg;
    roundRectPath(ctx, cx - w/2, cy - 16, w, 30, 8);
    ctx.fill();
    ctx.strokeStyle = '#8f490a'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    drawStyledText(ctx, 'styleA', title, cx, cy - 1, 21, '#fffdf5', 'center', '#5c2c06', 4);
    return;
  }
  if (style === 'styleB') {
    pixelBevelBox(ctx, cx - w/2, cy - 16, w, 32, '#8c4416', '#2e1405', '#f5c258', true);
    drawStyledText(ctx, 'styleB', title, cx, cy, 20, '#ffe885', 'center', '#2e1405', 3.5);
  }
}

// ============================================================================
// CORE PUZZLE BOARD CELL RENDERER (WHERE 80% OF VISUAL MAGIC HAPPENS!)
// ============================================================================
function drawPuzzleCell(ctx, style, px, py, step, tone, hasVine, shieldDir) {
  if (style === 'legacy') {
    ctx.fillStyle = tone.main;
    ctx.fillRect(px, py, step - 0.4, step - 0.4);
    ctx.strokeStyle = 'rgba(42, 30, 24, 0.34)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(px + 0.3, py + 0.3, step - 1, step - 1);
    if (hasVine) {
      ctx.strokeStyle = '#257d3e'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(px+1, py+step-1); ctx.lineTo(px+step-1, py+1);
      ctx.moveTo(px+1, py+1); ctx.lineTo(px+step-1, py+step-1); ctx.stroke();
    }
    if (shieldDir) {
      ctx.fillStyle = '#ffe28a';
      ctx.fillRect(px, py, step - 0.4, 3);
      ctx.fillRect(px, py + step - 3.4, step - 0.4, 3);
      ctx.fillRect(px, py, 3, step - 0.4);
    }
    return;
  }

  if (style === 'styleA') {
    // Handcrafted Glazed Enamel / Tactile Ceramic Tile!
    const pad = 0.55;
    const x = px + pad, y = py + pad, s = step - pad * 2;
    const r = Math.max(2.2, s * 0.24);

    // 1. Ceramic 3D bottom thickness
    ctx.fillStyle = tone.dark;
    roundRectPath(ctx, x, y + 1.2, s, s - 0.6, r);
    ctx.fill();

    // 2. Smooth enamel top cap
    ctx.fillStyle = tone.main;
    roundRectPath(ctx, x, y, s, s - 1.3, r);
    ctx.fill();

    // 3. Soft upper glaze rim & specular dot
    ctx.fillStyle = tone.light;
    roundRectPath(ctx, x + 1.1, y + 0.9, s - 2.2, (s - 2) * 0.36, r * 0.6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.beginPath();
    ctx.arc(x + s * 0.28, y + s * 0.26, Math.max(0.9, s * 0.09), 0, Math.PI * 2);
    ctx.fill();

    if (hasVine) {
      ctx.save();
      ctx.strokeStyle = '#1f783b'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(x + 1, y + s - 2); ctx.quadraticCurveTo(x + s * 0.5, y + s * 0.3, x + s - 1, y + 1); ctx.stroke();
      ctx.fillStyle = '#7bf283';
      ctx.beginPath(); ctx.ellipse(x + s * 0.35, y + s * 0.35, 2.6, 1.5, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + s * 0.68, y + s * 0.65, 2.6, 1.5, 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (shieldDir) {
      ctx.strokeStyle = '#ffd859'; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x + s - 1, y + 1); ctx.lineTo(x + 1, y + 1); ctx.lineTo(x + 1, y + s - 1); ctx.lineTo(x + s - 1, y + s - 1);
      ctx.stroke();
    }
    return;
  }

  // styleB: Crisp 4-Faceted Pixel Gem!
  const x = Math.round(px), y = Math.round(py), s = Math.max(6, Math.round(step) - 1);
  // Dark pixel outline
  ctx.fillStyle = '#1f1629';
  ctx.fillRect(x, y, s, s);
  // Bottom/right shadow bevel
  ctx.fillStyle = tone.dark;
  ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
  // Top/left bright bevel
  ctx.fillStyle = tone.light;
  ctx.fillRect(x + 1, y + 1, s - 3, s - 3);
  // Center gem face
  ctx.fillStyle = tone.main;
  ctx.fillRect(x + 2, y + 2, s - 4, s - 4);
  // 1px pure white diamond glint
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 2, y + 2, 2, 2);

  if (hasVine) {
    ctx.fillStyle = '#1c6b36';
    ctx.fillRect(x + 1, y + Math.floor(s/2) - 1, s - 2, 3);
    ctx.fillStyle = '#82f57a';
    ctx.fillRect(x + 2, y + Math.floor(s/2) - 1, 3, 2);
    ctx.fillRect(x + s - 5, y + Math.floor(s/2), 3, 2);
  }
  if (shieldDir) {
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(x, y, s, 2);
    ctx.fillRect(x, y + s - 2, s, 2);
    ctx.fillRect(x, y, 2, s);
  }
}

// ============================================================================
// SCENE 1: HOME SCREEN
// ============================================================================
function renderHomeScene(ctx, style, hitList, now) {
  const bob = Math.sin(now / 420) * 2.5;

  // CADPA 8+ Badge
  ctx.save();
  roundRectPath(ctx, 16, 16, 42, 52, style === 'styleB' ? 3 : 7);
  ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.strokeStyle = '#32993d'; ctx.lineWidth = 1.5; ctx.stroke();
  roundRectPath(ctx, 18.5, 18.5, 37, 33, style === 'styleB' ? 2 : 4.5);
  ctx.fillStyle = '#3eb249'; ctx.fill();
  drawStyledText(ctx, style, '8+', 37, 36, 18, '#ffffff', 'center', style === 'legacy' ? null : '#1d6e27', 2.5);
  drawStyledText(ctx, 'legacy', '适龄提示', 37, 60, 8, '#243026');
  ctx.restore();

  // Title & Crown
  if (style === 'legacy') {
    drawCard(ctx, 'legacy', W/2 - 28, 18, 56, 56, { bg: '#fff7e0', border: '#d99a38', lw: 2 });
    ctx.fillStyle = '#ffda93'; ctx.fillRect(W/2 - 14, 34, 28, 18);
    drawStyledText(ctx, 'legacy', '拯救公主', W/2, 95, 28, '#36200d');
    drawCard(ctx, 'legacy', 58, 114, 244, 21);
    drawStyledText(ctx, 'legacy', '星辉王国 · 童话绘本冒险', W/2, 124.5, 11, '#8c5112');
  } else {
    // Glowing golden crown crest above ribbon
    ctx.save();
    ctx.fillStyle = '#ffd859'; ctx.strokeStyle = '#7d3f08'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W/2 - 22, 52); ctx.lineTo(W/2 - 26, 26); ctx.lineTo(W/2 - 10, 38);
    ctx.lineTo(W/2, 18); ctx.lineTo(W/2 + 10, 38); ctx.lineTo(W/2 + 26, 26); ctx.lineTo(W/2 + 22, 52);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff4f79'; ctx.beginPath(); ctx.arc(W/2, 40, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    drawRibbonTitle(ctx, style, '拯救公主', W/2, 78, 196);
    drawCard(ctx, style, 64, 104, 232, 24, { r: 12 });
    drawStyledText(ctx, style, '✦ 星辉王国 · 童话绘本远征 ✦', W/2, 116, 11, '#7c4813');
  }

  // Hero Storybook Vignette Card
  drawCard(ctx, style, 24, 140, 312, 142, { r: 16, stitched: true });
  ctx.save();
  if (style === 'styleA') {
    roundRectPath(ctx, 35, 151, 290, 94, 11); ctx.clip();
  } else {
    ctx.beginPath(); ctx.rect(35, 151, 290, 94); ctx.clip();
  }
  const miniSky = ctx.createLinearGradient(0, 151, 0, 245);
  miniSky.addColorStop(0, style === 'styleB' ? '#4989db' : '#bce8ff');
  miniSky.addColorStop(1, '#eefaff');
  ctx.fillStyle = miniSky; ctx.fillRect(35, 151, 290, 94);
  ctx.fillStyle = '#6cc273'; ctx.fillRect(35, 215, 290, 30);
  ctx.fillStyle = '#56ab5e'; ctx.fillRect(35, 231, 290, 14);
  ctx.restore();

  const archerImg = getArcherCanvas('#c0dcff', '#8fb6ed', '#344277');
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(archerImg, 64, 168 + bob, 56, 56);
  ctx.restore();
  drawStyledText(ctx, style, '✦', W/2, 194, 20, '#f0a224', 'center', style === 'legacy' ? null : '#7a4306', 2.5);
  drawPrincessupgraded(ctx, style, 258, 196 - bob * 0.7, 1.0, now);

  drawStyledText(ctx, style, '冒险进度：已通关 12 / 101 关 · 收藏 12 项', W/2, 264, 11, '#75481a');

  // Navigation Deck
  drawCard(ctx, style, 30, 292, 300, 214, { r: 18, stitched: true });
  drawButton(ctx, style, hitList, 'home-play', '继续闯关 · 第 10 关 ▶', 50, 310, 260, 50, () => setScene('play'), { primary: true, fontSize: 15 });
  drawButton(ctx, style, hitList, 'home-shelf', '章节书架', 50, 372, 124, 44, () => setScene('chapters'), { fontSize: 13 });
  drawButton(ctx, style, hitList, 'home-codex', '图鉴 (12/101)', 186, 372, 124, 44, () => setScene('chapters'), { fontSize: 12.5 });
  drawButton(ctx, style, hitList, 'home-set', '系统设置', 50, 428, 260, 42, () => {}, { fontSize: 13 });
  drawStyledText(ctx, 'legacy', '点击左上角 8+ 查看适龄提示 · 可在设置中查看隐私说明', W/2, 490, 9, '#8c6d4e');

  drawButton(ctx, style, hitList, 'home-intro', '重温王国开场故事 ▶', 84, 518, 192, 30, () => setScene('play'), { fontSize: 11.5 });

  // Compliance Footer
  drawCard(ctx, style, 12, 564, 336, 108, { r: 12 });
  drawStyledText(ctx, style, '健康游戏忠告', W/2, 581, 11, '#7d440d');
  drawStyledText(ctx, 'legacy', '抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。', W/2, 601, 9.6, '#4a3520');
  drawStyledText(ctx, 'legacy', '适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。', W/2, 618, 9.6, '#4a3520');
  ctx.fillStyle = '#e4cba1'; ctx.fillRect(24, 632, 312, 1);
  drawStyledText(ctx, 'legacy', '版本 1.0.0 · 纯单机益智 · 不含充值付费与陌生人社交', W/2, 647, 8.8, '#7c624d');
  drawStyledText(ctx, 'legacy', '隐私保护说明（点击查看）', W/2, 663, 8.8, '#9e5d18');
}

// ============================================================================
// SCENE 2: CORE PLAY SCREEN (LEVEL 10: CRESCENT MOON WITH VINES, ARMOR, SHIELDS)
// ============================================================================
function renderPlayScene(ctx, style, hitList, now) {
  // 1. Top Header (pushed left slightly so real WeChat capsule on top-right never overlaps!)
  drawCard(ctx, style, 10, 44, 340, 38, { r: 12 });
  drawStyledText(ctx, style, '月潭奇光', 22, 57, 14.5, style === 'legacy' ? '#3d2817' : '#fff8ec', 'left', style === 'legacy' ? null : '#5c310a', 3);
  drawStyledText(ctx, 'legacy', '第 10 关 · 精英波峰', 22, 73, 9.5, '#9e5d18', 'left');
  drawButton(ctx, style, hitList, 'play-home', '首页', 216, 49, 60, 28, () => setScene('home'), { fontSize: 11.5 });
  drawButton(ctx, style, hitList, 'play-shelf', '书架', 282, 49, 60, 28, () => setScene('chapters'), { primary: true, fontSize: 11.5 });

  // 2. Compact Metric Pills + Guard Stage
  const metrics = [
    { x: 10, y: 88, k: '箭楼', v: '1/3' },
    { x: 108, y: 88, k: '撤退', v: '1' },
    { x: 10, y: 116, k: '方块', v: '92' },
    { x: 108, y: 116, k: '旋转', v: '5' }
  ];
  metrics.forEach((m) => {
    drawCard(ctx, style, m.x, m.y, 92, 24, { r: 8, rivet: false });
    drawStyledText(ctx, 'legacy', m.k, m.x + 8, m.y + 12, 9.5, '#7c624d', 'left');
    drawStyledText(ctx, style, m.v, m.x + 84, m.y + 12, 11.5, '#b86812', 'right');
  });

  // Guard & Treasure Chest Stage (top right)
  drawCard(ctx, style, 208, 88, 142, 52, { r: 12 });
  const mBob = Math.sin(now / 300) * 2;
  // Cute water-spirit monster guard
  ctx.save();
  ctx.translate(242, 115 + mBob);
  ctx.fillStyle = '#4898d8';
  ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1b3d63'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = '#b5f0ff'; ctx.beginPath(); ctx.arc(-4, -4, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe46b'; ctx.beginPath(); ctx.arc(-5, 1, 2.5, 0, Math.PI * 2); ctx.arc(5, 1, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Treasure Chest
  const cx = 290, cy = 96;
  if (style === 'legacy') {
    ctx.fillStyle = '#7a4a24'; ctx.fillRect(cx, cy + 10, 48, 24);
    ctx.fillStyle = '#9e622f'; ctx.fillRect(cx - 2, cy, 52, 12);
    ctx.fillStyle = '#ffd46b'; ctx.fillRect(cx + 19, cy + 9, 10, 8);
  } else {
    roundRectPath(ctx, cx, cy + 8, 48, 26, style === 'styleB' ? 2 : 6);
    ctx.fillStyle = '#854c22'; ctx.fill(); ctx.strokeStyle = '#3d1e08'; ctx.lineWidth = 1.6; ctx.stroke();
    roundRectPath(ctx, cx - 2, cy, 52, 13, style === 'styleB' ? 2 : 6);
    ctx.fillStyle = '#b56d33'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd966'; ctx.fillRect(cx + 8, cy + 1, 5, 32); ctx.fillRect(cx + 35, cy + 1, 5, 32);
    roundRectPath(ctx, cx + 18, cy + 8, 12, 10, 3);
    ctx.fillStyle = '#ffe885'; ctx.fill(); ctx.stroke();
  }

  // 3. THE PUZZLE BOARD (2x2 Quadrant Grid, Level 10 Crescent Moon)
  ctx.save();
  if (zoomBoard) {
    ctx.translate(W / 2, 268);
    ctx.scale(1.26, 1.26);
    ctx.translate(-W / 2, -268);
  }
  const ox = 42, oy = 146, osize = 276;
  const bx = 56, by = 160, bsize = 248;

  // Outer rotation frame
  if (style === 'legacy') {
    drawCard(ctx, 'legacy', ox, oy, osize, osize, { bg: '#f5e6ca', border: '#b8864b' });
    drawCard(ctx, 'legacy', bx - 4, by - 4, bsize + 8, bsize + 8, { bg: '#d5e4f2', border: '#b88d58', lw: 2 });
  } else if (style === 'styleA') {
    // Rich carved walnut wood frame + inset recessed felt board
    ctx.save();
    ctx.shadowColor = 'rgba(42, 24, 8, 0.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6;
    const woodG = ctx.createLinearGradient(ox, oy, ox, oy + osize);
    woodG.addColorStop(0, '#c99355'); woodG.addColorStop(1, '#8c5826');
    ctx.fillStyle = woodG;
    roundRectPath(ctx, ox, oy, osize, osize, 18); ctx.fill();
    ctx.strokeStyle = '#5c3410'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();

    // Recessed inner tray
    roundRectPath(ctx, bx - 5, by - 5, bsize + 10, bsize + 10, 12);
    ctx.fillStyle = '#4f3319'; ctx.fill();
  } else {
    // Style B: Obsidian & Brass Altar Frame
    pixelBevelBox(ctx, ox, oy, osize, osize, '#6e4726', '#261407', '#d9a05b', true);
    pixelBevelBox(ctx, bx - 4, by - 4, bsize + 8, bsize + 8, '#23293d', '#121521', '#5a698c', false);
  }
  drawStyledText(ctx, 'legacy', '↺ 长按外框拖拽整转 ↻', ox + osize / 2, oy + 7.5, 8.8, style === 'legacy' ? '#6e4724' : '#fff3d6');

  const side = 2;
  const tile = bsize / side; // 124
  const step = (tile - 8) / 8; // 14.5px per cell!
  const vineSet = new Set(SAMPLE_LEVEL.vines.map(([vx, vy]) => vx + ',' + vy));
  const shieldMap = new Map(SAMPLE_LEVEL.shields.map(([sx, sy, d]) => [sx + ',' + sy, d]));

  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const idx = row * side + col;
      const tx = bx + col * tile;
      const ty = by + row * tile;
      const locked = SAMPLE_LEVEL.lockedTiles.includes(idx);

      if (style === 'legacy') {
        drawCard(ctx, 'legacy', tx + 1, ty + 1, tile - 2, tile - 2, {
          bg: locked ? '#eed8df' : '#e3eef7',
          border: locked ? '#c96b7e' : '#9fb6cc', lw: 1
        });
      } else if (style === 'styleA') {
        roundRectPath(ctx, tx + 2, ty + 2, tile - 4, tile - 4, 9);
        ctx.fillStyle = locked ? '#e8d2dc' : '#dceaf5';
        ctx.fill();
        ctx.strokeStyle = locked ? '#c77388' : '#b2cadb';
        ctx.lineWidth = 1.2; ctx.stroke();
      } else {
        ctx.fillStyle = locked ? '#3b293d' : '#2d364f';
        ctx.fillRect(tx + 2, ty + 2, tile - 4, tile - 4);
        ctx.strokeStyle = locked ? '#9e546e' : '#455378';
        ctx.strokeRect(tx + 2.5, ty + 2.5, tile - 5, tile - 5);
      }

      for (let iy = 0; iy < 8; iy++) {
        for (let ix = 0; ix < 8; ix++) {
          const gx = col * 8 + ix, gy = row * 8 + iy;
          const ch = SAMPLE_LEVEL.rows[gy][gx];
          if (ch === '.' || ch === '-') continue;
          const tone = SAMPLE_LEVEL.palette[ch];
          const px = tx + 4 + ix * step;
          const py = ty + 4 + iy * step;
          drawPuzzleCell(ctx, style, px, py, step, tone, vineSet.has(gx + ',' + gy), shieldMap.get(gx + ',' + gy));
        }
      }

      // Merged Armor Group overlay
      SAMPLE_LEVEL.armorGroups.forEach((ag) => {
        if (ag.x < col * 8 || ag.x >= (col + 1) * 8 || ag.y < row * 8 || ag.y >= (row + 1) * 8) return;
        const ax = tx + 4 + (ag.x - col * 8) * step;
        const ay = ty + 4 + (ag.y - row * 8) * step;
        const aw = ag.w * step - 0.5, ah = ag.h * step - 0.5;
        ctx.save();
        if (style === 'styleA') {
          roundRectPath(ctx, ax + 1, ay + 1, aw - 2, ah - 2, 6);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.stroke();
          roundRectPath(ctx, ax + aw/2 - 12, ay + ah/2 - 9, 24, 18, 6);
          ctx.fillStyle = 'rgba(30, 24, 48, 0.88)'; ctx.fill(); ctx.stroke();
        } else {
          ctx.strokeStyle = '#eef5ff'; ctx.lineWidth = 2;
          ctx.strokeRect(ax + 1, ay + 1, aw - 2, ah - 2);
          ctx.fillStyle = 'rgba(26, 20, 44, 0.9)';
          ctx.fillRect(ax + aw/2 - 11, ay + ah/2 - 9, 22, 18);
        }
        drawStyledText(ctx, style, String(ag.hp), ax + aw/2, ay + ah/2, 11, '#ffffff', 'center', '#1b1429', 2.5);
        ctx.restore();
      });

      if (locked) {
        roundRectPath(ctx, tx + tile - 22, ty + 4, 18, 16, 4);
        ctx.fillStyle = 'rgba(42, 24, 46, 0.88)'; ctx.fill();
        drawStyledText(ctx, 'legacy', '锁', tx + tile - 13, ty + 12, 9.5, '#ffd7e6');
      }
    }
  }
  ctx.restore();

  // 4. Watchtowers & Camp (y = 426..512)
  const towerXs = [62, 136, 210];
  towerXs.forEach((tx, slot) => {
    if (style === 'legacy') {
      ctx.fillStyle = '#e3d5be'; ctx.fillRect(tx - 19, 448, 38, 48);
      ctx.fillStyle = '#c77c3b'; ctx.fillRect(tx - 23, 434, 46, 16);
      ctx.fillStyle = '#6e523e'; ctx.fillRect(tx - 6, 478, 12, 18);
    } else if (style === 'styleA') {
      // Storybook stone & timber watchtower
      ctx.save();
      ctx.shadowColor = 'rgba(28, 52, 28, 0.24)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
      roundRectPath(ctx, tx - 19, 446, 38, 50, 5);
      ctx.fillStyle = '#efe3cc'; ctx.fill(); ctx.strokeStyle = '#7a5838'; ctx.lineWidth = 1.6; ctx.stroke();
      // Crenellations & warm roof trim
      roundRectPath(ctx, tx - 23, 434, 46, 15, 5);
      const rg = ctx.createLinearGradient(0, 434, 0, 449);
      rg.addColorStop(0, '#ee9b47'); rg.addColorStop(1, '#bd6822');
      ctx.fillStyle = rg; ctx.fill(); ctx.stroke();
      roundRectPath(ctx, tx - 6, 476, 12, 20, 5);
      ctx.fillStyle = '#5e3f26'; ctx.fill();
      ctx.restore();
    } else {
      // Crisp Pixel Battlement Tower
      pixelBevelBox(ctx, tx - 20, 444, 40, 52, '#d8ccb8', '#382c24', '#f5ece0', false);
      pixelBevelBox(ctx, tx - 23, 433, 46, 15, '#c96b2c', '#3d1c08', '#f29f58', false);
      ctx.fillStyle = '#422c1e'; ctx.fillRect(tx - 5, 478, 10, 18);
    }
    if (slot === 0) {
      const aImg = getArcherCanvas('#635a70', '#332a40', '#070014');
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(aImg, tx - 12, 412, 24, 24);
      ctx.restore();
    }
  });

  // Camp Tent & Campfire on right
  const fireGlow = 0.7 + 0.3 * Math.sin(now / 150);
  ctx.save();
  ctx.fillStyle = 'rgba(255, 178, 72, ' + (0.28 * fireGlow) + ')';
  ctx.beginPath(); ctx.arc(286, 486, 18, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6c87a8';
  ctx.beginPath(); ctx.moveTo(298, 494); ctx.lineTo(322, 456); ctx.lineTo(346, 494); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#33445c'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#ff7b36';
  ctx.beginPath(); ctx.arc(282, 488, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe46b';
  ctx.beginPath(); ctx.arc(282, 489, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // 5. Bottom Standby Arsenal Deck (y = 506..684)
  if (style === 'legacy') {
    ctx.fillStyle = '#f7efd9'; ctx.fillRect(0, 506, W, H - 506);
    ctx.fillStyle = '#c79b63'; ctx.fillRect(0, 506, W, 4);
  } else if (style === 'styleA') {
    const deckG = ctx.createLinearGradient(0, 506, 0, H);
    deckG.addColorStop(0, '#fbf3e2'); deckG.addColorStop(1, '#eddaba');
    ctx.fillStyle = deckG; ctx.fillRect(0, 506, W, H - 506);
    ctx.fillStyle = '#b88244'; ctx.fillRect(0, 505, W, 5);
    ctx.fillStyle = '#ffe8ba'; ctx.fillRect(0, 510, W, 2);
  } else {
    ctx.fillStyle = '#362519'; ctx.fillRect(0, 506, W, H - 506);
    ctx.fillStyle = '#d99a46'; ctx.fillRect(0, 506, W, 3);
    ctx.fillStyle = '#24170e'; ctx.fillRect(0, 509, W, 3);
  }

  drawStyledText(ctx, style, '弓箭手待命（点击派兵试射！）', 14, 521, 11, style === 'styleB' ? '#ffd978' : '#b86812', 'left');

  SAMPLE_LEVEL.queues.forEach((q, col) => {
    const qx = 14 + col * 112;
    q.slice(0, 3).forEach((archer, row) => {
      const qy = 533 + row * 37;
      const hidden = row >= 2;
      if (hidden) {
        drawCard(ctx, style, qx, qy, 108, 32, {
          bg: '#d5e5f2', bgTop: '#e3effa', bgBot: '#c7ddf0', border: '#8faec7', r: 9, rivet: false
        });
        drawStyledText(ctx, style, '? 迷雾', qx + 54, qy + 16, 11.5, '#435d75');
        return;
      }
      const tone = SAMPLE_LEVEL.palette[archer.color];
      const ready = row === 0;
      if (style === 'legacy') {
        drawCard(ctx, 'legacy', qx, qy, 108, 32, { bg: tone.main, border: ready ? '#e59a24' : tone.dark, lw: ready ? 2 : 1 });
      } else if (style === 'styleA') {
        ctx.save();
        if (!ready) ctx.globalAlpha = 0.82;
        ctx.fillStyle = tone.dark;
        roundRectPath(ctx, qx, qy + 3, 108, 30, 10); ctx.fill();
        ctx.fillStyle = tone.main;
        roundRectPath(ctx, qx, qy, 108, 29, 10); ctx.fill();
        ctx.strokeStyle = ready ? '#ffd24c' : tone.dark;
        ctx.lineWidth = ready ? 2.2 : 1.2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        roundRectPath(ctx, qx + 3, qy + 2, 102, 10, 6); ctx.fill();
        ctx.restore();
      } else {
        pixelBevelBox(ctx, qx, qy, 108, 32, tone.main, '#1c1224', ready ? '#ffe066' : tone.light, false);
      }

      const aCanvas = getArcherCanvas(tone.light, tone.main, tone.dark);
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(aCanvas, qx + 8, qy + 3, 24, 24);
      ctx.restore();

      drawStyledText(
        ctx, style, String(archer.count), qx + 62, qy + 16, 15,
        style === 'legacy' ? tone.text : '#ffffff',
        'center', style === 'legacy' ? null : '#241529', 3
      );
      if (ready) {
        hitList.push({
          id: 'deploy-' + col, x: qx, y: qy, w: 108, h: 32,
          onClick: () => spawnDemoVolley(col, tone)
        });
      }
    });
  });

  // Footer status bar
  drawCard(ctx, style, 12, 654, 336, 22, { r: 8, rivet: false });
  drawStyledText(ctx, 'legacy', '点击第一排弓手可预览飞箭拖尾与碎裂特效！', W/2, 665, 10, '#8c5112');

  // Render live demo arrows & particles!
  renderDemoProjectiles(ctx, style, now);
}

// ============================================================================
// SCENE 3: CHAPTER STORYBOOK SHELF
// ============================================================================
function renderShelfScene(ctx, style, hitList, now) {
  drawCard(ctx, style, 10, 44, 340, 38, { r: 12 });
  drawButton(ctx, style, hitList, 'shelf-back', '← 首页', 16, 49, 68, 28, () => setScene('home'), { fontSize: 11.5 });
  drawStyledText(ctx, style, '冒险故事书架', W/2 + 12, 63, 16, style === 'legacy' ? '#7d440d' : '#fff8ec', 'center', style === 'legacy' ? null : '#5c310a', 3);

  drawCard(ctx, style, 12, 92, 336, 566, {
    r: 18,
    bgTop: style === 'styleA' ? '#f7e6c8' : undefined,
    bgBot: style === 'styleA' ? '#e8cfa6' : undefined,
    bg: style === 'styleB' ? '#4f331d' : undefined
  });

  const books = [
    { id: 1, title: '晨露林地', sub: '森林藤蔓 · 20关', col: '#3b8c54', spine: '#235c35', acc: '#f5cb62', open: true, prog: '已通 12/20' },
    { id: 2, title: '雾海群岛', sub: '迷雾列阵 · 20关', col: '#2f6d91', spine: '#1c4661', acc: '#9ee4ff', open: false },
    { id: 3, title: '琥珀沙海', sub: '沙盾锁盘 · 20关', col: '#c7812c', spine: '#875114', acc: '#ffe38a', open: false },
    { id: 4, title: '霜火雪峰', sub: '冰封定时 · 20关', col: '#548ab8', spine: '#31597d', acc: '#e0f5ff', open: false },
    { id: 5, title: '暗夜王城', sub: '魔王决战 · 20关', col: '#5e3c82', spine: '#382052', acc: '#ffd875', open: false },
    { id: 6, title: '冒险图鉴', sub: '全旅途像素收藏', col: '#9b6b3e', spine: '#6b4522', acc: '#ffe399', open: true, prog: '收录 12/101' }
  ];

  books.forEach((b, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const bx = 24 + col * 162, by = 108 + row * 178;
    const bw = 148, bh = 158;

    if (col === 0) {
      // Wooden shelf plank under row
      ctx.fillStyle = style === 'styleB' ? '#2e1a0c' : '#b87e44';
      ctx.fillRect(16, by + bh - 2, 328, 10);
      ctx.fillStyle = style === 'styleB' ? '#784c28' : '#e0aa6e';
      ctx.fillRect(16, by + bh - 2, 328, 3);
    }

    ctx.save();
    if (style === 'styleA') {
      ctx.shadowColor = 'rgba(42, 22, 6, 0.3)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
      roundRectPath(ctx, bx + 4, by + 2, bw - 2, bh - 2, 8);
      ctx.fillStyle = '#fff9eb'; ctx.fill();
      roundRectPath(ctx, bx, by, bw - 4, bh - 4, 8);
      ctx.fillStyle = b.col; ctx.fill();
      roundRectPath(ctx, bx, by, 16, bh - 4, 6);
      ctx.fillStyle = b.spine; ctx.fill();
      ctx.restore();

      roundRectPath(ctx, bx + 22, by + 8, bw - 32, bh - 20, 5);
      ctx.strokeStyle = b.acc; ctx.lineWidth = 1.4; ctx.stroke();
    } else if (style === 'styleB') {
      ctx.restore();
      pixelBevelBox(ctx, bx, by, bw - 4, bh - 4, b.col, '#1c110a', b.acc, true);
      ctx.fillStyle = b.spine; ctx.fillRect(bx + 3, by + 3, 13, bh - 10);
    } else {
      ctx.restore();
      ctx.fillStyle = b.col; ctx.fillRect(bx, by, bw - 4, bh - 4);
      ctx.strokeStyle = '#3b2412'; ctx.strokeRect(bx, by, bw - 4, bh - 4);
      ctx.fillStyle = b.spine; ctx.fillRect(bx, by, 15, bh - 4);
      ctx.strokeStyle = b.acc; ctx.strokeRect(bx + 21, by + 8, bw - 31, bh - 20);
    }

    drawStyledText(ctx, style, b.id === 6 ? '典藏册' : '第 ' + b.id + ' 章', bx + 80, by + 24, 10.5, b.acc, 'center', '#1f1209', 2.2);
    ctx.fillStyle = 'rgba(20, 14, 24, 0.28)';
    ctx.beginPath(); ctx.arc(bx + 80, by + 64, 22, 0, Math.PI * 2); ctx.fill();
    drawStyledText(ctx, style, b.open ? '★' : '🔒', bx + 80, by + 65, 20, b.acc);
    drawStyledText(ctx, style, b.title, bx + 80, by + 104, 14, '#fffaf0', 'center', '#261408', 2.8);
    drawStyledText(ctx, 'legacy', b.sub, bx + 80, by + 121, 9.5, '#e8f4f8');

    drawButton(ctx, style, hitList, 'book-' + b.id, b.open ? b.prog : '锁链封印中', bx + 26, by + 131, bw - 40, 20, () => {
      if (b.open) setScene('play');
    }, { primary: b.open, fontSize: 9.5 });
  });
}

// ============================================================================
// JUICY PROJECTILE TRAIL & BURST PARTICLES DEMO
// ============================================================================
function spawnDemoVolley(col = 1, tone = SAMPLE_LEVEL.palette.A) {
  const now = performance.now();
  const targets = [
    { tx: 102 + Math.random() * 40, ty: 368 },
    { tx: 162 + Math.random() * 50, ty: 354 },
    { tx: 222 + Math.random() * 45, ty: 368 }
  ];
  targets.forEach((t, i) => {
    demoProjectiles.push({
      sx: 62 + i * 74,
      sy: 432,
      tx: t.tx,
      ty: t.ty,
      color: tone.main,
      light: tone.light,
      start: now + i * 95,
      dur: 320,
      exploded: false
    });
  });
}

function renderDemoProjectiles(ctx, style, now) {
  demoProjectiles.forEach((p) => {
    if (now < p.start) return;
    const t = Math.min(1, (now - p.start) / p.dur);
    if (t >= 1) return;
    const x = p.sx + (p.tx - p.sx) * t;
    const y = p.sy + (p.ty - p.sy) * t - 48 * t * (1 - t);

    if (style !== 'legacy') {
      // Glowing comet trail!
      for (let k = 1; k <= 5; k++) {
        const pt = Math.max(0, t - k * 0.045);
        const tx = p.sx + (p.tx - p.sx) * pt;
        const ty = p.sy + (p.ty - p.sy) * pt - 48 * pt * (1 - pt);
        ctx.fillStyle = k % 2 === 0 ? p.light : '#fffbe0';
        ctx.globalAlpha = (1 - k / 6) * 0.65;
        const r = (6 - k) * 1.1;
        if (style === 'styleB') ctx.fillRect(tx - r, ty - r, r * 2, r * 2);
        else { ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(p.ty - p.sy - 48 * (1 - 2 * t), p.tx - p.sx));
    ctx.fillStyle = style === 'legacy' ? '#d9b280' : '#fffbe0';
    ctx.fillRect(-14, -2, 16, 4);
    ctx.fillStyle = p.color;
    ctx.fillRect(-2, -3, 6, 6);
    ctx.restore();
  });

  // Render burst particles
  demoParticles.forEach((pt) => {
    const age = (now - pt.born) / pt.life;
    if (age < 0 || age >= 1) return;
    const dt = (now - pt.born) / 1000;
    const x = pt.x + pt.vx * dt;
    const y = pt.y + pt.vy * dt + 180 * dt * dt;
    ctx.save();
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = pt.col;
    if (style === 'styleA') {
      ctx.beginPath(); ctx.arc(x, y, pt.size * (1 - age * 0.4), 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillRect(x, y, pt.size, pt.size);
    }
    ctx.restore();
  });
}

function tickDemoPhysics(now) {
  demoProjectiles = demoProjectiles.filter((p) => {
    if (now >= p.start + p.dur) {
      if (!p.exploded) {
        p.exploded = true;
        for (let i = 0; i < 10; i++) {
          const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
          const spd = 40 + Math.random() * 65;
          demoParticles.push({
            x: p.tx, y: p.ty,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 35,
            size: 3.5 + (i % 3),
            col: i % 2 === 0 ? '#fff9d2' : p.light,
            born: now,
            life: 440
          });
        }
      }
      return false;
    }
    return true;
  });
  demoParticles = demoParticles.filter((pt) => now - pt.born < pt.life);
}

// ============================================================================
// AMBIENT POLLEN / FIREFLY PARTICLES FOR STYLE A & STYLE B
// ============================================================================
function renderAmbient(ctx, style, now) {
  if (style === 'legacy') return;
  ctx.save();
  for (let i = 0; i < 10; i++) {
    const x = ((i * 53 + now * 0.012 * (i % 2 ? 1 : -1)) % 360 + 360) % 360;
    const y = 70 + ((i * 41 + Math.sin(now * 0.0015 + i) * 18) % 360);
    const alpha = 0.3 + 0.35 * Math.sin(now * 0.003 + i * 1.7);
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = style === 'styleA' ? '#fffbe0' : '#ffe875';
    if (style === 'styleA') {
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillRect(Math.round(x), Math.round(y), 3, 3);
    }
  }
  ctx.restore();
}

// ============================================================================
// MOUNT 3 SIMULTANEOUS CANVASES
// ============================================================================
const instances = [
  { id: 'cv-legacy', style: 'legacy', hits: [] },
  { id: 'cv-styleA', style: 'styleA', hits: [] },
  { id: 'cv-styleB', style: 'styleB', hits: [] }
].map((inst) => {
  const el = document.getElementById(inst.id);
  const ctx = el.getContext('2d');
  el.addEventListener('pointerdown', (ev) => {
    const rect = el.getBoundingClientRect();
    const lx = ((ev.clientX - rect.left) / rect.width) * W;
    const ly = ((ev.clientY - rect.top) / rect.height) * H;
    const hit = inst.hits.find((h) => lx >= h.x && lx <= h.x + h.w && ly >= h.y && ly <= h.y + h.h);
    if (hit) {
      pressedBtnId = hit.id;
      pressedUntil = performance.now() + 140;
      setTimeout(() => hit.onClick && hit.onClick(), 70);
    }
  });
  return { ...inst, el, ctx };
});

function setScene(sc) {
  currentScene = sc;
  document.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.scene === sc);
  });
}

document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => setScene(btn.dataset.scene));
});
document.getElementById('fireDemoBtn').addEventListener('click', () => {
  if (currentScene !== 'play') setScene('play');
  spawnDemoVolley(1, SAMPLE_LEVEL.palette.E);
});
document.getElementById('zoomBoardBtn').addEventListener('click', (e) => {
  if (currentScene !== 'play') setScene('play');
  zoomBoard = !zoomBoard;
  e.currentTarget.textContent = zoomBoard ? '🔍 还原棋盘比例' : '🔍 放大看棋盘材质';
});

function frame(now) {
  tickDemoPhysics(now);
  for (const inst of instances) {
    const { ctx, style } = inst;
    inst.hits.length = 0;
    ctx.save();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Draw cached background
    if (style === 'legacy') {
      ctx.drawImage(getLegacyBg(), 0, 0, W, 506);
    } else if (style === 'styleA') {
      ctx.drawImage(getStyleABg(), 0, 0, W, 506);
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(getStyleBBg(), 0, 0, W, 506);
      ctx.imageSmoothingEnabled = true;
    }

    renderAmbient(ctx, style, now);

    if (currentScene === 'home') renderHomeScene(ctx, style, inst.hits, now);
    else if (currentScene === 'play') renderPlayScene(ctx, style, inst.hits, now);
    else renderShelfScene(ctx, style, inst.hits, now);

    ctx.restore();
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
setTimeout(() => spawnDemoVolley(0, SAMPLE_LEVEL.palette.A), 500);
</script>
</body>
</html>
`;

const outPath = path.join(__dirname, 'style-compare.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log('Generated:', outPath, 'Size:', Math.round(html.length / 1024) + 'KB');
