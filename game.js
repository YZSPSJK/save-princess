const {
  levels, palette, getTone, collectionCategories, rotateDuration, archerBadge, loadCompleted, saveCompleted,
  createRun, isPixel, isTileLocked, isGroupAlive,
  currentGuide, acknowledgeGuide,
  canDeploy, deployArcher, canRecall, recallArcher,
  canStartGestureRotate, beginGestureRotate,
  canRotate, rotateBoard, previewRotateHits, advanceBattle, battleAnimating, battleStatus,
  paintCrown, paintLandscape, drawLandscapeFast, paintArcher, drawArcherFast, clearRenderCaches, paintPrincess,
  paintMonsterSprite, princessHelpLines, princessThanksLines
} = require('./js/puzzle.js');
const { paintGarrison, paintShot, shotOrigin, paintConfetti, preloadCampSprites } = require('./js/garrison.js');
const BookUI = require('./js/book-ui.js');
const Audio = require('./js/audio.js');
const WxPlatform = require('./js/wx-platform.js');

const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const width = 360;
const height = 684;
const gold = '#e59a24';
const ink = '#3d2817';
const muted = '#7c624d';
const lightInk = '#fff8ec';
const fortY = 396;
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
const settings = BookUI.loadSettings();
const monsterImages = {};
const thumbCache = {};
const uiState = {
  settingsOpen: false,
  ageNoticeOpen: false,
  privacyOpen: false,
  pauseOpen: false,
  pausedAt: 0,
  confirmRestart: false,
  pauseLevelLabel: '',
  confirmReset: false,
  bookChapterId: 1,
  bookPage: 0,
  bookFlip: null,
  shakeBookId: null,
  shakeUntil: 0,
  shelfToast: '',
  shelfToastUntil: 0,
  bookDrag: null,
  finaleStart: 0,
  shareToast: '',
  shareToastUntil: 0
};
let screen = 'home'; // 'home' | 'chapters' | 'book' | 'intro' | 'play' | 'codex' | 'finale'
let codexCategory = 'all';
let codexChapter = 'all'; // 'all' | 0 | 1 | 2 | 3 | 4 | 5
let codexPage = 0;
let codexDetail = null; // level index when viewing a collection story card
let run = createRun(0);
let levelPage = 0;
let animation = null;
let drag = null;
let framePending = false;
let viewport;
let particles = [];
let screenShakeUntil = 0;
let lastArrowCount = 0;
let lastLostState = false;
let bgmBooted = false;
let updateController = null;

function getMonsterImage(src) {
  if (!src || typeof wx === 'undefined' || !wx.createImage) return null;
  if (!monsterImages[src]) {
    const img = wx.createImage();
    img._ready = false;
    img.onload = () => {
      img._ready = true;
      if (viewport && screen === 'play') draw();
    };
    img.src = src;
    monsterImages[src] = img;
  }
  return monsterImages[src]._ready ? monsterImages[src] : null;
}

function preloadLevelAssets(index) {
  [index, index + 1].forEach((idx) => {
    const lvl = levels[idx];
    if (lvl && lvl.monsterImage) getMonsterImage(lvl.monsterImage);
  });
}

function getShareState() {
  return {
    canvas,
    screen,
    won: Boolean(run && run.won),
    levelTitle: run && run.level ? run.level.title : '',
    clearedCount: completed.size,
    totalCount: levels.length
  };
}

function triggerShare(customScene) {
  const shared = WxPlatform.shareGame(getShareState, customScene);
  if (!shared && typeof wx !== 'undefined' && wx.showToast) {
    try { wx.showToast({ title: '可点右上角 ··· 转发给好友', icon: 'none', duration: 1800 }); } catch (_) {}
  }
}

function wrapLines(str, charsPerLine) {
  if (!str) return [];
  const lines = [];
  let cur = '';
  for (const ch of str) {
    cur += ch;
    if (cur.length >= charsPerLine) {
      lines.push(cur);
      cur = '';
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function categoryShort(key) {
  const found = collectionCategories.find((c) => c.key === key);
  return found ? found.short : '收藏';
}

function drawLevelArtThumbnail(level, x, y, size) {
  const rows = level.rawRows || level.rows;
  if (!rows || !rows.length) return;
  const n = rows.length;
  const key = `${level.id ?? level.title}:${n}`;
  if (typeof wx !== 'undefined' && typeof wx.createCanvas === 'function' && typeof ctx.drawImage === 'function') {
    if (thumbCache[key] === undefined) {
      try {
        const off = wx.createCanvas();
        if (off && typeof off.getContext === 'function') {
          off.width = n;
          off.height = n;
          const octx = off.getContext('2d');
          if (octx && typeof octx.fillRect === 'function') {
            for (let ry = 0; ry < n; ry++) {
              for (let rx = 0; rx < rows[ry].length; rx++) {
                const ch = rows[ry][rx];
                if (ch === '.' || ch === '-') continue;
                octx.fillStyle = getTone(level, ch).main;
                octx.fillRect(rx, ry, 1, 1);
              }
            }
            thumbCache[key] = off;
          } else {
            thumbCache[key] = null;
          }
        } else {
          thumbCache[key] = null;
        }
      } catch (_) {
        thumbCache[key] = null;
      }
    }
    if (thumbCache[key]) {
      const prev = ctx.imageSmoothingEnabled;
      try {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(thumbCache[key], x, y, size, size);
        ctx.imageSmoothingEnabled = prev;
        return;
      } catch (_) {
        ctx.imageSmoothingEnabled = prev;
      }
    }
  }
  const step = size / n;
  for (let ry = 0; ry < n; ry++) {
    for (let rx = 0; rx < rows[ry].length; rx++) {
      const ch = rows[ry][rx];
      if (ch === '.' || ch === '-') continue;
      const tone = getTone(level, ch);
      ctx.fillStyle = tone.main;
      ctx.fillRect(x + rx * step, y + ry * step, Math.ceil(step), Math.ceil(step));
    }
  }
}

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
      side, x: 55, y: 123, size: 250, ring: 15,
      outer: { x: 40, y: 108, size: 280 }
    };
  }
  return {
    side, x: 46, y: 114, size: 268, ring: 0,
    outer: { x: 42, y: 110, size: 276 }
  };
}

