const {
  levels, palette, rotateDuration, archerBadge, loadCompleted, saveCompleted,
  createRun, isPixel, isTileLocked,
  currentGuide, acknowledgeGuide,
  canDeploy, deployArcher, canRecall, recallArcher,
  canStartGestureRotate, beginGestureRotate,
  canRotate, rotateBoard, advanceBattle, battleAnimating, battleStatus,
  paintCrown, paintLandscape, paintArcher, paintPrincess,
  paintMonsterSprite, princessHelpLines, princessThanksLines
} = require('./js/puzzle.js');
const { paintGarrison, paintShot, shotOrigin, paintConfetti } = require('./js/garrison.js');

const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const width = 360;
const height = 684;
const gold = '#ffda93';
const ink = '#fff2dc';
const muted = '#bbaac8';
const fortY = 321;
const LONG_PRESS_MS = 240;
const MOVE_CANCEL_PX = 14;
const MIN_RADIUS_PX = 10;
const COMMIT_DEG = 28;
const MAX_PREVIEW_DEG = 112;
const VICTORY_MODAL_DELAY = 2350;
const DEFEAT_MODAL_DELAY = 450;
const hitAreas = [];
const focusRects = {};
const completed = loadCompleted();
let screen = 'play'; // 'play' | 'menu'
let run = createRun(0);
let levelPage = 0;
let animation = null;
let drag = null;
let framePending = false;
let viewport;

let monsterActor = createMonsterActor();
let princessSpeech = createPrincessSpeech(Date.now());
let victoryState = null;

function createMonsterActor() {
  return {
    action: 'idle', // 'idle' | 'hit' | 'skill' | 'flee'（预留后续怪物技能动作扩展）
    actionSince: 0,
    actionDuration: 0,
    lastRemoved: 0,
    lastCounterCount: 0
  };
}

function createPrincessSpeech(now) {
  return {
    text: '',
    lastIndex: -1,
    showUntil: 0,
    nextAt: now + 1400
  };
}

function pickRandomLine(list, lastIndex) {
  if (!list.length) return { text: '', index: -1 };
  if (list.length === 1) return { text: list[0], index: 0 };
  let idx = Math.floor(Math.random() * list.length);
  if (idx === lastIndex) idx = (idx + 1) % list.length;
  return { text: list[idx], index: idx };
}

function triggerMonsterAction(action, now, duration = 0) {
  monsterActor.action = action;
  monsterActor.actionSince = now;
  monsterActor.actionDuration = duration;
}

function boardLayout(state = run) {
  const side = state.cells.length / state.level.tileSize;
  if (side > 1) {
    return {
      side, x: 31, y: 65, size: 198, ring: 15,
      outer: { x: 16, y: 50, size: 228 }
    };
  }
  return {
    side, x: 22, y: 60, size: 212, ring: 0,
    outer: { x: 18, y: 56, size: 220 }
  };
}

function guardStageLayout() {
  return {
    cage: { x: 266, y: 92, w: 78, h: 66 },
    monster: { cx: 305, cy: 204, size: 60 }
  };
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clearDrag() {
  if (!drag) return;
  clearTimeout(drag.timer);
  drag = null;
}

function panel(x, y, w, h, fill, border, lineWidth = 1) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }
}

function text(label, x, y, size, color = ink, align = 'left', bold = false, maxWidth = width) {
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${size}px sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y, maxWidth);
}

function sprite(x, y, sx, sy = sx) {
  return (color, dx, dy, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx * sx, y + dy * sy, w * sx, h * sy);
  };
}

function button(label, x, y, w, h, action, { selected = false, disabled = false, focusKey = null, bypassGuide = false } = {}) {
  panel(x, y, w, h, selected ? '#62475f' : '#302745', selected ? gold : '#705c7e');
  text(label, x + w / 2, y + h / 2, 12, disabled ? muted : ink, 'center', true, w - 6);
  if (focusKey) focusRects[focusKey] = { x, y, w, h };
  if (!disabled) hitAreas.push({ x, y, w, h, action, bypassGuide });
}

function loadLevel(index) {
  clearDrag();
  screen = 'play';
  run = createRun(index);
  levelPage = Math.floor(index / 5);
  animation = null;
  monsterActor = createMonsterActor();
  princessSpeech = createPrincessSpeech(Date.now());
  victoryState = null;
  draw();
  scheduleFrame();
}

function openMenu() {
  clearDrag();
  animation = null;
  screen = 'menu';
  draw();
}

function nextPlayableLevel() {
  for (let i = 0; i < levels.length; i++) {
    if (!completed.has(i)) return i;
  }
  return 0;
}

function drawHeader() {
  panel(14, 5, 38, 38, '#332845', '#705c7e');
  paintCrown(sprite(17, 8, 2));
  text('拯救公主', 58, 14, 19, ink, 'left', true);
  text(`${run.level.label} · ${run.level.title}`, 58, 36, 10.5, gold, 'left', false, 162);
  button('主菜单', 224, 8, 56, 32, openMenu, { bypassGuide: true });
  button('重开', 286, 8, 60, 32, () => loadLevel(run.index), { bypassGuide: true });
}

