const {
  levels, palette, createRun, isPixel,
  canDeploy, deployArcher, recallArcher, canRotate, rotateBoard, advanceBattle, battleAnimating, battleStatus,
  paintCrown, paintLandscape, paintArcher, paintPrincess
} = require('./js/puzzle.js');
const { paintGarrison, paintShot, shotOrigin, paintConfetti } = require('./js/garrison.js');

const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const width = 360;
const height = 684;
const gold = '#ffda93';
const ink = '#fff2dc';
const muted = '#bbaac8';
const cellColors = {
  R: ['#ee826f', '#5f2a3c'], G: ['#91d3a2', '#263e3a'], B: ['#8fb6ed', '#344277'],
  Y: ['#eec672', '#634730'], V: ['#c294de', '#513763']
};
const board = { x: 71, y: 55, size: 218 };
const fortY = 321;
const hitAreas = [];
const completed = new Set();
let run = createRun(0);
let animation = null;
let framePending = false;
let viewport;

function panel(x, y, w, h, fill, border) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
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

function button(label, x, y, w, h, action, { selected = false, disabled = false } = {}) {
  panel(x, y, w, h, selected ? '#62475f' : '#302745', selected ? gold : '#705c7e');
  text(label, x + w / 2, y + h / 2, 13, disabled ? muted : ink, 'center', true);
  if (!disabled) hitAreas.push({ x, y, w, h, action });
}

function loadLevel(index) {
  run = createRun(index);
  animation = null;
  draw();
}

function drawHeader() {
  panel(14, 5, 38, 38, '#332845', '#705c7e');
  paintCrown(sprite(17, 8, 2));
  text('拯救公主', 61, 13, 23, ink, 'left', true);
  text(`${run.level.label} · ${run.level.title}`, 61, 39, 12, gold, 'left', false, 203);
  button('重开本关', 270, 5, 76, 38, () => loadLevel(run.index));
}