function guardStageLayout() {
  return {
    stage: { x: 208, y: 46, w: 142, h: 56 },
    cage: { x: 286, y: 52, w: 58, h: 44 },
    monster: { cx: 244, cy: 73, size: 40 }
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
  panel(x, y, w, h, selected ? '#ffb946' : '#fff7e6', selected ? '#b86812' : '#cfa26b', selected ? 1.5 : 1);
  text(label, x + w / 2, y + h / 2, 12, disabled ? '#b09a84' : (selected ? '#3d2108' : ink), 'center', true, w - 6);
  if (focusKey) focusRects[focusKey] = { x, y, w, h };
  if (!disabled) hitAreas.push({ x, y, w, h, action, bypassGuide });
}

function loadLevel(index) {
  clearDrag();
  uiState.pauseOpen = false;
  uiState.pausedAt = 0;
  uiState.confirmRestart = false;
  screen = 'play';
  run = createRun(index);
  preloadLevelAssets(index);
  levelPage = Math.floor(index / 5);
  animation = null;
  particles = [];
  screenShakeUntil = 0;
  lastArrowCount = 0;
  lastLostState = false;
  monsterActor = createMonsterActor();
  princessSpeech = createPrincessSpeech(Date.now());
  victoryState = null;
  draw();
  scheduleFrame();
}

function shiftRunTimestamps(delta) {
  if (delta <= 0 || !run) return;
  if (animation) animation.start += delta;
  if (run.wonAt) run.wonAt += delta;
  if (run.lostAt) run.lostAt += delta;
  if (run.banner) run.banner.until += delta;
  run.arrows.forEach((a) => { a.start += delta; a.end += delta; });
  run.impacts.forEach((imp) => { imp.start += delta; imp.end += delta; });
  run.walls.forEach((w) => {
    if (!w) return;
    if (w.since) w.since += delta;
    if (w.nextShotAt) w.nextShotAt += delta;
  });
  (run.camps[1] || []).forEach((s) => { if (s.eatAt) s.eatAt += delta; });
  if (monsterActor.actionSince) monsterActor.actionSince += delta;
  if (princessSpeech.showUntil) princessSpeech.showUntil += delta;
  if (princessSpeech.nextAt) princessSpeech.nextAt += delta;
  particles.forEach((p) => { p.born += delta; });
}

function openPauseModal(preArmRestart = false) {
  if (screen !== 'play' || run.won || run.lost) return;
  clearDrag();
  if (!uiState.pauseOpen) {
    uiState.pauseOpen = true;
    uiState.pausedAt = Date.now();
  }
  uiState.confirmRestart = Boolean(preArmRestart);
  uiState.pauseLevelLabel = `${run.level.isPrologue ? '序章' : `第 ${run.level.id} 关`} · ${run.level.title}`;
  draw(uiState.pausedAt);
}

function resumeFromPause() {
  if (!uiState.pauseOpen) return;
  const now = Date.now();
  const delta = uiState.pausedAt ? Math.max(0, now - uiState.pausedAt) : 0;
  uiState.pauseOpen = false;
  uiState.pausedAt = 0;
  uiState.confirmRestart = false;
  shiftRunTimestamps(delta);
  draw(now);
  scheduleFrame();
}

function openHome() {
  clearDrag();
  animation = null;
  codexDetail = null;
  uiState.bookFlip = null;
  uiState.bookDrag = null;
  uiState.confirmReset = false;
  uiState.ageNoticeOpen = false;
  uiState.privacyOpen = false;
  uiState.pauseOpen = false;
  uiState.pausedAt = 0;
  screen = 'home';
  draw();
  scheduleFrame();
  if (updateController) updateController.tryPrompt();
}

function openChapters() {
  clearDrag();
  animation = null;
  codexDetail = null;
  uiState.settingsOpen = false;
  uiState.bookFlip = null;
  uiState.bookDrag = null;
  screen = 'chapters';
  draw();
  scheduleFrame();
}

function openChapterBook(chapterId) {
  clearDrag();
  animation = null;
  uiState.settingsOpen = false;
  uiState.bookChapterId = chapterId;
  const chLevels = BookUI.getChapterLevels(levels, chapterId);
  const frontier = BookUI.getChapterFrontier(chLevels, completed);
  uiState.bookPage = Math.min(Math.max(0, chLevels.length - 1), frontier);
  uiState.bookFlip = null;
  uiState.bookDrag = null;
  screen = 'book';
  draw();
  scheduleFrame();
}

function flipToPage(targetPage) {
  if (uiState.bookFlip || uiState.bookDrag?.active) return;
  const chLevels = BookUI.getChapterLevels(levels, uiState.bookChapterId);
  const clamped = Math.max(0, Math.min(chLevels.length - 1, targetPage));
  if (clamped === uiState.bookPage) return;
  const forward = clamped > uiState.bookPage;
  Audio.playSfx('flip', settings);
  uiState.bookFlip = {
    topPage: forward ? uiState.bookPage : clamped,
    underPage: forward ? clamped : uiState.bookPage,
    fromProgress: forward ? 0 : 1,
    toProgress: forward ? 1 : 0,
    finalPage: clamped,
    start: Date.now(),
    duration: 340
  };
  draw();
  scheduleFrame();
}

function flipPage(delta) {
  flipToPage(uiState.bookPage + delta);
}

function openMenu() {
  openHome();
}

function openCodex(category = 'all') {
  clearDrag();
  animation = null;
  uiState.settingsOpen = false;
  codexCategory = category;
  codexPage = 0;
  codexDetail = null;
  screen = 'codex';
  draw();
}

function openFinale() {
  clearDrag();
  animation = null;
  codexDetail = null;
  uiState.settingsOpen = false;
  uiState.bookFlip = null;
  uiState.bookDrag = null;
  uiState.finaleStart = Date.now();
  screen = 'finale';
  draw(uiState.finaleStart);
  scheduleFrame();
}

function getBookUIApi() {
  return {
    ctx, width, height, panel, text, button, sprite, hitAreas,
    paintCrown, paintArcher, drawArcherFast, paintPrincess, getTone,
    levels, completed, settings, uiState, ink, muted,
    actions: {
      openHome,
      openChapters,
      openFinale,
      replayFinale: openFinale,
      openCodex: () => openCodex('all'),
      shareCurrent: () => triggerShare(),
      resumePlay: resumeFromPause,
      restartFromPause: () => {
        if (!uiState.confirmRestart) {
          uiState.confirmRestart = true;
          draw(uiState.pausedAt || Date.now());
          return;
        }
        loadLevel(run.index);
      },
      exitToChapters: () => {
        uiState.pauseOpen = false;
        uiState.pausedAt = 0;
        openChapters();
      },
      exitToHome: () => {
        uiState.pauseOpen = false;
        uiState.pausedAt = 0;
        openHome();
      },
      openSettings: () => {
        uiState.settingsOpen = true;
        uiState.ageNoticeOpen = false;
        uiState.privacyOpen = false;
        uiState.confirmReset = false;
        draw();
      },
      closeSettings: () => {
        uiState.settingsOpen = false;
        uiState.confirmReset = false;
        draw();
      },
      openAgeNotice: () => {
        uiState.ageNoticeOpen = true;
        uiState.privacyOpen = false;
        uiState.settingsOpen = false;
        uiState.confirmReset = false;
        draw();
      },
      closeAgeNotice: () => {
        uiState.ageNoticeOpen = false;
        draw();
      },
      openPrivacy: () => {
        uiState.privacyOpen = true;
        uiState.ageNoticeOpen = false;
        uiState.settingsOpen = false;
        uiState.confirmReset = false;
        draw();
      },
      closePrivacy: () => {
        uiState.privacyOpen = false;
        draw();
      },
      toggleSetting: (key) => {
        settings[key] = !settings[key];
        BookUI.saveSettings(settings);
        if (key === 'bgm') Audio.syncBgm(settings);
        if (key === 'sfx' && settings.sfx) Audio.playSfx('deploy', settings);
        if (key === 'vibrate' && settings.vibrate) Audio.vibrate('light', settings);
        draw();
      },
      openIntro: () => {
        uiState.settingsOpen = false;
        screen = 'intro';
        draw();
      },
      openIntroFromSettings: () => {
        uiState.settingsOpen = false;
        screen = 'intro';
        draw();
      },
      resetProgress: () => {
        if (!uiState.confirmReset) {
          uiState.confirmReset = true;
          draw();
          return;
        }
        completed.clear();
        saveCompleted(completed);
        uiState.confirmReset = false;
        uiState.settingsOpen = false;
        draw();
      },
      playPrologue: () => {
        if (!completed.has(0)) {
          screen = 'intro';
          draw();
        } else {
          loadLevel(0);
        }
      },
      selectChapter: (ch, unlocked) => {
        if (ch && ch.isCodexBook) {
          openCodex('all');
          return;
        }
        if (unlocked) {
          openChapterBook(ch.id);
          return;
        }
        const now = Date.now();
        uiState.shakeBookId = ch.id;
        uiState.shakeUntil = now + 360;
        uiState.shelfToast = ch.unlockHint || `《${ch.title}》尚未解锁`;
        uiState.shelfToastUntil = now + 2600;
        draw(now);
        scheduleFrame();
      },
      flipPage,
      flipToPage,
      playLevel: (index) => loadLevel(index)
    }
  };
}

function nextPlayableLevel() {
  for (let i = 0; i < levels.length; i++) {
    if (!completed.has(i)) return i;
  }
  return 0;
}

function handleQuickRestart() {
  const hasProgress = run.deployments > 0 || run.removed > 0 || run.turns !== run.level.turns;
  if (!hasProgress) {
    loadLevel(run.index);
    return;
  }
  openPauseModal(true);
}

function drawHeader() {
  panel(10, 4, 340, 36, 'rgba(255, 250, 238, 0.94)', '#d8ae74', 1.5);
  panel(14, 7, 30, 30, '#ffe7b3', '#cc9449');
  paintCrown(sprite(16, 9, 1.65));
  text('拯救公主', 50, 14, 16.5, ink, 'left', true);
  text(`${run.level.label}`, 50, 31, 10, '#9e5d18', 'left', true, 168);
  button('重开', 222, 8, 56, 28, handleQuickRestart, { bypassGuide: true });
  button('菜单', 284, 8, 60, 28, () => openPauseModal(false), { bypassGuide: true });
}

function drawCellSpecials(cell, px, py, step) {
  if (cell.vine) {
    // Forest Chapter exclusive: lush emerald vines wrapping the block
    ctx.strokeStyle = '#257d3e';
    ctx.lineWidth = Math.max(1.8, step * 0.22);
    ctx.beginPath();
    ctx.moveTo(px + 1, py + step - 1);
    ctx.lineTo(px + step - 1, py + 1);
    ctx.moveTo(px + 1, py + 1);
    ctx.lineTo(px + step - 1, py + step - 1);
    ctx.stroke();
    ctx.strokeStyle = '#7bf07f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 1.5, py + step - 2);
    ctx.lineTo(px + step - 2, py + 1.5);
    ctx.stroke();
    ctx.fillStyle = '#a8ff8e';
    ctx.fillRect(px + step * 0.2, py + step * 0.2, Math.max(2, step * 0.25), Math.max(2, step * 0.25));
    ctx.fillRect(px + step * 0.62, py + step * 0.62, Math.max(2, step * 0.25), Math.max(2, step * 0.25));
  }
  if (cell.frozen) {
    ctx.fillStyle = 'rgba(175, 236, 255, 0.56)';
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
    const thick = Math.max(1.6, step * .24);
    if (dir !== 'N') ctx.fillRect(px, py, step - .4, thick);
    if (dir !== 'S') ctx.fillRect(px, py + step - .4 - thick, step - .4, thick);
    if (dir !== 'W') ctx.fillRect(px, py, thick, step - .4);
    if (dir !== 'E') ctx.fillRect(px + step - .4 - thick, py, thick, step - .4);
  }
}

function drawTileMergedGroups(row, col, tileX, tileY, step) {
  const tSize = run.level.tileSize;
  const originX = col * tSize;
  const originY = row * tSize;

  // Merged Armor Blocks (2x2 / 2x3 / 3x3) with crisp unified silver frame & centered HP number
  (run.armorGroups || []).forEach((g) => {
    if (g.hp <= 0) return;
    if (g.x < originX || g.x >= originX + tSize || g.y < originY || g.y >= originY + tSize) return;
    const gx = tileX + 4 + (g.x - originX) * step;
    const gy = tileY + 4 + (g.y - originY) * step;
    const gw = g.w * step - 0.4;
    const gh = g.h * step - 0.4;
    ctx.save();
    ctx.strokeStyle = '#eef5ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(gx + 1, gy + 1, gw - 2, gh - 2);
    ctx.strokeStyle = 'rgba(30, 22, 48, 0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(gx + 3, gy + 3, gw - 6, gh - 6);
    const badgeW = Math.min(gw - 4, 22);
    const badgeH = Math.min(gh - 4, 18);
    const cx = gx + gw / 2;
    const cy = gy + gh / 2;
    panel(cx - badgeW / 2, cy - badgeH / 2, badgeW, badgeH, 'rgba(26, 20, 44, 0.86)', '#eef5ff', 1.2);
    text(String(g.hp), cx, cy + 0.5, Math.min(13, Math.max(10, badgeH * 0.72)), '#ffffff', 'center', true);
    ctx.restore();
  });

  // Merged 2x2 Bomb Blocks with centered countdown badge
  (run.timerGroups || []).forEach((g) => {
    if (!isGroupAlive(run.cells, g)) return;
    if (g.x < originX || g.x >= originX + tSize || g.y < originY || g.y >= originY + tSize) return;
    const gx = tileX + 4 + (g.x - originX) * step;
    const gy = tileY + 4 + (g.y - originY) * step;
    const gw = g.w * step - 0.4;
    const gh = g.h * step - 0.4;
    ctx.save();
    ctx.strokeStyle = g.timer <= 3 ? '#ff4d6d' : '#ff9f68';
    ctx.lineWidth = 2;
    ctx.strokeRect(gx + 1, gy + 1, gw - 2, gh - 2);
    const badgeW = Math.min(gw - 4, 22);
    const badgeH = Math.min(gh - 4, 18);
    const cx = gx + gw / 2;
    const cy = gy + gh / 2;
    panel(cx - badgeW / 2, cy - badgeH / 2, badgeW, badgeH, 'rgba(72, 14, 30, 0.92)', '#ff6b7a', 1.2);
    text(String(g.timer), cx, cy + 0.5, Math.min(13, Math.max(10, badgeH * 0.72)), '#fff5f5', 'center', true);
    ctx.restore();
  });
}

function drawOuterRing(layout) {
  const { outer } = layout;
  const holdingWhole = drag && drag.whole && !drag.armed;
  const armedWhole = drag && drag.whole && drag.armed;
  const border = armedWhole ? '#f59e0b' : (holdingWhole ? '#e5a93c' : '#b8864b');
  panel(outer.x, outer.y, outer.size, outer.size, '#f5e6ca', border, armedWhole ? 2.5 : 1.5);
  ctx.strokeStyle = armedWhole ? '#d97706' : '#a8743b';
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
  const labelColor = armedWhole ? '#9a4d09' : '#6e4724';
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
  let previewHits = 0;
  if (ready) {
    previewHits = previewRotateHits(run, whole, drag ? drag.tileIndex : run.selected, deg > 0);
    const dirLabel = deg >= COMMIT_DEG ? '↻ 松手顺转' : '↺ 松手逆转';
    tip = previewHits > 0 ? `${dirLabel} · 可命中 ${previewHits} 列!` : `${dirLabel} 90°`;
  } else if (deg > 5) {
    tip = '↻ 继续顺时针拖动';
  } else if (deg < -5) {
    tip = '↺ 继续逆时针拖动';
  }
  const tipW = 148;
  const tipH = 22;
  const tipX = clamp(cx - tipW / 2, 14, width - 14 - tipW);
  const tipY = clamp(cy - 30, 108, 360);
  const bg = ready ? (previewHits > 0 ? '#c8f7c5' : '#ffda93') : 'rgba(38, 25, 62, 0.92)';
  const border = ready ? (previewHits > 0 ? '#2f8a48' : '#b86812') : '#f0cb82';
  panel(tipX, tipY, tipW, tipH, bg, border, 1.5);
  text(tip, tipX + tipW / 2, tipY + tipH / 2, 10, ready ? '#24361d' : '#fff4df', 'center', true, tipW - 8);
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
  panel(bx - 4, by - 4, bsize + 8, bsize + 8, '#d5e4f2', whole && (animation || drag?.armed) ? '#e58e15' : '#b88d58', 2);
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
        const border = locked ? '#c96b7e' : (isArmedTile ? '#e58e15' : (isHoldingTile ? '#e5a93c' : '#9fb6cc'));
        const fill = locked ? '#eed8df' : (isArmedTile ? '#fff0c8' : '#e3eef7');
        panel(x + 1, y + 1, tile - 2, tile - 2, fill, border, isArmedTile ? 2 : 1);
      } else if (isArmedTile || isHoldingTile) {
        panel(x + 1, y + 1, tile - 2, tile - 2, '#fff5db55', isArmedTile ? '#e58e15' : '#e5a93c', isArmedTile ? 2 : 1.5);
      }
      for (let iy = 0; iy < level.tileSize; iy++) {
        for (let ix = 0; ix < level.tileSize; ix++) {
          const cellX = col * level.tileSize + ix;
          const cellY = row * level.tileSize + iy;
          const cell = cells[cellY][cellX];
          if (!isPixel(cell)) continue;
          const px = x + 4 + ix * step;
          const py = y + 4 + iy * step;
          const cellTone = getTone(run, cell.color);
          panel(px, py, step - .4, step - .4, cellTone.main, 'rgba(42, 30, 24, 0.34)', 0.75);
          drawCellSpecials(cell, px, py, step);
        }
      }
      drawTileMergedGroups(row, col, x, y, step);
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

function drawComicBubble(content, anchorX, anchorY, maxW = 144, alpha = 1, direction = 'up') {
  if (!content || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = 'bold 11px sans-serif';
  const measured = ctx.measureText(content).width + 18;
  const bw = clamp(measured, 78, maxW);
  const bh = 26;
  const bx = clamp(anchorX - bw / 2, 10, width - 10 - bw);
  const by = direction === 'down'
    ? clamp(anchorY + 8, 46, height - bh - 20)
    : clamp(anchorY - bh - 8, 46, height - bh - 20);
  const tailX = clamp(anchorX, bx + 12, bx + bw - 12);

  // Drop shadow
  ctx.fillStyle = 'rgba(15, 10, 28, 0.35)';
  ctx.fillRect(bx + 2, by + 3, bw, bh);

  // Bubble body + comic tail
  ctx.fillStyle = '#fff9ec';
  ctx.strokeStyle = '#2b1d36';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (direction === 'down') {
    ctx.moveTo(bx + 6, by);
    ctx.lineTo(tailX - 5, by);
    ctx.lineTo(tailX, by - 7);
    ctx.lineTo(tailX + 5, by);
    ctx.lineTo(bx + bw - 6, by);
    ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + 6);
    ctx.lineTo(bx + bw, by + bh - 6);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - 6, by + bh);
    ctx.lineTo(bx + 6, by + bh);
    ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - 6);
    ctx.lineTo(bx, by + 6);
    ctx.quadraticCurveTo(bx, by, bx + 6, by);
  } else {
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
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  text(content, bx + bw / 2, by + bh / 2 + 0.5, 10.5, '#2b1d36', 'center', true, bw - 12);
  ctx.restore();
}