function drawCellSpecials(cell, px, py, step, cellX, cellY) {
  if (cell.hp > 1) {
    ctx.strokeStyle = '#eef4ff';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px + .7, py + .7, step - 1.8, step - 1.8);
    if (cellX % 2 === 0 && cellY % 2 === 0) {
      text('2', px + step, py + step, Math.max(8, step * .9), '#ffffff', 'center', true);
    }
  }
  if (cell.frozen) {
    ctx.fillStyle = 'rgba(175, 236, 255, 0.52)';
    ctx.fillRect(px, py, step - .4, step - .4);
    ctx.strokeStyle = '#d9f8ff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 1, py + step - 2);
    ctx.lineTo(px + step - 2, py + 1);
    ctx.stroke();
  }
  if (cell.shield) {
    const dir = cell.shield;
    ctx.fillStyle = '#ffe28a';
    const thick = Math.max(1.6, step * .22);
    if (dir !== 'N') ctx.fillRect(px, py, step - .4, thick);
    if (dir !== 'S') ctx.fillRect(px, py + step - .4 - thick, step - .4, thick);
    if (dir !== 'W') ctx.fillRect(px, py, thick, step - .4);
    if (dir !== 'E') ctx.fillRect(px + step - .4 - thick, py, thick, step - .4);
  }
  if (cell.timer !== null) {
    ctx.strokeStyle = cell.timer <= 3 ? '#ff4d6d' : '#ff9f68';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px + .5, py + .5, step - 1.4, step - 1.4);
    if (cellX % 2 === 0 && cellY % 2 === 0) {
      panel(px + step * .2, py + step * .2, step * 1.6, step * 1.6, 'rgba(54, 15, 30, 0.85)', '#ff6b7a');
      text(String(cell.timer), px + step, py + step, Math.max(9, step * 1.05), '#fff5f5', 'center', true);
    }
  }
}

function drawOuterRing(layout) {
  const { outer } = layout;
  const holdingWhole = drag && drag.whole && !drag.armed;
  const armedWhole = drag && drag.whole && drag.armed;
  const border = armedWhole ? '#ffe28a' : (holdingWhole ? '#f6d58f' : '#a884b8');
  panel(outer.x, outer.y, outer.size, outer.size, '#312346', border, armedWhole ? 2 : 1.5);
  ctx.strokeStyle = armedWhole ? '#ffe8a8' : '#e9c98daa';
  ctx.lineWidth = 2;
  const c = 12;
  const x1 = outer.x + 4;
  const y1 = outer.y + 4;
  const x2 = outer.x + outer.size - 4;
  const y2 = outer.y + outer.size - 4;
  ctx.beginPath();
  ctx.moveTo(x1, y1 + c); ctx.lineTo(x1, y1); ctx.lineTo(x1 + c, y1);
  ctx.moveTo(x2 - c, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + c);
  ctx.moveTo(x1, y2 - c); ctx.lineTo(x1, y2); ctx.lineTo(x1 + c, y2);
  ctx.moveTo(x2 - c, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - c);
  ctx.stroke();
  const labelColor = armedWhole ? '#ffe8a8' : '#f2d699cc';
  text('↺ 长按外框拖拽整转 ↻', outer.x + outer.size / 2, outer.y + 7.5, 9, labelColor, 'center', true);
  text('↺', outer.x + 7.5, outer.y + outer.size / 2, 11, labelColor, 'center', true);
  text('↻', outer.x + outer.size - 7.5, outer.y + outer.size / 2, 11, labelColor, 'center', true);
  text('↺ 外圈整转 ↻', outer.x + outer.size / 2, outer.y + outer.size - 7.5, 8.5, labelColor, 'center', true);
}

function drawDragHud(cx, cy, deg, whole) {
  const ready = Math.abs(deg) >= COMMIT_DEG;
  ctx.save();
  ctx.fillStyle = '#ffe28a';
  ctx.strokeStyle = '#2b1d36';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  let tip = whole ? '整盘已选中 · 绕中心拖动' : '方块已选中 · 绕中心拖动';
  if (deg >= COMMIT_DEG) tip = '↻ 松手顺时针旋转 90°';
  else if (deg <= -COMMIT_DEG) tip = '↺ 松手逆时针旋转 90°';
  else if (deg > 5) tip = '↻ 继续顺时针拖动';
  else if (deg < -5) tip = '↺ 继续逆时针拖动';
  const tipW = 132;
  const tipH = 22;
  const tipX = clamp(cx - tipW / 2, 14, width - 14 - tipW);
  const tipY = clamp(cy - 30, 50, 260);
  panel(tipX, tipY, tipW, tipH, ready ? '#ffda93' : 'rgba(38, 25, 62, 0.92)', ready ? '#fff3d1' : '#f0cb82');
  text(tip, tipX + tipW / 2, tipY + tipH / 2, 10, ready ? '#2b1d36' : '#fff4df', 'center', true, tipW - 8);
  ctx.restore();
}

function drawBoard(spinDeg, spinScale, now) {
  const { cells, level, selected, whole, won } = run;
  const layout = boardLayout(run);
  const { side, x: bx, y: by, size: bsize, outer } = layout;
  const tile = bsize / side;
  const step = (tile - 8) / level.tileSize;
  focusRects.board = { x: bx - 4, y: by - 4, w: bsize + 8, h: bsize + 8 };
  if (side > 1) {
    focusRects['outer-ring'] = { x: outer.x, y: outer.y, w: outer.size, h: outer.size };
    if (!won) drawOuterRing(layout);
  }
  panel(bx - 4, by - 4, bsize + 8, bsize + 8, '#241b36', whole && (animation || drag?.armed) ? gold : '#867091');
  if (won) return;

  const activeWhole = (animation && whole) || (drag?.armed && drag.whole);
  ctx.save();
  if (activeWhole) rotateAroundDeg(bx + bsize / 2, by + bsize / 2, spinDeg, spinScale);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const index = row * side + col;
      const x = bx + col * tile;
      const y = by + row * tile;
      const locked = isTileLocked(run, index);
      focusRects[`tile:${index}`] = { x, y, w: tile, h: tile };
      const isHoldingTile = drag && !drag.whole && !drag.armed && drag.tileIndex === index;
      const isArmedTile = drag && !drag.whole && drag.armed && drag.tileIndex === index;
      const isSpinningTile = (animation && !whole && index === selected) || isArmedTile;
      ctx.save();
      if (isSpinningTile) rotateAroundDeg(x + tile / 2, y + tile / 2, spinDeg, spinScale);
      if (side > 1) {
        const border = locked ? '#6e5460' : (isArmedTile ? '#ffe28a' : (isHoldingTile ? '#f6d58f' : '#695576'));
        panel(x + 1, y + 1, tile - 2, tile - 2, locked ? '#32203588' : (isArmedTile ? '#41324c66' : '#241b3666'), border, isArmedTile ? 2 : 1);
      } else if (isArmedTile || isHoldingTile) {
        panel(x + 1, y + 1, tile - 2, tile - 2, '#3a2c4a33', isArmedTile ? '#ffe28a' : '#f6d58f', isArmedTile ? 2 : 1.5);
      }
      for (let iy = 0; iy < level.tileSize; iy++) {
        for (let ix = 0; ix < level.tileSize; ix++) {
          const cellX = col * level.tileSize + ix;
          const cellY = row * level.tileSize + iy;
          const cell = cells[cellY][cellX];
          if (!isPixel(cell)) continue;
          const px = x + 4 + ix * step;
          const py = y + 4 + iy * step;
          const cellTone = palette[cell.color] || palette.W;
          panel(px, py, step - .4, step - .4, cellTone.main);
          drawCellSpecials(cell, px, py, step, cellX, cellY);
        }
      }
      if (locked && side > 1) {
        panel(x + tile - 18, y + 3, 15, 14, 'rgba(42, 24, 46, 0.88)', '#d9a1b8');
        text('锁', x + tile - 10.5, y + 10, 9, '#ffd7e6', 'center', true);
      }
      ctx.restore();
    }
  }
  ctx.restore();
  if (drag && drag.armed) {
    const deg = clamp(drag.totalAngle * 180 / Math.PI, -MAX_PREVIEW_DEG, MAX_PREVIEW_DEG);
    drawDragHud(drag.cx, drag.cy, deg, drag.whole);
  }
}