function drawBoard(spin, now) {
  const { cells, level, selected, whole, won } = run;
  const side = cells.length / level.tileSize;
  const tile = board.size / side;
  const step = (tile - 8) / level.tileSize;
  panel(board.x - 4, board.y - 4, board.size + 8, board.size + 8, '#241b36', whole ? gold : '#867091');
  if (won) {
    const progress = Math.min(1, (now - run.wonAt) / 1000);
    ctx.save();
    ctx.translate(board.x + board.size / 2, board.y + board.size / 2);
    ctx.scale(Math.max(.01, Math.abs(Math.cos(progress * Math.PI))), 1);
    ctx.translate(-board.x - board.size / 2, -board.y - board.size / 2);
    panel(board.x, board.y, board.size, board.size, progress < .5 ? '#483750' : '#704e66', '#e8c5a0');
    if (progress >= .5) paintPrincess(sprite(board.x + 26, board.y + 14, 5.5), level, run.index);
    ctx.restore();
    return;
  }

  ctx.save();
  if (spin && whole) rotateAround(board.x + board.size / 2, board.y + board.size / 2, spin);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const index = row * side + col;
      const x = board.x + col * tile;
      const y = board.y + row * tile;
      ctx.save();
      if (spin && !whole && index === selected) rotateAround(x + tile / 2, y + tile / 2, spin);
      if (side > 1) {
        panel(x + 1, y + 1, tile - 2, tile - 2, '#241b3666', !whole && selected === index ? gold : '#695576');
        if (canRotate(run)) {
          hitAreas.push({ x, y, w: tile, h: tile, action: () => {
            run.selected = index;
            run.whole = false;
            draw();
          } });
        }
      }
      for (let iy = 0; iy < level.tileSize; iy++) {
        for (let ix = 0; ix < level.tileSize; ix++) {
          const cellX = col * level.tileSize + ix;
          const cellY = row * level.tileSize + iy;
          const pixel = cells[cellY][cellX];
          if (!isPixel(pixel)) continue;
          const color = pixel.toUpperCase();
          const px = x + 4 + ix * step;
          const py = y + 4 + iy * step;
          panel(px, py, step - .4, step - .4, cellColors[color][Number(pixel !== color)]);
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function rotateAround(x, y, spin) {
  ctx.translate(x, y);
  ctx.rotate(spin * Math.PI / 2);
  const shrink = 1 - .28 * Math.sin(Math.PI * Math.abs(spin));
  ctx.scale(shrink, shrink);
  ctx.translate(-x, -y);
}

function drawControls() {
  if (run.won) {
    button('再玩一次', 55, 280, 112, 36, () => loadLevel(run.index));
    if (run.index + 1 < levels.length) {
      button('下一关', 193, 280, 112, 36, () => loadLevel(run.index + 1), { selected: true });
    }
    return;
  }
  if (!run.level.canRotate) return;
  const options = { disabled: !canRotate(run) };
  button('↶ 左转', 14, 280, 70, 36, () => turn(false), options);
  button('右转 ↷', 266, 280, 80, 36, () => turn(true), options);
  if (run.cells.length > run.level.tileSize) {
    button('单格', 90, 280, 46, 36, () => setScope(false), { disabled: !canRotate(run), selected: !run.whole });
    button('整盘', 140, 280, 46, 36, () => setScope(true), { disabled: !canRotate(run), selected: run.whole });
  }
  const x = run.cells.length > run.level.tileSize ? 224 : 175;
  text(run.turns === Infinity ? '不限次' : `余 ${run.turns} 次`, x, 298, 12, ink, 'center');
}

function setScope(whole) {
  run.whole = whole;
  draw();
}

function drawArsenal(now) {
  const occupied = run.walls.filter(Boolean).length;
  text(`箭楼 ${occupied} / ${run.walls.length}`, 14, 328, 12, muted);
  text(`已清除 ${run.removed} / ${run.count}`, 346, 328, 12, gold, 'right');
  ctx.save();
  ctx.translate(0, fortY);
  paintGarrison(ctx, run, now);
  ctx.restore();
  run.walls.forEach((archer, slot) => {
    if (!archer || archer.phase !== 'wall') return;
    const post = shotOrigin(run, slot);
    hitAreas.push({ x: post.x - 20, y: fortY, w: 40, h: 42, action: () => {
      const now = Date.now();
      if (recallArcher(run, slot, now)) {
        draw(now);
        scheduleFrame();
      }
    } });
  });

  text('弓箭手待命', 14, 449, 12, gold, 'left', true);
  text('点击每列最前方', 346, 449, 11, muted, 'right');
  run.queues.forEach((queue, column) => {
    const x = 14 + column * 112;
    if (!queue.length) {
      panel(x, 463, 108, 35, '#29213a', '#514161');
      text('队伍已空', x + 54, 480, 11, muted, 'center');
    }
    queue.slice(0, 3).forEach((archer, row) => {
      const y = 463 + row * 39;
      const ready = row === 0 && canDeploy(run, column);
      const color = palette[archer.color];
      panel(x, y, 108, 35, color.main, ready ? gold : color.dark);
      ctx.save();
      if (!ready) ctx.globalAlpha = .78;
      paintArcher(sprite(x + 6, y + 5, 1.5), archer.color);
      ctx.restore();
      text(String(archer.count), x + 55, y + 17, 15, color.dark, 'center', true);
      if (ready) hitAreas.push({ x, y, w: 108, h: 35, action: () => deploy(column) });
    });
    if (queue.length > 3) text(`后续 ${queue.length - 3} 人`, x + 54, 591, 10, muted, 'center');
  });
}

function drawFooter() {
  text(battleStatus(run), width / 2, 623, run.won ? 16 : 12, gold, 'center', run.won, 332);
  text('关卡', 14, 639, 11, muted);
  for (let index = 0; index < levels.length; index++) {
    button(`${index + 1}${completed.has(index) ? ' ✓' : ''}`, 14 + index * 48, 647, 44, 34,
      () => loadLevel(index), { selected: run.index === index });
  }
}

function boardTarget({ x, y }) {
  const size = run.level.tileSize;
  const tile = board.size * size / run.cells.length;
  const step = (tile - 8) / size;
  return {
    x: board.x + Math.floor(x / size) * tile + 4 + (x % size + .5) * step,
    y: board.y + Math.floor(y / size) * tile + 4 + (y % size + .5) * step
  };
}

function draw(now = Date.now()) {
  const { ratio, scale, x, y, w, h } = viewport;
  hitAreas.length = 0;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  panel(0, 0, w, h, '#211a36');
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  paintLandscape(sprite(0, 0, width / 320, 350 / 180));
  panel(0, 0, width, 350, '#211a364a');
  panel(0, 350, width, height - 350, '#211a36');
  drawHeader();
  const spin = animation ? animation.direction * Math.min(1, (now - animation.start) / animation.duration) : 0;
  drawBoard(spin, now);
  drawControls();
  drawArsenal(now);
  drawFooter();
  paintShot(ctx, run, now, (slot) => {
    const origin = shotOrigin(run, slot);
    return { x: origin.x, y: fortY + origin.y };
  }, boardTarget);
  if (run.won) paintConfetti(ctx, width, height, now - run.wonAt);
}

function deploy(column) {
  const now = Date.now();
  if (!deployArcher(run, column, now)) return;
  draw(now);
  scheduleFrame();
}

function turn(clockwise) {
  if (!canRotate(run)) return;
  run.busy = true;
  run.turns--;
  const start = Date.now();
  animation = { type: 'turn', clockwise, direction: clockwise ? 1 : -1, start, duration: 700 };
  draw(start);
  scheduleFrame();
}

function scheduleFrame() {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(advanceFrame);
}

function advanceFrame() {
  framePending = false;
  const now = Date.now();
  if (animation && now >= animation.start + animation.duration) {
    rotateBoard(run, animation.clockwise);
    animation = null;
    run.busy = false;
  }
  advanceBattle(run, now);
  if (run.won) completed.add(run.index);
  draw(now);
  if (animation || battleAnimating(run, now)) scheduleFrame();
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
}

function inside(touch, area) {
  const x = ((touch.clientX ?? touch.x) - viewport.x) / viewport.scale;
  const y = ((touch.clientY ?? touch.y) - viewport.y) / viewport.scale;
  return x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
}

wx.onTouchStart(({ changedTouches }) => {
  const touch = changedTouches[0];
  if (touch) hitAreas.find((area) => inside(touch, area))?.action();
});
wx.onWindowResize?.(resize);
resize();