function drawPrisonCage(now) {
  const { cage } = guardStageLayout();
  const opened = run.won ? clamp((now - run.wonAt) / 650, 0, 1) : 0;
  const isPrincessBoss = Boolean(run.level.isChapterBoss);

  if (!isPrincessBoss) {
    // Non-Boss Stages: Sealed Starlight Codex Treasure Chest (keeps "5 Princesses" narrative 100% consistent!)
    const lidLift = opened * 12;
    // Base chest body
    panel(cage.x + 2, cage.y + 14, cage.w - 4, cage.h - 14, '#7a4a24', '#3d220e', 1.5);
    // Warm golden glow spilling out when unlocked
    if (opened > 0.05) {
      ctx.save();
      ctx.globalAlpha = opened * 0.85;
      ctx.fillStyle = '#ffe28a';
      ctx.fillRect(cage.x + 5, cage.y + 12 - lidLift * 0.4, cage.w - 10, 12 + lidLift * 0.4);
      ctx.restore();
    }
    // Chest lid (lifts open on victory)
    panel(cage.x, cage.y + 3 - lidLift, cage.w, 15, '#9e622f', '#3d220e', 1.5);
    // Gold trim bands
    ctx.fillStyle = '#f2c155';
    ctx.fillRect(cage.x + 9, cage.y + 4 - lidLift, 5, 13);
    ctx.fillRect(cage.x + cage.w - 14, cage.y + 4 - lidLift, 5, 13);
    ctx.fillRect(cage.x + 10, cage.y + 16, 4, cage.h - 17);
    ctx.fillRect(cage.x + cage.w - 14, cage.y + 16, 4, cage.h - 17);

    // Golden seal emblem
    if (opened < 0.85) {
      ctx.save();
      ctx.globalAlpha = 1 - opened;
      const lx = cage.x + cage.w / 2;
      const ly = cage.y + 19;
      panel(lx - 6, ly - 4, 12, 10, '#ffd46b', '#5c3c18', 1.2);
      ctx.fillStyle = '#5c3c18';
      ctx.fillRect(lx - 1.5, ly - 1, 3, 4);
      ctx.restore();
    }
    if (!run.won) {
      text('封印宝匣', cage.x + cage.w / 2, cage.y + cage.h - 7, 8, '#ffe9bd', 'center', true);
    }
    return;
  }

  // Chapter Boss Stages (L20/40/60/80/100): True Princess Prison Cage!
  panel(cage.x - 2, cage.y - 4, cage.w + 4, 5, '#534166', '#8a73a0');
  panel(cage.x, cage.y, cage.w, cage.h, '#140d22', '#6e5b82', 1.5);
  panel(cage.x - 2, cage.y + cage.h - 1, cage.w + 4, 5, '#4d3b5e', '#7c6790');

  if (opened > 0) {
    ctx.save();
    ctx.globalAlpha = opened * 0.65;
    ctx.fillStyle = '#ffd994';
    ctx.fillRect(cage.x + 2, cage.y + 2, cage.w - 4, cage.h - 4);
    ctx.restore();
  } else {
    ctx.fillStyle = '#1e1431';
    ctx.fillRect(cage.x + 6, cage.y + 7, cage.w - 12, cage.h - 10);
  }

  const barAlpha = 1 - opened;
  if (barAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = barAlpha;
    const barCount = 4;
    for (let i = 1; i <= barCount; i++) {
      const bx = cage.x + (cage.w * i) / (barCount + 1);
      ctx.fillStyle = '#7e7192';
      ctx.fillRect(bx - 1.5, cage.y + 2, 2.5, cage.h - 4);
      ctx.fillStyle = '#c5b7d9';
      ctx.fillRect(bx - 1.5, cage.y + 2, 1, cage.h - 4);
    }
    ctx.fillStyle = '#6c5f80';
    ctx.fillRect(cage.x + 2, cage.y + cage.h * 0.56, cage.w - 4, 2.5);
    const lx = cage.x + cage.w / 2;
    const ly = cage.y + cage.h * 0.58 + opened * 12;
    panel(lx - 5, ly - 3, 10, 8, '#e5b963', '#5c3c18');
    ctx.strokeStyle = '#ffdf9e';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(lx, ly - 3, 3, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  if (!run.won) {
    text('公主牢笼', cage.x + cage.w / 2, cage.y + cage.h - 8, 8, '#ffe29c', 'center', true);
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
    dy = -Math.abs(Math.sin(p * Math.PI * 5)) * 12 - p * 6;
    tilt = 0.22 + Math.sin(p * Math.PI * 10) * 0.12;
    sx = 1 - p * 0.35;
    sy = 1 - p * 0.35;
    alpha = p > 0.72 ? (1 - p) / 0.28 : 1;

    ctx.save();
    for (let i = 0; i < 3; i++) {
      const dp = clamp(p - i * 0.14, 0, 1);
      if (dp <= 0 || dp >= 0.85) continue;
      ctx.globalAlpha = (1 - dp / 0.85) * 0.6;
      ctx.fillStyle = '#e5d6ee';
      ctx.beginPath();
      ctx.arc(monster.cx + dx - 14 - i * 8, monster.cy + 16 - dp * 8, 3 + dp * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (monsterActor.action === 'skill') {
    const p = clamp(elapsed / Math.max(1, monsterActor.actionDuration), 0, 1);
    dy = -Math.sin(p * Math.PI) * 9;
    sx = 1 + Math.sin(p * Math.PI * 3) * 0.12;
    sy = 1 - Math.sin(p * Math.PI * 3) * 0.08;
    aura = true;
  } else if (monsterActor.action === 'hit') {
    const p = clamp(elapsed / Math.max(1, monsterActor.actionDuration), 0, 1);
    dx = Math.sin(p * Math.PI * 4) * 4 * (1 - p);
    sx = 1.08 - 0.08 * p;
    sy = 0.92 + 0.08 * p;
    flash = p < 0.45;
  } else if (!currentGuide(run)) {
    const t = now / 1000;
    dx = Math.sin(t * 1.4) * 2.4;
    dy = Math.sin(t * 2.8) * 2.2;
    sx = 1 + Math.sin(t * 2.8) * 0.04;
    sy = 1 - Math.sin(t * 2.8) * 0.04;
  }

  // Subtle ground shadow under compact monster
  if (monsterActor.action !== 'flee') {
    ctx.save();
    ctx.fillStyle = 'rgba(54, 38, 22, 0.28)';
    ctx.beginPath();
    ctx.ellipse(monster.cx + dx, monster.cy + 20, 16 * sx, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(monster.cx + dx, monster.cy + dy);
  if (aura) {
    ctx.strokeStyle = 'rgba(255, 118, 142, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, monster.size * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.rotate(tilt);
  ctx.scale(sx, sy);
  const fullImg = getMonsterImage(run.level.monsterImage);
  if (fullImg) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(fullImg, -monster.size / 2, -monster.size / 2, monster.size, monster.size);
  } else {
    paintMonsterSprite(
      sprite(-monster.size / 2, -monster.size / 2, pxScale),
      run.level
    );
  }
  if (flash) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fillRect(-monster.size / 2, -monster.size / 2, monster.size, monster.size);
  }
  ctx.restore();

  if (monsterActor.action === 'flee' && alpha > 0.2) {
    ctx.save();
    ctx.globalAlpha = alpha;
    text('!', monster.cx + dx - 14, monster.cy + dy - 20, 14, '#ffe28a', 'center', true);
    ctx.restore();
  }
}

function drawGuardStage(now) {
  const { stage, cage } = guardStageLayout();
  panel(stage.x, stage.y, stage.w, stage.h, 'rgba(255, 250, 238, 0.92)', '#cfa26b', 1.5);
  drawPrisonCage(now);
  drawMonsterGuard(now);
  if (!run.won && !run.lost && !currentGuide(run) && now < princessSpeech.showUntil && princessSpeech.text) {
    const remain = princessSpeech.showUntil - now;
    const fade = remain < 320 ? remain / 320 : 1;
    drawComicBubble(princessSpeech.text, cage.x + cage.w / 2, stage.y + stage.h - 2, 152, fade, 'down');
  }
}

function drawVictoryChoreography(now) {
  if (!run.won || !victoryState) return;
  const elapsed = now - run.wonAt;
  if (elapsed < 500) return;

  const { cage } = guardStageLayout();
  const startX = cage.x + cage.w / 2;
  const startY = cage.y + cage.h / 2 + 2;
  const endX = width / 2;
  const endY = 196;

  const walkP = clamp((elapsed - 500) / 1350, 0, 1);
  const ease = 1 - Math.pow(1 - walkP, 3);
  const px = startX + (endX - startX) * ease;
  const hop = walkP < 1 ? -Math.abs(Math.sin(walkP * Math.PI * 6)) * 8 : Math.sin(now / 320) * 2.5;
  const py = startY + (endY - startY) * ease + hop;

  // Radiant golden halo behind rescued princess or unlocked codex treasure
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

  if (run.level.isChapterBoss) {
    // Chapter Boss Victory: Rescued Core Princess steps out of the cage!
    const pScale = 1.35 + (4.2 - 1.35) * ease;
    const w = 30 * pScale;
    const h = 34 * pScale;
    paintPrincess(sprite(px - w / 2, py - h / 2, pScale), run.level, run.index);
    if (elapsed >= 1450 && victoryState.thanksLine) {
      const bubbleAlpha = clamp((elapsed - 1450) / 260, 0, 1);
      drawComicBubble(victoryState.thanksLine, px, py - h / 2 - 4, 220, bubbleAlpha);
    }
  } else {
    // Normal Stage Victory: Unlocked Pixel-Art Treasure Medallion rises from the chest!
    const artSize = 28 + 84 * ease;
    const pad = 6 * ease + 2;
    panel(px - artSize / 2 - pad, py - artSize / 2 - pad, artSize + pad * 2, artSize + pad * 2, '#fffaf0', '#e59a24', 2.5);
    panel(px - artSize / 2, py - artSize / 2, artSize, artSize, '#d5e4f2', '#b88d58', 1.2);
    drawLevelArtThumbnail(run.level, px - artSize / 2 + 2, py - artSize / 2 + 2, artSize - 4);
    if (elapsed >= 1350) {
      const bubbleAlpha = clamp((elapsed - 1350) / 260, 0, 1);
      const colName = run.level.collection?.name || run.level.title;
      drawComicBubble(`★ 已收录「${colName}」！`, px, py - artSize / 2 - pad - 4, 220, bubbleAlpha);
    }
  }
}

function drawSettlementModal(now) {
  const showVictory = run.won && now - run.wonAt >= VICTORY_MODAL_DELAY;
  const showDefeat = run.lost && now - (run.lostAt || now) >= DEFEAT_MODAL_DELAY;
  if (!showVictory && !showDefeat) return;

  // Lock background interactions once settlement modal is up
  hitAreas.length = 0;

  if (showDefeat) {
    ctx.fillStyle = 'rgba(28, 20, 38, 0.62)';
    ctx.fillRect(0, 0, width, height);
    const mx = 34;
    const my = 224;
    const mw = 292;
    const mh = 228;
    panel(mx, my, mw, mh, '#fff9ee', '#d96b7c', 2.5);
    text('挑战失败', width / 2, my + 34, 22, '#c73a52', 'center', true);
    text(`${run.level.isPrologue ? '序章' : `第 ${run.level.id} 关`} · ${run.level.title}`, width / 2, my + 62, 12, '#9e5d18', 'center', true);
    const reason = run.lostReason || '请重新调整策略再试一次。';
    const split = 19;
    if (reason.length <= split) {
      text(reason, width / 2, my + 98, 12, ink, 'center', false, mw - 28);
    } else {
      text(reason.slice(0, split), width / 2, my + 90, 12, ink, 'center', false, mw - 28);
      text(reason.slice(split), width / 2, my + 108, 12, ink, 'center', false, mw - 28);
    }
    // 预留后续「看视频复活」按钮位置
    button('重试一次', mx + 26, my + 134, mw - 52, 36, () => loadLevel(run.index), { selected: true, bypassGuide: true });
    const halfFailW = (mw - 60) / 2;
    button('分享求助', mx + 26, my + 178, halfFailW, 34, () => triggerShare(), { bypassGuide: true });
    button('返回首页', mx + 34 + halfFailW, my + 178, halfFailW, 34, openMenu, { bypassGuide: true });
    return;
  }

  // Victory modal with unlocked Collection Badge + Post-Level Story Description (bright parchment theme!)
  ctx.fillStyle = 'rgba(28, 22, 40, 0.44)';
  ctx.fillRect(0, 286, width, height - 286);
  const mx = 22;
  const my = 296;
  const mw = 316;
  const mh = 292;
  panel(mx, my, mw, mh, '#fffaf0', '#d9993a', 2.5);
  text('通关成功！', width / 2, my + 24, 20, '#b86812', 'center', true);

  const colInfo = run.level.collection;
  if (colInfo) {
    panel(mx + 16, my + 42, mw - 32, 26, '#ffefc8', '#d9a44b');
    text(`★ 已收藏 · [${categoryShort(colInfo.category)}] ${colInfo.name}`, width / 2, my + 55, 11.5, '#6e3f0d', 'center', true, mw - 44);
  } else {
    text(`成功救出 ${run.level.princess}`, width / 2, my + 55, 12.5, ink, 'center', true);
  }

  // Story card box
  const storyBoxY = my + 76;
  const storyBoxH = 114;
  panel(mx + 16, storyBoxY, mw - 32, storyBoxH, '#f7ebd5', '#d9bd92');
  const storyLines = wrapLines(run.level.story || `你击败了守卫，成功救出了${run.level.princess}！`, 21).slice(0, 5);
  storyLines.forEach((line, li) => {
    text(line, mx + 26, storyBoxY + 18 + li * 20, 11.5, ink, 'left', false, mw - 52);
  });

  if (run.level.isFinaleBoss) {
    button('★ 开启破晓大结局 →', mx + 16, my + 202, mw - 32, 36, openFinale, { selected: true, bypassGuide: true });
  } else if (run.level.isChapterBoss && run.level.chapter < 5) {
    const nextCh = BookUI.CHAPTERS.find((c) => c.id === run.level.chapter + 1);
    button(`回书架解封第 ${run.level.chapter + 1} 章 →`, mx + 16, my + 202, mw - 32, 36, () => {
      openChapters();
      const t = Date.now();
      uiState.shelfToast = `★ 新故事书《${nextCh ? nextCh.title : `第 ${run.level.chapter + 1} 章`}》锁链已解除，快点击翻阅！`;
      uiState.shelfToastUntil = t + 4500;
      draw(t);
    }, { selected: true, bypassGuide: true });
  } else if (run.index + 1 < levels.length) {
    const nextBtnLabel = run.level.isPrologue ? '进入第 1 章 →' : '下一关 →';
    button(nextBtnLabel, mx + 16, my + 202, mw - 32, 36, () => loadLevel(run.index + 1), { selected: true, bypassGuide: true });
  } else {
    button('★ 开启破晓大结局 →', mx + 16, my + 202, mw - 32, 36, openFinale, { selected: true, bypassGuide: true });
  }
  const subBtnW = Math.floor((mw - 48) / 3);
  button('查看图鉴', mx + 16, my + 246, subBtnW, 34, () => {
    openCodex(colInfo ? colInfo.category : 'all');
  }, { bypassGuide: true });
  button('分享好友', mx + 24 + subBtnW, my + 246, subBtnW, 34, () => triggerShare(), { bypassGuide: true });
  button('返回首页', mx + 32 + subBtnW * 2, my + 246, subBtnW, 34, openMenu, { bypassGuide: true });
}

function drawStoryIntro() {
  // Soft warm overlay over sunlit fairy-tale landscape
  ctx.fillStyle = 'rgba(42, 30, 18, 0.28)';
  ctx.fillRect(0, 0, width, height);

  const mx = 20;
  const my = 62;
  const mw = 320;
  const mh = 548;
  panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
  panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#ecd3a4', 1);

  // Crown emblem & title
  panel(width / 2 - 26, my + 18, 52, 52, '#ffe9b8', '#cc9449', 1.5);
  paintCrown(sprite(width / 2 - 18, my + 26, 2.2));
  text('拯救公主', width / 2, my + 90, 26, '#3d220a', 'center', true);
  text('星辉王国 · 童话远征物语', width / 2, my + 114, 11.5, '#a86016', 'center', true);

  // Live pixel-art storybook vignette (Archer vs Guard + Princess)
  panel(mx + 18, my + 132, mw - 36, 90, '#dff1fd', '#b8cde0', 1.5);
  panel(mx + 19, my + 194, mw - 38, 27, '#6cc273');
  // Left: Cute chibi archer ready for adventure
  drawArcherFast(ctx, mx + 44, my + 150, 16 * 3.4, 'B', 0, levels[0]);
  // Middle: Golden arrow symbol
  text('⚔', width / 2, my + 174, 18, '#c97812', 'center', true);
  // Right: Princess waiting to be rescued
  paintPrincess(sprite(mx + mw - 106, my + 144, 2.0), levels[0], 0);

  // Story paragraphs in warm parchment inset
  panel(mx + 18, my + 234, mw - 36, 200, '#f7ebd5', '#d9bd92');
  const paragraphs = [
    '星辉王国原本和平宁静，由五位各掌祝福的公主共同守护。',
    '某夜，深渊魔王率五大魔将突袭王城，将五位公主分别囚禁在五片奇幻大陆的高塔牢笼之中！',
    '年轻的见习弓骑士，拿起你的长弓出发吧！穿过晨露林地、雾海群岛、琥珀沙海、霜火雪峰与暗夜王城，收集沿途风景、美食与萌宠，救出全部公主！'
  ];
  let curY = my + 252;
  paragraphs.forEach((para) => {
    const lines = wrapLines(para, 21);
    lines.forEach((line) => {
      text(line, mx + 28, curY, 11.5, ink, 'left', false, mw - 56);
      curY += 18;
    });
    curY += 8;
  });

  // Primary CTA -> Prologue guided stage
  button('踏上旅途 · 进入序章 →', mx + 22, my + 450, mw - 44, 42, () => loadLevel(0), { selected: true, bypassGuide: true });
  button('跳过剧情 · 返回首页', mx + 52, my + 502, mw - 104, 30, openHome, { bypassGuide: true });
}

function drawCodex() {
  panel(10, 6, 340, 38, 'rgba(255, 250, 238, 0.92)', '#d8ae74', 1.5);
  button('← 首页', 16, 10, 66, 28, openHome, { bypassGuide: true });
  text('冒险收藏图鉴', width / 2 + 16, 25, 16.5, '#8c5112', 'center', true);
  text(`${completed.size}/${levels.length}`, 340, 25, 11.5, ink, 'right', true);

  // Chapter filter bar (全章 / 序 / 1 / 2 / 3 / 4 / 5)
  const chapterTabs = [
    { key: 'all', label: '全章' },
    { key: 0, label: '序' },
    { key: 1, label: '1章' },
    { key: 2, label: '2章' },
    { key: 3, label: '3章' },
    { key: 4, label: '4章' },
    { key: 5, label: '5章' }
  ];
  const chTabW = 44;
  chapterTabs.forEach((ct, idx) => {
    const tx = 14 + idx * (chTabW + 4);
    button(ct.label, tx, 49, chTabW, 22, () => {
      codexChapter = ct.key;
      codexPage = 0;
      draw();
    }, { selected: codexChapter === ct.key, bypassGuide: true });
  });

  // Category filter tabs (2 rows: 5 + 4)
  collectionCategories.forEach((cat, idx) => {
    const row = idx < 5 ? 0 : 1;
    const col = idx < 5 ? idx : idx - 5;
    const countInRow = row === 0 ? 5 : 4;
    const tabW = Math.floor((332 - (countInRow - 1) * 6) / countInRow);
    const tx = 14 + col * (tabW + 6);
    const ty = 76 + row * 28;
    button(cat.short, tx, ty, tabW, 24, () => {
      codexCategory = cat.key;
      codexPage = 0;
      draw();
    }, { selected: codexCategory === cat.key, bypassGuide: true });
  });

  const filtered = levels
    .map((lvl, index) => ({ lvl, index }))
    .filter(({ lvl }) => (codexCategory === 'all' || lvl.collection?.category === codexCategory)
      && (codexChapter === 'all' || lvl.chapter === codexChapter));

  const perPage = 9;
  const pageCount = Math.max(1, Math.ceil(filtered.length / perPage));
  codexPage = Math.min(codexPage, pageCount - 1);
  const slice = filtered.slice(codexPage * perPage, (codexPage + 1) * perPage);

  panel(14, 134, 332, 480, 'rgba(255, 250, 238, 0.94)', '#cfa26b', 1.5);
  const cols = 3;
  const cw = 98;
  const ch = 144;
  const gx = 9;
  const gy = 10;
  const sx = 24;
  const sy = 146;

  slice.forEach(({ lvl, index }, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const x = sx + c * (cw + gx);
    const y = sy + r * (ch + gy);
    const unlocked = completed.has(index);
    panel(x, y, cw, ch, unlocked ? '#fff7e6' : '#efe5d2', unlocked ? '#d99a38' : '#cfb999', unlocked ? 1.5 : 1);
    const thumbX = x + 17;
    const thumbY = y + 12;
    panel(thumbX - 2, thumbY - 2, 68, 68, '#d5e4f2', '#b88d58');
    if (unlocked) {
      drawLevelArtThumbnail(lvl, thumbX, thumbY, 64);
      text(categoryShort(lvl.collection?.category), x + cw / 2, y + 92, 9.5, '#b86812', 'center', true);
      text(lvl.collection?.name || lvl.title, x + cw / 2, y + 110, 10.5, ink, 'center', true, cw - 10);
      text('点击看故事', x + cw / 2, y + 130, 9, '#8c6d4e', 'center');
      hitAreas.push({ x, y, w: cw, h: ch, bypassGuide: true, action: () => { codexDetail = index; draw(); } });
    } else {
      text('?', x + cw / 2, y + 46, 26, '#9c86a8', 'center', true);
      text(categoryShort(lvl.collection?.category), x + cw / 2, y + 92, 9.5, '#9e8468', 'center');
      text(lvl.isPrologue ? '序章解锁' : `第 ${lvl.id} 关解锁`, x + cw / 2, y + 112, 10, '#856b50', 'center');
      text('未发现', x + cw / 2, y + 130, 9, '#a68f75', 'center');
    }
  });

  if (pageCount > 1) {
    button('◀ 上一页', 14, 624, 96, 34, () => { codexPage = (codexPage + pageCount - 1) % pageCount; draw(); }, { bypassGuide: true });
    text(`第 ${codexPage + 1} / ${pageCount} 页`, width / 2, 641, 12, ink, 'center', true);
    button('下一页 ▶', 250, 624, 96, 34, () => { codexPage = (codexPage + 1) % pageCount; draw(); }, { bypassGuide: true });
  } else {
    text(`当前分类共 ${filtered.length} 项`, width / 2, 641, 11.5, muted, 'center');
  }

  if (codexDetail !== null && levels[codexDetail]) {
    hitAreas.length = 0;
    const lvl = levels[codexDetail];
    ctx.fillStyle = 'rgba(28, 22, 40, 0.65)';
    ctx.fillRect(0, 0, width, height);
    const mx = 22;
    const my = 112;
    const mw = 316;
    const mh = 436;
    panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
    const catName = categoryShort(lvl.collection?.category);
    text(`[${catName}] ${lvl.collection?.name || lvl.title}`, width / 2, my + 28, 16, '#9e560d', 'center', true, mw - 24);
    text(`出自 ${lvl.isPrologue ? '序章' : `第 ${lvl.id} 关`} · 《${lvl.title}》`, width / 2, my + 50, 11, muted, 'center');

    panel(width / 2 - 60, my + 66, 120, 120, '#d5e4f2', '#cfa26b', 2);
    drawLevelArtThumbnail(lvl, width / 2 - 52, my + 74, 104);

    panel(mx + 16, my + 202, mw - 32, 152, '#f7ebd5', '#d9bd92');
    const lines = wrapLines(lvl.story || '', 21).slice(0, 6);
    lines.forEach((line, li) => {
      text(line, mx + 26, my + 224 + li * 21, 12, ink, 'left', false, mw - 52);
    });

    const codexSubW = Math.floor((mw - 48) / 3);
    button('重温本关', mx + 16, my + 372, codexSubW, 38, () => loadLevel(codexDetail), { selected: true, bypassGuide: true });
    button('分享藏品', mx + 24 + codexSubW, my + 372, codexSubW, 38, () => {
      const colLabel = lvl.collection?.name || lvl.title;
      triggerShare({ title: `我在《拯救公主》收录了童话像素藏品「${colLabel}」，快来看看！` });
    }, { bypassGuide: true });
    button('关闭', mx + 32 + codexSubW * 2, my + 372, codexSubW, 38, () => { codexDetail = null; draw(); }, { bypassGuide: true });
  }
}

function drawTopMetrics() {
  const occupied = run.walls.filter(Boolean).length;
  const remainBlocks = Math.max(0, run.count - run.removed);
  const turnsLabel = run.turns === Infinity ? '∞' : String(run.turns);

  // 2x2 sunlit HUD metric cards in top-left (x = 10..202, y = 46..102)
  const cards = [
    { x: 10, y: 46, label: '箭楼', value: `${occupied}/${run.walls.length}`, color: occupied >= run.walls.length ? '#c93852' : ink },
    { x: 109, y: 46, label: '撤退令', value: String(run.recalls), color: run.recalls > 0 ? '#2b7a4b' : '#b85360' },
    { x: 10, y: 76, label: '方块', value: `${remainBlocks}/${run.count}`, color: '#6e4016' },
    { x: 109, y: 76, label: '旋转', value: turnsLabel, color: run.turns <= 1 ? '#c93852' : '#b86812' }
  ];
  cards.forEach((c) => {
    panel(c.x, c.y, 93, 26, 'rgba(255, 250, 238, 0.94)', '#cfa26b', 1.2);
    text(c.label, c.x + 8, c.y + 13, 10, muted, 'left', true);
    text(c.value, c.x + 85, c.y + 13, 11, c.color, 'right', true, 52);
  });
}

function drawArsenal(now) {
  ctx.save();
  ctx.translate(0, fortY);
  paintGarrison(ctx, run, now);
  ctx.restore();

  run.walls.forEach((archer, slot) => {
    const post = shotOrigin(run, slot);
    focusRects[`wall:${slot}`] = { x: post.x - 25, y: fortY + 12, w: 50, h: 76 };
    if (!canRecall(run, slot)) return;
    hitAreas.push({ x: post.x - 25, y: fortY + 4, w: 50, h: 86, action: () => {
      const t = Date.now();
      if (recallArcher(run, slot, t)) {
        draw(t);
        scheduleFrame();
      }
    } });
  });

  text('弓箭手待命', 14, 520, 11.5, gold, 'left', true);
  text('点击每列最前方派兵', 346, 520, 10.5, muted, 'right');
  run.queues.forEach((queue, column) => {
    const x = 14 + column * 112;
    focusRects[`queue:${column}`] = { x, y: 532, w: 108, h: 33 };
    if (!queue.length) {
      panel(x, 532, 108, 33, '#ede2cc', '#cbb28e');
      text('队伍已空', x + 54, 548.5, 11, muted, 'center');
    }
    queue.slice(0, 3).forEach((archer, row) => {
      const y = 532 + row * 37;
      const hiddenByFog = run.level.fogVisible && row >= run.level.fogVisible;
      if (hiddenByFog) {
        panel(x, y, 108, 33, '#d5e5f2', '#8faec7');
        text('? 迷雾', x + 54, y + 16.5, 11.5, '#435d75', 'center', true);
        return;
      }
      const ready = row === 0 && canDeploy(run, column);
      const color = getTone(run, archer.color);
      panel(x, y, 108, 33, color.main, ready ? gold : color.dark, ready ? 2 : 1);
      ctx.save();
      if (!ready) ctx.globalAlpha = .72;
      drawArcherFast(ctx, x + 6, y + 4, 16 * 1.5, archer.color, 0, run);
      ctx.restore();
      text(String(archer.count), x + 54, y + 16.5, 14.5, color.text || color.dark, 'center', true);
      const badge = archerBadge(archer);
      if (badge) {
        const bg = archer.type === 'bomb' ? '#a6342a' : (archer.type === 'pierce' ? '#25608a' : '#73388c');
        panel(x + 82, y + 6.5, 20, 20, bg, gold);
        text(badge, x + 92, y + 16.5, 11, '#fff8e7', 'center', true);
      }
      if (ready) hitAreas.push({ x, y, w: 108, h: 33, action: () => deploy(column) });
    });
    if (queue.length > 3) text(`后续 ${queue.length - 3} 人`, x + 54, 650, 9.5, muted, 'center');
  });
}

function drawFooter() {
  panel(12, 658, 336, 20, 'rgba(255, 250, 238, 0.9)', '#d9bd92', 1);
  text(battleStatus(run), width / 2, 668, run.won ? 12.5 : 10.5, run.lost ? '#c73a52' : '#8c5112', 'center', run.won || run.lost, 324);
}

function drawGuideOverlay(now) {
  const guide = currentGuide(run);
  if (!guide) return;
  let focusKey = guide.focus;
  if (focusKey === 'wall:stuck') {
    const stuckSlot = run.walls.findIndex((a) => a && a.phase === 'wall');
    focusKey = stuckSlot !== -1 ? `wall:${stuckSlot}` : 'wall:0';
  }
  const focus = focusRects[focusKey] || focusRects.board;
  const pulse = 0.65 + 0.35 * Math.sin(now / 220);

  if (focus) {
    ctx.save();
    ctx.fillStyle = 'rgba(14, 10, 26, 0.56)';
    ctx.fillRect(0, 44, width, Math.max(0, focus.y - 44));
    ctx.fillRect(0, focus.y + focus.h, width, Math.max(0, 656 - (focus.y + focus.h)));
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
  let boxY = focus && focus.y > 320 ? Math.max(48, focus.y - boxH - 12) : Math.min(560, (focus ? focus.y + focus.h + 10 : 400));
  if (boxY + boxH > 652) boxY = 48;

  panel(boxX, boxY, boxW, boxH, '#fffaf0', '#d99a38', 2);
  const stepLabel = `引导 ${run.guideIndex + 1}/${run.level.guides.length}`;
  text(stepLabel, boxX + 10, boxY + 13, 10, '#b86812', 'left', true);
  text('⏸ 暂停中', boxX + boxW - 10, boxY + 13, 9.5, '#8c6d4e', 'right', true);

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
    hitAreas.unshift({ x: 0, y: 44, w: width, h: 612, bypassGuide: true, action: () => {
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

function drawParticles(now) {
  if (!particles.length) return;
  const alive = [];
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const age = (now - p.born) / p.life;
    if (age >= 1) continue;
    alive.push(p);
    const dt = (now - p.born) / 1000;
    const px = p.x + p.vx * dt;
    const py = p.y + p.vy * dt + 140 * dt * dt;
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = p.color;
    ctx.fillRect(px - p.size / 2, py - p.size / 2, p.size, p.size);
  }
  ctx.restore();
  particles = alive;
}

function spawnImpactParticles(impacts, now) {
  for (const imp of impacts) {
    if (imp._sparked) continue;
    imp._sparked = true;
    const pos = boardTarget(imp);
    const tone = getTone(run, imp.color);
    const count = imp.splash ? 4 : 3;
    for (let k = 0; k < count; k++) {
      const ang = (Math.PI * 2 * k) / count + Math.random() * 0.8;
      const spd = 28 + Math.random() * 44;
      particles.push({
        x: pos.x, y: pos.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 26,
        size: imp.splash ? 4.5 : 3.2,
        color: k % 2 === 0 ? tone.main : tone.light,
        born: now,
        life: 320 + Math.random() * 140
      });
    }
  }
}

function draw(now = Date.now()) {
  const renderNow = (screen === 'play' && uiState.pauseOpen && uiState.pausedAt) ? uiState.pausedAt : now;
  const { ratio, scale, x, y, w, h } = viewport;
  hitAreas.length = 0;
  Object.keys(focusRects).forEach((k) => delete focusRects[k]);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const bgChapter = screen === 'play' ? (run.level.chapter || 1) : (screen === 'book' ? uiState.bookChapterId : 1);
  const outerBgMap = { 1: '#92d5fa', 2: '#75c7f5', 3: '#f7ba74', 4: '#7bc0f0', 5: '#3d4587' };
  panel(0, 0, w, h, outerBgMap[bgChapter] || '#92d5fa');
  const shakeAmt = screen === 'play' && renderNow < screenShakeUntil ? ((screenShakeUntil - renderNow) / 180) * 3.5 : 0;
  const shakeX = shakeAmt ? Math.sin(renderNow * 0.08) * shakeAmt : 0;
  const shakeY = shakeAmt ? Math.cos(renderNow * 0.11) * shakeAmt * 0.6 : 0;
  ctx.translate(x + shakeX * scale, y + shakeY * scale);
  ctx.scale(scale, scale);
  drawLandscapeFast(ctx, bgChapter);
  // Clean warm wood-trimmed parchment deck for standby arsenal (starts right under grass at y=506)
  panel(0, 506, width, height - 506, '#f7efd9');
  panel(0, 506, width, 4, '#c79b63');
  panel(0, 510, width, 2, '#efe2c6');

  if (screen === 'home') {
    BookUI.drawHome(getBookUIApi(), renderNow);
    if (uiState.ageNoticeOpen) {
      hitAreas.length = 0;
      BookUI.drawAgeNoticeModal(getBookUIApi());
    } else if (uiState.privacyOpen) {
      hitAreas.length = 0;
      BookUI.drawPrivacyModal(getBookUIApi());
    } else if (uiState.settingsOpen) {
      hitAreas.length = 0;
      BookUI.drawSettingsModal(getBookUIApi());
    }
    return;
  }
  if (screen === 'chapters') {
    BookUI.drawChapterShelf(getBookUIApi(), renderNow);
    return;
  }
  if (screen === 'book') {
    BookUI.drawBookScreen(getBookUIApi(), renderNow);
    return;
  }
  if (screen === 'finale') {
    BookUI.drawFinaleScreen(getBookUIApi(), renderNow);
    return;
  }
  if (screen === 'intro') {
    drawStoryIntro();
    return;
  }
  if (screen === 'codex') {
    drawCodex();
    return;
  }

  drawHeader();
  drawTopMetrics();
  let spinDeg = 0;
  let spinScale = 1;
  if (animation) {
    const t = Math.min(1, (renderNow - animation.start) / animation.duration);
    spinDeg = animation.startDeg + (animation.targetDeg - animation.startDeg) * t;
    spinScale = 1 - .14 * Math.sin(Math.PI * t);
  } else if (drag && drag.armed) {
    spinDeg = clamp(drag.totalAngle * 180 / Math.PI, -MAX_PREVIEW_DEG, MAX_PREVIEW_DEG);
    spinScale = 0.93;
  }
  drawBoard(spinDeg, spinScale, renderNow);
  drawGuardStage(renderNow);
  drawArsenal(renderNow);
  drawFooter();
  paintShot(ctx, run, renderNow, (slot) => {
    const origin = shotOrigin(run, slot);
    return { x: origin.x, y: fortY + origin.y };
  }, boardTarget);
  drawParticles(renderNow);
  if (run.won) {
    paintConfetti(ctx, width, height, renderNow - run.wonAt);
    drawVictoryChoreography(renderNow);
  }
  drawGuideOverlay(renderNow);
  drawSettlementModal(renderNow);
  if (uiState.pauseOpen) {
    hitAreas.length = 0;
    BookUI.drawPauseModal(getBookUIApi());
  }
}

function deploy(column) {
  const now = Date.now();
  if (!deployArcher(run, column, now)) return;
  Audio.playSfx('deploy', settings);
  draw(now);
  scheduleFrame();
}

function startTurnAnimation(clockwise, now, startDeg = 0) {
  run.busy = true;
  run.turns--;
  Audio.playSfx('rotate', settings);
  Audio.vibrate('light', settings);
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

  if (currentGuide(run)) {
    princessSpeech.nextAt = Math.max(princessSpeech.nextAt, now + 1800);
    return;
  }

  // Trigger monster skill / hit animations + audio/haptics cleanly
  const deltaRemoved = run.removed - monsterActor.lastRemoved;
  if (run.triggeredCounters.length > monsterActor.lastCounterCount) {
    monsterActor.lastCounterCount = run.triggeredCounters.length;
    triggerMonsterAction('skill', now, 680);
    screenShakeUntil = now + 220;
    Audio.vibrate('medium', settings);
  } else if (deltaRemoved > 0) {
    monsterActor.lastRemoved = run.removed;
    if (deltaRemoved >= 4) {
      Audio.playSfx('armorBreak', settings);
      Audio.vibrate('medium', settings);
      screenShakeUntil = now + 180;
    } else {
      Audio.playSfx('hit', settings);
    }
    if (monsterActor.action !== 'skill') {
      triggerMonsterAction('hit', now, 260);
    }
  }
  if (monsterActor.actionDuration > 0 && now >= monsterActor.actionSince + monsterActor.actionDuration) {
    monsterActor.action = 'idle';
    monsterActor.actionDuration = 0;
  }

  // Periodic comic speech bubble: Princess cry on Boss stages, Treasure/Codex hint on regular stages
  if (!run.lost && !currentGuide(run) && now >= princessSpeech.nextAt && now >= princessSpeech.showUntil) {
    const lines = run.level.isChapterBoss
      ? princessHelpLines
      : [
        `快夺回「${run.level.collection?.name || run.level.title}」！`,
        '击退守卫开启封印宝匣！',
        '长按方块可旋转破局哦！',
        '宝匣里藏着旅途故事！'
      ];
    const picked = pickRandomLine(lines, princessSpeech.lastIndex);
    princessSpeech.text = picked.text;
    princessSpeech.lastIndex = picked.index;
    princessSpeech.showUntil = now + 3200;
    princessSpeech.nextAt = now + 5600 + Math.floor(Math.random() * 2600);
  }
}

function isBookPageAnimated() {
  if (uiState.bookFlip) return true;
  const chLevels = BookUI.getChapterLevels(levels, uiState.bookChapterId);
  if (!chLevels.length) return false;
  const frontier = BookUI.getChapterFrontier(chLevels, completed);
  const currentPage = Math.max(0, Math.min(chLevels.length - 1, uiState.bookPage));
  return BookUI.pageVisibility(currentPage, frontier) === 'fog';
}

function needsAnimation(now = Date.now()) {
  if (screen === 'finale') return true;
  if (screen === 'home') {
    return !(uiState.ageNoticeOpen || uiState.privacyOpen || uiState.settingsOpen);
  }
  if (screen === 'chapters') {
    return now < uiState.shakeUntil || now < uiState.shelfToastUntil;
  }
  if (screen === 'book') {
    return isBookPageAnimated();
  }
  if (screen === 'play') {
    if (uiState.pauseOpen) return false;
    if (run.lost && run.lostAt && now - run.lostAt > DEFEAT_MODAL_DELAY + 120) return false;
    if (run.won && run.wonAt && now - run.wonAt > 6200) return false;
    return true;
  }
  return false;
}

function advanceFrame() {
  framePending = false;
  const now = Date.now();
  if (screen === 'home' || screen === 'chapters' || screen === 'book' || screen === 'finale') {
    draw(now);
    if (needsAnimation(now)) scheduleFrame();
    return;
  }
  if (screen !== 'play' || uiState.pauseOpen) return;
  if (animation && now >= animation.start + animation.duration) {
    rotateBoard(run, animation.clockwise, now);
    animation = null;
    run.busy = false;
  }
  const prevWon = run.won;
  advanceBattle(run, now);
  if (run.arrows.length > lastArrowCount) {
    Audio.playSfx('shoot', settings);
  }
  lastArrowCount = run.arrows.length;
  if (run.impacts.length > 0) {
    spawnImpactParticles(run.impacts, now);
  }
  if (run.pendingRotate && !animation && run.arrows.length === 0) {
    const next = run.pendingRotate;
    run.pendingRotate = null;
    run.whole = next.whole;
    run.selected = next.selected;
    startTurnAnimation(next.clockwise, now);
  }
  if (run.won && !prevWon) {
    Audio.playSfx('win', settings);
    Audio.vibrate('medium', settings);
  }
  if (run.lost && !lastLostState) {
    lastLostState = true;
    Audio.playSfx('lose', settings);
    Audio.vibrate('light', settings);
  }
  if (run.won && !completed.has(run.index)) {
    completed.add(run.index);
    saveCompleted(completed);
  }
  updateStageActors(now);
  draw(now);
  if (needsAnimation(now)) scheduleFrame();
}

function resize() {
  const { windowWidth: w, windowHeight: h, screenHeight, pixelRatio: rawRatio = 1,
    statusBarHeight = 0, safeArea } = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const ratio = Math.min(rawRatio || 1, 2);
  const capsule = wx.getMenuButtonBoundingClientRect?.();
  const top = Math.max(safeArea?.top || 0, capsule?.bottom || statusBarHeight + 46) + 8;
  const bottom = Math.min(h, safeArea ? h - Math.max(0, (screenHeight || h) - safeArea.bottom) : h) - 6;
  const scale = Math.min(w / width, Math.max(1, bottom - top) / height);
  viewport = { w, h, ratio, scale, x: (w - width * scale) / 2, y: (top + bottom - height * scale) / 2 };
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  draw();
  if (needsAnimation()) scheduleFrame();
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
  if (!bgmBooted) {
    bgmBooted = true;
    Audio.syncBgm(settings);
  }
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
  if (screen === 'book' && !uiState.bookFlip && pt.y >= 52 && pt.y <= 598) {
    uiState.bookDrag = {
      id: touch.identifier,
      startX: pt.x,
      startY: pt.y,
      active: false,
      dir: 0,
      topPage: uiState.bookPage,
      underPage: uiState.bookPage,
      progress: 0
    };
    return;
  }
  if (screen !== 'play' || uiState.pauseOpen || !run.level.canRotate || run.won || run.lost || animation || drag) return;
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
    Audio.vibrate('light', settings);
    const dx = state.curX - state.cx;
    const dy = state.curY - state.cy;
    if (Math.hypot(dx, dy) >= MIN_RADIUS_PX) {
      state.lastAngle = Math.atan2(dy, dx);
    }
    draw();
  }, LONG_PRESS_MS);
});

wx.onTouchMove(({ changedTouches }) => {
  if (uiState.bookDrag && screen === 'book') {
    const bd = uiState.bookDrag;
    const touch = changedTouches.find((t) => t.identifier === bd.id) || changedTouches[0];
    if (!touch) return;
    const pt = toPoint(touch);
    const dx = pt.x - bd.startX;
    const dy = pt.y - bd.startY;
    if (!bd.active) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      const chLevels = BookUI.getChapterLevels(levels, uiState.bookChapterId);
      const total = chLevels.length;
      if (dx < 0 && uiState.bookPage < total - 1) {
        bd.active = true;
        bd.dir = 1;
        bd.topPage = uiState.bookPage;
        bd.underPage = uiState.bookPage + 1;
      } else if (dx > 0 && uiState.bookPage > 0) {
        bd.active = true;
        bd.dir = -1;
        bd.topPage = uiState.bookPage - 1;
        bd.underPage = uiState.bookPage;
      } else {
        return;
      }
    }
    const span = 240;
    if (bd.dir === 1) {
      bd.progress = clamp(-dx / span, 0.01, 0.99);
    } else {
      bd.progress = clamp(1 - dx / span, 0.01, 0.99);
    }
    draw();
    return;
  }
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
  if (uiState.bookDrag) {
    const bd = uiState.bookDrag;
    uiState.bookDrag = null;
    if (screen === 'book' && bd.active) {
      const commit = !cancelled && (bd.dir === 1 ? bd.progress >= 0.22 : bd.progress <= 0.78);
      const toProgress = bd.dir === 1 ? (commit ? 1 : 0) : (commit ? 0 : 1);
      const finalPage = commit ? (bd.dir === 1 ? bd.underPage : bd.topPage) : uiState.bookPage;
      const remain = Math.abs(toProgress - bd.progress);
      uiState.bookFlip = {
        topPage: bd.topPage,
        underPage: bd.underPage,
        fromProgress: bd.progress,
        toProgress,
        finalPage,
        start: Date.now(),
        duration: Math.max(120, Math.round(320 * remain))
      };
      draw();
      scheduleFrame();
      return;
    }
  }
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

updateController = WxPlatform.initUpdateManager(() => (
  screen !== 'play' || run.won || run.lost || uiState.pauseOpen
));
WxPlatform.initShareMenu(getShareState);
WxPlatform.initRuntimeGuards({
  onLowMemory: () => {
    clearRenderCaches();
    Audio.clearSfxPools();
    Object.keys(thumbCache).forEach((k) => delete thumbCache[k]);
    const activeSrc = run && run.level ? run.level.monsterImage : '';
    Object.keys(monsterImages).forEach((src) => {
      if (src !== activeSrc) delete monsterImages[src];
    });
  },
  onRuntimeError: () => {
    clearDrag();
    uiState.bookDrag = null;
  }
});

wx.onTouchEnd(({ changedTouches }) => finishTouch(changedTouches, false));
wx.onTouchCancel(({ changedTouches }) => finishTouch(changedTouches, true));
wx.onWindowResize?.(resize);
wx.onHide?.(() => {
  clearDrag();
  uiState.bookDrag = null;
  if (screen === 'play' && !run.won && !run.lost && !uiState.pauseOpen && run.deployments > 0) {
    openPauseModal(false);
  }
  Audio.pauseBgm();
});
wx.onShow?.(() => {
  if (bgmBooted) Audio.resumeBgm(settings);
  draw();
  if (needsAnimation()) scheduleFrame();
});
wx.onAudioInterruptionBegin?.(() => {
  Audio.pauseBgm();
});
wx.onAudioInterruptionEnd?.(() => {
  if (bgmBooted) Audio.resumeBgm(settings);
});
resize();
setTimeout(() => {
  preloadCampSprites(() => {
    if (viewport && screen === 'play') draw();
  });
  preloadLevelAssets(nextPlayableLevel());
}, 60);