function rotateAroundDeg(x, y, deg, scale = 1) {
  ctx.translate(x, y);
  ctx.rotate(deg * Math.PI / 180);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
}

function drawComicBubble(content, anchorX, anchorY, maxW = 144, alpha = 1) {
  if (!content || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = 'bold 11px sans-serif';
  const measured = ctx.measureText(content).width + 18;
  const bw = clamp(measured, 78, maxW);
  const bh = 28;
  const bx = clamp(anchorX - bw / 2, 10, width - 10 - bw);
  const by = clamp(anchorY - bh - 8, 48, height - bh - 20);
  const tailX = clamp(anchorX, bx + 12, bx + bw - 12);

  // Drop shadow
  ctx.fillStyle = 'rgba(15, 10, 28, 0.45)';
  ctx.fillRect(bx + 2, by + 3, bw, bh);

  // Bubble body + comic tail
  ctx.fillStyle = '#fff9ec';
  ctx.strokeStyle = '#2b1d36';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx + 6, by);
  ctx.lineTo(bx + bw - 6, by);
  ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + 6);
  ctx.lineTo(bx + bw, by + bh - 6);
  ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - 6, by + bh);
  ctx.lineTo(tailX + 5, by + bh);
  ctx.lineTo(tailX, by + bh + 7);
  ctx.lineTo(tailX - 5, by + bh);
  ctx.lineTo(bx + 6, by + bh);
  ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - 6);
  ctx.lineTo(bx, by + 6);
  ctx.quadraticCurveTo(bx, by, bx + 6, by);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  text(content, bx + bw / 2, by + bh / 2 + 0.5, 11, '#2b1d36', 'center', true, bw - 12);
  ctx.restore();
}

function drawPrisonCage(now) {
  const { cage } = guardStageLayout();
  const opened = run.won ? clamp((now - run.wonAt) / 650, 0, 1) : 0;

  // Stone prison frame
  panel(cage.x - 3, cage.y - 6, cage.w + 6, 8, '#534166', '#8a73a0');
  panel(cage.x, cage.y, cage.w, cage.h, '#140d22', '#6e5b82', 1.5);
  panel(cage.x - 3, cage.y + cage.h - 2, cage.w + 6, 7, '#4d3b5e', '#7c6790');

  if (opened > 0) {
    // Warm rescue light inside cage once opened
    ctx.save();
    ctx.globalAlpha = opened * 0.65;
    ctx.fillStyle = '#ffd994';
    ctx.fillRect(cage.x + 2, cage.y + 2, cage.w - 4, cage.h - 4);
    ctx.restore();
  } else {
    // Subtle dark silhouette veil so princess remains invisible before victory
    ctx.fillStyle = '#1e1431';
    ctx.fillRect(cage.x + 8, cage.y + 10, cage.w - 16, cage.h - 14);
  }

  // Iron bars (fade & slide open on victory)
  const barAlpha = 1 - opened;
  if (barAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = barAlpha;
    const barCount = 5;
    for (let i = 1; i <= barCount; i++) {
      const bx = cage.x + (cage.w * i) / (barCount + 1);
      ctx.fillStyle = '#7e7192';
      ctx.fillRect(bx - 1.5, cage.y + 2, 3, cage.h - 4);
      ctx.fillStyle = '#c5b7d9';
      ctx.fillRect(bx - 1.5, cage.y + 2, 1, cage.h - 4);
    }
    ctx.fillStyle = '#6c5f80';
    ctx.fillRect(cage.x + 2, cage.y + cage.h * 0.56, cage.w - 4, 3);
    // Golden padlock
    const lx = cage.x + cage.w / 2;
    const ly = cage.y + cage.h * 0.58 + opened * 16;
    panel(lx - 6, ly - 4, 12, 10, '#e5b963', '#5c3c18');
    ctx.strokeStyle = '#ffdf9e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(lx, ly - 4, 3.5, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  if (!run.won) {
    text('囚禁中', cage.x + cage.w / 2, cage.y + cage.h - 10, 9, '#bba8cf', 'center', true);
  }
}

function drawMonsterGuard(now) {
  const { monster } = guardStageLayout();
  const rows = run.level.rawRows;
  if (!rows || !rows.length) return;
  const gridSize = rows.length;
  const pxScale = monster.size / gridSize;
  const elapsed = now - monsterActor.actionSince;

  let dx = 0;
  let dy = 0;
  let sx = 1;
  let sy = 1;
  let tilt = 0;
  let alpha = 1;
  let flash = false;
  let aura = false;

  if (monsterActor.action === 'flee') {
    const p = clamp(elapsed / 1050, 0, 1);
    if (p >= 1) return;
    const ease = p * p;
    dx = ease * 135;
    dy = -Math.abs(Math.sin(p * Math.PI * 5)) * 16 - p * 8;
    tilt = 0.22 + Math.sin(p * Math.PI * 10) * 0.12;
    sx = 1 - p * 0.35;
    sy = 1 - p * 0.35;
    alpha = p > 0.72 ? (1 - p) / 0.28 : 1;

    // Dust puffs left behind while fleeing
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const dp = clamp(p - i * 0.14, 0, 1);
      if (dp <= 0 || dp >= 0.85) continue;
      ctx.globalAlpha = (1 - dp / 0.85) * 0.6;
      ctx.fillStyle = '#e5d6ee';
      ctx.beginPath();
      ctx.arc(monster.cx + dx - 18 - i * 10, monster.cy + 24 - dp * 10, 4 + dp * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (monsterActor.action === 'skill') {
    const p = clamp(elapsed / Math.max(1, monsterActor.actionDuration), 0, 1);
    dy = -Math.sin(p * Math.PI) * 14;
    sx = 1 + Math.sin(p * Math.PI * 3) * 0.12;
    sy = 1 - Math.sin(p * Math.PI * 3) * 0.08;
    aura = true;
  } else if (monsterActor.action === 'hit') {
    const p = clamp(elapsed / Math.max(1, monsterActor.actionDuration), 0, 1);
    dx = Math.sin(p * Math.PI * 4) * 5 * (1 - p);
    sx = 1.08 - 0.08 * p;
    sy = 0.92 + 0.08 * p;
    flash = p < 0.45;
  } else {
    // Idle breathing + patrol hover
    const t = now / 1000;
    dx = Math.sin(t * 1.4) * 3.5;
    dy = Math.sin(t * 2.8) * 3.2;
    sx = 1 + Math.sin(t * 2.8) * 0.045;
    sy = 1 - Math.sin(t * 2.8) * 0.045;
  }

  // Stone guard ledge & shadow
  if (monsterActor.action !== 'flee') {
    panel(monster.cx - 38, monster.cy + 31, 76, 8, '#3d2f52', '#705b87');
    ctx.save();
    ctx.fillStyle = 'rgba(14, 9, 24, 0.55)';
    ctx.beginPath();
    ctx.ellipse(monster.cx + dx, monster.cy + 30, 22 * sx, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    text(run.level.title, monster.cx, monster.cy + 48, 10, '#f3d9a4', 'center', true, 92);
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(monster.cx + dx, monster.cy + dy);
  if (aura) {
    ctx.strokeStyle = 'rgba(255, 118, 142, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, monster.size * 0.62, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.rotate(tilt);
  ctx.scale(sx, sy);
  paintMonsterSprite(
    sprite(-monster.size / 2, -monster.size / 2, pxScale),
    run.level
  );
  if (flash) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fillRect(-monster.size / 2, -monster.size / 2, monster.size, monster.size);
  }
  ctx.restore();

  if (monsterActor.action === 'flee' && alpha > 0.2) {
    ctx.save();
    ctx.globalAlpha = alpha;
    text('!', monster.cx + dx - 18, monster.cy + dy - 30, 16, '#ffe28a', 'center', true);
    ctx.restore();
  }
}

function drawGuardStage(now) {
  drawPrisonCage(now);
  drawMonsterGuard(now);
  if (!run.won && !run.lost && !currentGuide(run) && now < princessSpeech.showUntil && princessSpeech.text) {
    const { cage } = guardStageLayout();
    const remain = princessSpeech.showUntil - now;
    const fade = remain < 320 ? remain / 320 : 1;
    drawComicBubble(princessSpeech.text, cage.x + cage.w / 2, cage.y - 4, 150, fade);
  }
}

function drawVictoryChoreography(now) {
  if (!run.won || !victoryState) return;
  const elapsed = now - run.wonAt;
  if (elapsed < 500) return;

  const { cage } = guardStageLayout();
  const startX = cage.x + cage.w / 2;
  const startY = cage.y + cage.h / 2 + 4;
  const endX = width / 2;
  const endY = 204;

  const walkP = clamp((elapsed - 500) / 1350, 0, 1);
  // Smooth easeOutCubic
  const ease = 1 - Math.pow(1 - walkP, 3);
  const px = startX + (endX - startX) * ease;
  const hop = walkP < 1 ? -Math.abs(Math.sin(walkP * Math.PI * 6)) * 8 : Math.sin(now / 320) * 2.5;
  const py = startY + (endY - startY) * ease + hop;
  const pScale = 1.35 + (4.2 - 1.35) * ease;

  // Radiant golden halo behind princess as she arrives at center
  if (ease > 0.15) {
    ctx.save();
    const haloR = 18 + 68 * ease;
    const grad = ctx.createRadialGradient(px, py, 6, px, py, haloR);
    grad.addColorStop(0, `rgba(255, 228, 152, ${0.46 * ease})`);
    grad.addColorStop(1, 'rgba(255, 228, 152, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, haloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Princess sprite (30x34 logical pixels)
  const w = 30 * pScale;
  const h = 34 * pScale;
  paintPrincess(sprite(px - w / 2, py - h / 2, pScale), run.level, run.index);

  // Comic gratitude speech bubble above princess
  if (elapsed >= 1450 && victoryState.thanksLine) {
    const bubbleAlpha = clamp((elapsed - 1450) / 260, 0, 1);
    drawComicBubble(victoryState.thanksLine, px, py - h / 2 - 4, 220, bubbleAlpha);
  }
}

function drawSettlementModal(now) {
  const showVictory = run.won && now - run.wonAt >= VICTORY_MODAL_DELAY;
  const showDefeat = run.lost && now - (run.lostAt || now) >= DEFEAT_MODAL_DELAY;
  if (!showVictory && !showDefeat) return;

  // Lock background interactions once settlement modal is up
  hitAreas.length = 0;

  if (showDefeat) {
    ctx.fillStyle = 'rgba(14, 10, 26, 0.72)';
    ctx.fillRect(0, 0, width, height);
    const mx = 34;
    const my = 224;
    const mw = 292;
    const mh = 228;
    panel(mx, my, mw, mh, '#281e3ef5', '#d97e95', 2);
    text('挑战失败', width / 2, my + 34, 22, '#ff95a6', 'center', true);
    text(`第 ${run.index + 1} 关 · ${run.level.title}`, width / 2, my + 62, 12, gold, 'center', true);
    const reason = run.lostReason || '请重新调整策略再试一次。';
    const split = 19;
    if (reason.length <= split) {
      text(reason, width / 2, my + 98, 12, ink, 'center', false, mw - 28);
    } else {
      text(reason.slice(0, split), width / 2, my + 90, 12, ink, 'center', false, mw - 28);
      text(reason.slice(split), width / 2, my + 108, 12, ink, 'center', false, mw - 28);
    }
    // 预留后续「看视频复活」按钮位置
    button('重试一次', mx + 26, my + 136, mw - 52, 36, () => loadLevel(run.index), { selected: true, bypassGuide: true });
    button('主菜单', mx + 26, my + 180, mw - 52, 34, openMenu, { bypassGuide: true });
    return;
  }

  // Victory modal sits cleanly below the celebrating princess & speech bubble
  ctx.fillStyle = 'rgba(14, 10, 26, 0.54)';
  ctx.fillRect(0, 294, width, height - 294);
  const mx = 34;
  const my = 312;
  const mw = 292;
  const mh = 194;
  panel(mx, my, mw, mh, '#2a1f42f5', gold, 2);
  text('通关成功！', width / 2, my + 32, 22, gold, 'center', true);
  text(`成功救出 ${run.level.princess}`, width / 2, my + 62, 13, ink, 'center', true);
  text(`第 ${run.index + 1} 关 · ${run.level.title}`, width / 2, my + 84, 11, muted, 'center');
  if (run.index + 1 < levels.length) {
    button('下一关 →', mx + 26, my + 106, mw - 52, 36, () => loadLevel(run.index + 1), { selected: true, bypassGuide: true });
  } else {
    button('再玩一次', mx + 26, my + 106, mw - 52, 36, () => loadLevel(run.index), { selected: true, bypassGuide: true });
  }
  button('主菜单', mx + 26, my + 150, mw - 52, 34, openMenu, { bypassGuide: true });
}

function drawMainMenu() {
  panel(140, 48, 80, 80, '#332845', gold, 2);
  paintCrown(sprite(152, 60, 3.5));
  text('拯救公主', width / 2, 156, 30, ink, 'center', true);
  text('像素策略闯关 · 20 关进阶版', width / 2, 184, 12, gold, 'center', true);
  text(`已救出 ${completed.size} / ${levels.length} 位公主`, width / 2, 208, 12, muted, 'center');

  const resumeIdx = nextPlayableLevel();
  button(`继续挑战 · 第 ${resumeIdx + 1} 关`, 54, 232, 252, 42, () => loadLevel(resumeIdx), { selected: true, bypassGuide: true });

  panel(18, 294, 324, 348, 'rgba(32, 24, 52, 0.9)', '#755e8a', 1.5);
  text('选择关卡', width / 2, 316, 13, gold, 'center', true);

  const cols = 4;
  const cellW = 68;
  const cellH = 52;
  const gapX = 10;
  const gapY = 10;
  const startX = 29;
  const startY = 336;
  levels.forEach((lvl, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (cellW + gapX);
    const y = startY + row * (cellH + gapY);
    const done = completed.has(idx);
    const current = idx === resumeIdx;
    panel(x, y, cellW, cellH, current ? '#5c4268' : (done ? '#32404a' : '#2c2240'), current ? gold : (done ? '#8ec9a3' : '#65517a'), current ? 2 : 1);
    text(`第 ${idx + 1} 关`, x + cellW / 2, y + 18, 12, done ? '#b8f0ca' : ink, 'center', true);
    text(done ? '✓ 已通关' : lvl.title, x + cellW / 2, y + 36, 9.5, done ? '#8ec9a3' : muted, 'center', false, cellW - 8);
    hitAreas.push({ x, y, w: cellW, h: cellH, bypassGuide: true, action: () => loadLevel(idx) });
  });
}

function drawControls() {
  if (run.won || run.lost) return;
  if (!run.level.canRotate) return;
  const multiple = run.cells.length > run.level.tileSize;
  panel(14, 288, 332, 26, '#261d39d9', '#705c7e');
  text(multiple ? '长按子格单转 · 长按外圈旋转框整转' : '长按方块选中后，绕中心拖拽旋转', 24, 301, 10.5, '#e6d4ee', 'left', false, 246);
  const turnsLabel = run.turns === Infinity ? '不限次' : `转余 ${run.turns}`;
  text(turnsLabel, 336, 301, 11, run.turns <= 1 ? '#ff9b9b' : gold, 'right', true);
}

function drawArsenal(now) {
  const occupied = run.walls.filter(Boolean).length;
  text(`箭楼 ${occupied}/${run.walls.length} · 撤退令 ${run.recalls}`, 14, 328, 11, run.recalls > 0 ? ink : muted);
  text(`进度 ${run.removed}/${run.count}`, 346, 328, 11, gold, 'right');
  ctx.save();
  ctx.translate(0, fortY);
  paintGarrison(ctx, run, now);
  ctx.restore();

  run.walls.forEach((archer, slot) => {
    const post = shotOrigin(run, slot);
    focusRects[`wall:${slot}`] = { x: post.x - 21, y: fortY + 1, w: 42, h: 42 };
    if (!canRecall(run, slot)) return;
    hitAreas.push({ x: post.x - 21, y: fortY, w: 42, h: 42, action: () => {
      const t = Date.now();
      if (recallArcher(run, slot, t)) {
        draw(t);
        scheduleFrame();
      }
    } });
  });

  text('弓箭手待命', 14, 449, 12, gold, 'left', true);
  text('点击每列最前方派兵', 346, 449, 11, muted, 'right');
  run.queues.forEach((queue, column) => {
    const x = 14 + column * 112;
    focusRects[`queue:${column}`] = { x, y: 463, w: 108, h: 35 };
    if (!queue.length) {
      panel(x, 463, 108, 35, '#29213a', '#514161');
      text('队伍已空', x + 54, 480, 11, muted, 'center');
    }
    queue.slice(0, 3).forEach((archer, row) => {
      const y = 463 + row * 39;
      const hiddenByFog = run.level.fogVisible && row >= run.level.fogVisible;
      if (hiddenByFog) {
        panel(x, y, 108, 35, '#342748', '#685282');
        text('? 迷雾', x + 54, y + 17, 12, '#cbb8e6', 'center', true);
        return;
      }
      const ready = row === 0 && canDeploy(run, column);
      const color = palette[archer.color] || palette.W;
      panel(x, y, 108, 35, color.main, ready ? gold : color.dark, ready ? 2 : 1);
      ctx.save();
      if (!ready) ctx.globalAlpha = .72;
      paintArcher(sprite(x + 6, y + 5, 1.5), archer.color);
      ctx.restore();
      text(String(archer.count), x + 54, y + 17, 15, color.text || color.dark, 'center', true);
      const badge = archerBadge(archer);
      if (badge) {
        const bg = archer.type === 'bomb' ? '#a6342a' : (archer.type === 'pierce' ? '#25608a' : '#73388c');
        panel(x + 82, y + 7, 20, 20, bg, gold);
        text(badge, x + 92, y + 17, 11, '#fff8e7', 'center', true);
      }
      if (ready) hitAreas.push({ x, y, w: 108, h: 35, action: () => deploy(column) });
    });
    if (queue.length > 3) text(`后续 ${queue.length - 3} 人`, x + 54, 591, 10, muted, 'center');
  });
}

function drawFooter() {
  text(battleStatus(run), width / 2, 622, run.won ? 15 : 11, run.lost ? '#ff8e9e' : gold, 'center', run.won || run.lost, 336);
  const pageCount = Math.ceil(levels.length / 5);
  const start = levelPage * 5;
  text(`关卡 ${start + 1}-${Math.min(levels.length, start + 5)} / ${levels.length}`, 14, 639, 10, muted);
  button('◀', 14, 647, 34, 32, () => {
    levelPage = (levelPage + pageCount - 1) % pageCount;
    draw();
  }, { bypassGuide: true });
  for (let i = 0; i < 5; i++) {
    const index = start + i;
    if (index >= levels.length) break;
    button(`${index + 1}${completed.has(index) ? '✓' : ''}`, 52 + i * 52, 647, 48, 32,
      () => loadLevel(index), { selected: run.index === index, bypassGuide: true });
  }
  button('▶', 312, 647, 34, 32, () => {
    levelPage = (levelPage + 1) % pageCount;
    draw();
  }, { bypassGuide: true });
}

function drawGuideOverlay(now) {
  const guide = currentGuide(run);
  if (!guide) return;
  const focus = focusRects[guide.focus] || focusRects.board;
  const pulse = 0.65 + 0.35 * Math.sin(now / 220);

  if (focus) {
    ctx.save();
    ctx.fillStyle = 'rgba(14, 10, 26, 0.56)';
    ctx.fillRect(0, 48, width, Math.max(0, focus.y - 48));
    ctx.fillRect(0, focus.y + focus.h, width, Math.max(0, 640 - (focus.y + focus.h)));
    ctx.fillRect(0, focus.y, focus.x, focus.h);
    ctx.fillRect(focus.x + focus.w, focus.y, width - (focus.x + focus.w), focus.h);
    ctx.strokeStyle = `rgba(255, 224, 130, ${pulse})`;
    ctx.lineWidth = 3;
    ctx.strokeRect(focus.x - 2, focus.y - 2, focus.w + 4, focus.h + 4);
    ctx.restore();
  }

  if (focus && guide.action?.startsWith('turn') && !(drag && drag.armed)) {
    const cx = focus.x + focus.w / 2;
    const cy = focus.y + focus.h / 2;
    const radius = Math.min(focus.w, focus.h) * (guide.focus === 'outer-ring' ? 0.44 : 0.34);
    const phase = (now % 1800) / 1800;
    const startAng = -Math.PI * 0.78;
    const endAng = -Math.PI * 0.22;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 226, 138, 0.92)';
    ctx.lineWidth = 3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAng, endAng);
    ctx.stroke();
    ctx.setLineDash([]);
    const tipX = cx + Math.cos(endAng) * radius;
    const tipY = cy + Math.sin(endAng) * radius;
    ctx.fillStyle = '#ffe28a';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const t = phase < 0.25 ? 0 : Math.min(1, (phase - 0.25) / 0.55);
    const curAng = startAng + (endAng - startAng) * t;
    const orbX = cx + Math.cos(curAng) * radius;
    const orbY = cy + Math.sin(curAng) * radius;
    if (phase < 0.28) {
      ctx.strokeStyle = `rgba(255, 226, 138, ${1 - phase / 0.28})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(orbX, orbY, 7 + phase * 32, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffda93';
    ctx.strokeStyle = '#2b1d36';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(orbX, orbY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  const boxW = 324;
  const boxH = guide.action === 'ack' ? 78 : 58;
  const boxX = 18;
  let boxY = focus && focus.y > 260 ? Math.max(58, focus.y - boxH - 12) : Math.min(545, (focus ? focus.y + focus.h + 10 : 320));
  if (boxY + boxH > 635) boxY = 58;

  panel(boxX, boxY, boxW, boxH, 'rgba(34, 24, 54, 0.96)', gold, 2);
  const stepLabel = `引导 ${run.guideIndex + 1}/${run.level.guides.length}`;
  text(stepLabel, boxX + 10, boxY + 13, 10, gold, 'left', true);

  // Wrap text into 2 lines max
  const content = guide.text;
  const splitAt = 24;
  if (content.length <= splitAt) {
    text(content, boxX + 10, boxY + 34, 12, ink, 'left', false, boxW - 20);
  } else {
    text(content.slice(0, splitAt), boxX + 10, boxY + 30, 12, ink, 'left', false, boxW - 20);
    text(content.slice(splitAt), boxX + 10, boxY + 46, 12, ink, 'left', false, boxW - 20);
  }

  if (guide.action === 'ack') {
    const btnX = boxX + boxW - 92;
    const btnY = boxY + boxH - 26;
    panel(btnX, btnY, 82, 20, '#ffda93', '#fff4d2');
    text('知道了 ▶', btnX + 41, btnY + 10, 11, '#2b1c36', 'center', true);
    hitAreas.unshift({ x: 0, y: 48, w: width, h: 592, bypassGuide: true, action: () => {
      if (acknowledgeGuide(run)) {
        draw();
        scheduleFrame();
      }
    } });
  }
}

function boardTarget({ x, y }) {
  const layout = boardLayout(run);
  const size = run.level.tileSize;
  const tile = layout.size * size / run.cells.length;
  const step = (tile - 8) / size;
  return {
    x: layout.x + Math.floor(x / size) * tile + 4 + (x % size + .5) * step,
    y: layout.y + Math.floor(y / size) * tile + 4 + (y % size + .5) * step
  };
}

function draw(now = Date.now()) {
  const { ratio, scale, x, y, w, h } = viewport;
  hitAreas.length = 0;
  Object.keys(focusRects).forEach((k) => delete focusRects[k]);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  panel(0, 0, w, h, '#211a36');
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  paintLandscape(sprite(0, 0, width / 320, 350 / 180));
  panel(0, 0, width, 350, '#211a364a');
  panel(0, 350, width, height - 350, '#211a36');

  if (screen === 'menu') {
    drawMainMenu();
    return;
  }

  drawHeader();
  let spinDeg = 0;
  let spinScale = 1;
  if (animation) {
    const t = Math.min(1, (now - animation.start) / animation.duration);
    spinDeg = animation.startDeg + (animation.targetDeg - animation.startDeg) * t;
    spinScale = 1 - .14 * Math.sin(Math.PI * t);
  } else if (drag && drag.armed) {
    spinDeg = clamp(drag.totalAngle * 180 / Math.PI, -MAX_PREVIEW_DEG, MAX_PREVIEW_DEG);
    spinScale = 0.93;
  }
  drawBoard(spinDeg, spinScale, now);
  drawGuardStage(now);
  drawControls();
  drawArsenal(now);
  drawFooter();
  paintShot(ctx, run, now, (slot) => {
    const origin = shotOrigin(run, slot);
    return { x: origin.x, y: fortY + origin.y };
  }, boardTarget);
  if (run.won) {
    paintConfetti(ctx, width, height, now - run.wonAt);
    drawVictoryChoreography(now);
  }
  drawGuideOverlay(now);
  drawSettlementModal(now);
}

function deploy(column) {
  const now = Date.now();
  if (!deployArcher(run, column, now)) return;
  draw(now);
  scheduleFrame();
}

function startTurnAnimation(clockwise, now, startDeg = 0) {
  run.busy = true;
  run.turns--;
  const targetDeg = clockwise ? 90 : -90;
  const remainRatio = Math.max(0.32, Math.abs(targetDeg - startDeg) / 90);
  animation = {
    type: 'turn',
    clockwise,
    startDeg,
    targetDeg,
    start: now,
    duration: Math.round(rotateDuration * remainRatio)
  };
}

function requestTurn(clockwise, startDeg = 0) {
  if (!canRotate(run, clockwise)) return false;
  const now = Date.now();
  if (run.arrows.length > 0) {
    run.pendingRotate = { clockwise, whole: run.whole, selected: run.selected };
  } else {
    startTurnAnimation(clockwise, now, startDeg);
  }
  draw(now);
  scheduleFrame();
  return true;
}

function scheduleFrame() {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(advanceFrame);
}

function updateStageActors(now) {
  if (run.won) {
    if (monsterActor.action !== 'flee') {
      triggerMonsterAction('flee', run.wonAt || now, 1050);
    }
    if (!victoryState) {
      const picked = pickRandomLine(princessThanksLines, -1);
      victoryState = { thanksLine: picked.text };
    }
    return;
  }

  // Trigger monster skill / hit animations cleanly
  if (run.triggeredCounters.length > monsterActor.lastCounterCount) {
    monsterActor.lastCounterCount = run.triggeredCounters.length;
    triggerMonsterAction('skill', now, 680);
  } else if (run.removed > monsterActor.lastRemoved) {
    monsterActor.lastRemoved = run.removed;
    if (monsterActor.action !== 'skill') {
      triggerMonsterAction('hit', now, 260);
    }
  }
  if (monsterActor.actionDuration > 0 && now >= monsterActor.actionSince + monsterActor.actionDuration) {
    monsterActor.action = 'idle';
    monsterActor.actionDuration = 0;
  }

  // Periodic comic speech bubble from the imprisoned princess
  if (!run.lost && !currentGuide(run) && now >= princessSpeech.nextAt && now >= princessSpeech.showUntil) {
    const picked = pickRandomLine(princessHelpLines, princessSpeech.lastIndex);
    princessSpeech.text = picked.text;
    princessSpeech.lastIndex = picked.index;
    princessSpeech.showUntil = now + 3200;
    princessSpeech.nextAt = now + 5600 + Math.floor(Math.random() * 2600);
  }
}

function advanceFrame() {
  framePending = false;
  if (screen !== 'play') return;
  const now = Date.now();
  if (animation && now >= animation.start + animation.duration) {
    rotateBoard(run, animation.clockwise, now);
    animation = null;
    run.busy = false;
  }
  advanceBattle(run, now);
  if (run.pendingRotate && !animation && run.arrows.length === 0) {
    const next = run.pendingRotate;
    run.pendingRotate = null;
    run.whole = next.whole;
    run.selected = next.selected;
    startTurnAnimation(next.clockwise, now);
  }
  if (run.won && !completed.has(run.index)) {
    completed.add(run.index);
    saveCompleted(completed);
  }
  updateStageActors(now);
  draw(now);
  if (screen === 'play') scheduleFrame();
}

function resize() {
  const { windowWidth: w, windowHeight: h, screenHeight, pixelRatio: ratio = 1,
    statusBarHeight = 0, safeArea } = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const capsule = wx.getMenuButtonBoundingClientRect?.();
  const top = Math.max(safeArea?.top || 0, capsule?.bottom || statusBarHeight + 46) + 8;
  const bottom = Math.min(h, safeArea ? h - Math.max(0, (screenHeight || h) - safeArea.bottom) : h) - 6;
  const scale = Math.min(w / width, Math.max(1, bottom - top) / height);
  viewport = { w, h, ratio, scale, x: (w - width * scale) / 2, y: (top + bottom - height * scale) / 2 };
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  draw();
  if (screen === 'play') scheduleFrame();
}

function toPoint(touch) {
  return {
    x: ((touch.clientX ?? touch.x) - viewport.x) / viewport.scale,
    y: ((touch.clientY ?? touch.y) - viewport.y) / viewport.scale
  };
}

function inside(pt, area) {
  return pt.x >= area.x && pt.x < area.x + area.w && pt.y >= area.y && pt.y < area.y + area.h;
}

wx.onTouchStart(({ changedTouches }) => {
  const touch = changedTouches[0];
  if (!touch) return;
  const pt = toPoint(touch);
  const guide = screen === 'play' ? currentGuide(run) : null;
  const hit = hitAreas.find((area) => inside(pt, area));
  if (hit) {
    if (guide && guide.action === 'ack' && !hit.bypassGuide) return;
    hit.action();
    return;
  }
  if (screen !== 'play' || !run.level.canRotate || run.won || run.lost || animation || drag) return;
  if (guide && guide.action === 'ack') return;

  const layout = boardLayout(run);
  const { side, x: bx, y: by, size: bsize, outer } = layout;
  let whole = false;
  let tileIndex = run.selected;
  let cx = bx + bsize / 2;
  let cy = by + bsize / 2;

  if (pt.x >= bx && pt.x < bx + bsize && pt.y >= by && pt.y < by + bsize) {
    const tile = bsize / side;
    const col = Math.min(side - 1, Math.floor((pt.x - bx) / tile));
    const row = Math.min(side - 1, Math.floor((pt.y - by) / tile));
    tileIndex = row * side + col;
    whole = false;
    cx = bx + (col + 0.5) * tile;
    cy = by + (row + 0.5) * tile;
  } else if (side > 1 && pt.x >= outer.x && pt.x < outer.x + outer.size && pt.y >= outer.y && pt.y < outer.y + outer.size) {
    whole = true;
  } else {
    return;
  }

  if (!canStartGestureRotate(run, whole, tileIndex)) return;
  const state = {
    id: touch.identifier,
    whole,
    tileIndex,
    cx,
    cy,
    startX: pt.x,
    startY: pt.y,
    curX: pt.x,
    curY: pt.y,
    armed: false,
    lastAngle: null,
    totalAngle: 0,
    timer: null
  };
  drag = state;
  draw();
  state.timer = setTimeout(() => {
    if (drag !== state) return;
    if (!beginGestureRotate(run, state.whole, state.tileIndex)) {
      clearDrag();
      draw();
      return;
    }
    state.armed = true;
    const dx = state.curX - state.cx;
    const dy = state.curY - state.cy;
    if (Math.hypot(dx, dy) >= MIN_RADIUS_PX) {
      state.lastAngle = Math.atan2(dy, dx);
    }
    draw();
  }, LONG_PRESS_MS);
});

wx.onTouchMove(({ changedTouches }) => {
  if (!drag) return;
  const touch = changedTouches.find((t) => t.identifier === drag.id) || changedTouches[0];
  if (!touch) return;
  const pt = toPoint(touch);
  drag.curX = pt.x;
  drag.curY = pt.y;
  if (!drag.armed) {
    if (Math.hypot(pt.x - drag.startX, pt.y - drag.startY) > MOVE_CANCEL_PX) {
      clearDrag();
      draw();
    }
    return;
  }
  const dx = pt.x - drag.cx;
  const dy = pt.y - drag.cy;
  if (Math.hypot(dx, dy) >= MIN_RADIUS_PX) {
    const angle = Math.atan2(dy, dx);
    if (drag.lastAngle === null) {
      drag.lastAngle = angle;
    } else {
      drag.totalAngle += normalizeAngle(angle - drag.lastAngle);
      drag.lastAngle = angle;
    }
  }
  draw();
});

function finishTouch(changedTouches, cancelled) {
  if (!drag) return;
  const touch = changedTouches.find((t) => t.identifier === drag.id) || changedTouches[0];
  if (!touch) return;
  const d = drag;
  clearDrag();
  if (!cancelled && d.armed) {
    const deg = clamp(d.totalAngle * 180 / Math.PI, -MAX_PREVIEW_DEG, MAX_PREVIEW_DEG);
    if (Math.abs(deg) >= COMMIT_DEG) {
      const clockwise = deg > 0;
      if (requestTurn(clockwise, deg)) return;
    }
  }
  draw();
  if (currentGuide(run)) scheduleFrame();
}

wx.onTouchEnd(({ changedTouches }) => finishTouch(changedTouches, false));
wx.onTouchCancel(({ changedTouches }) => finishTouch(changedTouches, true));
wx.onWindowResize?.(resize);
resize();
