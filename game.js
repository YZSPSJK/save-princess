const {
  levels, palette, getTone, getVisualTone, collectionCategories, rotateDuration, comboIdleStepMs, archerBadge, loadCompleted, saveCompleted,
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
const Theme = require('./js/storybook-theme.js');
const UIAssets = require('./js/ui-assets.js');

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
  shareToastUntil: 0,
  pressedRect: null,
  pressedUntil: 0,
  gameClubSlot: null,
  gameClubNativeActive: false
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
let screenShakePeak = 180;
let screenShakePower = 0;
let comboFx = {
  lastCombo: 0,
  lastTier: 0,
  tierUpAt: 0,
  lastDropAt: 0,
  lastColorClearAt: 0,
  rings: []
};
let lastArrowCount = 0;
let lastLostState = false;
let bgmBooted = false;
let appHidden = false;
let updateController = null;
let gameClubController = null;

const GAME_CLUB_TRANSPARENT_IMG = 'assets/ui/transparent.png';

function resolveGameClubSpec(now) {
  const layouts = BookUI.GAME_CLUB_LAYOUTS;
  if (appHidden || !viewport || !layouts) return null;

  if (screen === 'home') {
    if (uiState.settingsOpen || uiState.ageNoticeOpen || uiState.privacyOpen) return null;
    return { slot: 'home', mode: 'image', image: GAME_CLUB_TRANSPARENT_IMG, box: layouts.home.iconBox };
  }

  if (screen === 'play' && run) {
    if (uiState.pauseOpen) {
      return { slot: 'pause', mode: 'image', image: GAME_CLUB_TRANSPARENT_IMG, box: layouts.pause };
    }
    if (run.lost && now - (run.lostAt || now) >= DEFEAT_MODAL_DELAY) {
      return { slot: 'defeat', mode: 'image', image: GAME_CLUB_TRANSPARENT_IMG, box: layouts.defeat };
    }
    if (run.won && now - run.wonAt >= VICTORY_MODAL_DELAY) {
      return { slot: 'victory', mode: 'image', image: GAME_CLUB_TRANSPARENT_IMG, box: layouts.victory };
    }
    if (!run.won && !run.lost && !currentGuide(run)) {
      return { slot: 'playHeader', mode: 'image', image: GAME_CLUB_TRANSPARENT_IMG, box: layouts.playHeader.iconBox };
    }
  }

  return null;
}

function syncGameClubButton(now = Date.now()) {
  if (!gameClubController) {
    uiState.gameClubSlot = null;
    uiState.gameClubNativeActive = false;
    return;
  }
  const spec = resolveGameClubSpec(now);
  if (!spec || !spec.box) {
    gameClubController.sync({ show: false });
    uiState.gameClubSlot = null;
    uiState.gameClubNativeActive = false;
    return;
  }
  const box = spec.box;
  const shown = gameClubController.sync({
    show: true,
    mode: spec.mode,
    icon: spec.icon,
    image: spec.image,
    text: spec.text,
    rect: {
      left: viewport.x + box.x * viewport.scale,
      top: viewport.y + box.y * viewport.scale,
      width: box.w * viewport.scale,
      height: box.h * viewport.scale
    }
  });
  uiState.gameClubSlot = spec.slot;
  uiState.gameClubNativeActive = Boolean(shown);
}

function openGameClubFallback() {
  if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
    try {
      wx.showToast({ title: '请在微信最新版中打开游戏圈', icon: 'none', duration: 1800 });
    } catch (_) {}
  }
}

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

function isBgArtCode(level, ch) {
  if (ch === '.' || ch === '-') return true;
  if (level && Array.isArray(level.bgCodes)) return level.bgCodes.includes(ch);
  return ch === 'X' || ch === 'Y' || ch === 'Z';
}

function getArtTone(level, ch) {
  if (level && level.artPalette && level.artPalette[ch]) return level.artPalette[ch];
  return getTone(level, ch);
}

function drawLevelArtThumbnail(level, x, y, size) {
  const useVisual = Boolean(level && level.visualRows && level.visualPalette);
  const rows = useVisual ? level.visualRows : (level.rawRows || level.rows);
  if (!rows || !rows.length) return;
  const n = rows.length;
  const bgVisualSet = useVisual ? new Set(level.bgVisualCodes || ['x', 'y', 'z']) : null;
  const skipCell = (ch) => (useVisual ? (ch === '.' || ch === '-' || bgVisualSet.has(ch)) : isBgArtCode(level, ch));
  const toneFor = (ch) => (useVisual ? (level.visualPalette[ch] || getArtTone(level, ch)) : getArtTone(level, ch));
  const key = `artv2:${level.id ?? level.title}:${n}`;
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
                if (skipCell(ch)) continue;
                octx.fillStyle = toneFor(ch).main;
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
      if (skipCell(ch)) continue;
      const tone = toneFor(ch);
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
  const isFullBleed = (x <= 0 && w >= width) || w <= 6 || h <= 8;
  if (!isFullBleed && Theme) {
    const r = Math.min(14, Math.max(5, Math.min(w, h) * 0.22));
    const shadowAlpha = (fill && fill !== 'transparent' && h >= 24 && w >= 60) ? 0.13 : 0;
    Theme.drawPaperCard(ctx, x, y, w, h, {
      radius: r,
      fill: fill === undefined ? '#fffbf2' : fill,
      border: border || null,
      lineWidth,
      shadowAlpha,
      shadowDy: h >= 80 ? 4 : 2.2
    });
    return;
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }
}

function text(label, x, y, size, color = ink, align = 'left', bold = false, maxWidth = width) {
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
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

function isRectPressed(x, y, w, h) {
  const pr = uiState.pressedRect;
  if (!pr || Date.now() >= uiState.pressedUntil) return false;
  return Math.abs(pr.x - x) < 1 && Math.abs(pr.y - y) < 1 && Math.abs(pr.w - w) < 1;
}

function button(label, x, y, w, h, action, { selected = false, disabled = false, focusKey = null, bypassGuide = false, variant = 'default' } = {}) {
  const fontSize = h >= 48 ? 14.5 : (h >= 40 ? 13 : (h <= 24 ? 10.5 : 12));
  if (Theme) {
    Theme.drawTactileButton(ctx, label, x, y, w, h, {
      selected,
      disabled,
      pressed: isRectPressed(x, y, w, h),
      variant,
      fontSize
    });
  } else {
    panel(x, y, w, h, selected ? '#ffb946' : '#fff7e6', selected ? '#b86812' : '#cfa26b', selected ? 1.5 : 1);
    text(label, x + w / 2, y + h / 2, fontSize, disabled ? '#b09a84' : (selected ? '#3d2108' : ink), 'center', true, w - 6);
  }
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
  screenShakePeak = 180;
  screenShakePower = 0;
  comboFx = { lastCombo: 0, lastTier: 0, tierUpAt: 0, lastDropAt: 0, lastColorClearAt: 0, rings: [] };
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

let pressedTimer = null;

function openPauseModal(preArmRestart = false) {
  if (screen !== 'play') return;
  if (run.won) {
    // 胜利演出等待期间点菜单，立刻展开胜利结算卡，避免按钮无响应
    run.wonAt = Math.min(run.wonAt || Date.now(), Date.now() - VICTORY_MODAL_DELAY);
    draw();
    return;
  }
  if (run.lost) {
    run.lostAt = Math.min(run.lostAt || Date.now(), Date.now() - DEFEAT_MODAL_DELAY);
    draw();
    return;
  }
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
  if (uiState.bookDrag?.active) return;
  if (uiState.bookFlip) {
    // 连点翻页按钮时先立刻落地当前正在翻的页，避免按钮看似“点不动”
    uiState.bookPage = uiState.bookFlip.finalPage;
    uiState.bookFlip = null;
  }
  const chLevels = BookUI.getChapterLevels(levels, uiState.bookChapterId);
  const clamped = Math.max(0, Math.min(chLevels.length - 1, targetPage));
  if (clamped === uiState.bookPage) {
    draw();
    return;
  }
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
  const basePage = uiState.bookFlip ? uiState.bookFlip.finalPage : uiState.bookPage;
  flipToPage(basePage + delta);
}

function openMenu() {
  openHome();
}

function openCodex(category = 'all') {
  clearDrag();
  animation = null;
  uiState.settingsOpen = false;
  codexChapter = 'all';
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
      openGameClubFallback,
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
        if (needsAnimation()) scheduleFrame();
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
        if (needsAnimation()) scheduleFrame();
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
        if (needsAnimation()) scheduleFrame();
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
  if (run.won || run.lost) {
    loadLevel(run.index);
    return;
  }
  const hasProgress = run.deployments > 0 || run.removed > 0 || run.turns !== run.level.turns;
  if (!hasProgress) {
    loadLevel(run.index);
    return;
  }
  openPauseModal(true);
}

function drawHeader() {
  Theme.drawPaperCard(ctx, 10, 4, 340, 37, { radius: 12, border: '#cfa063', lineWidth: 1.6, shadowDy: 2.5 });
  Theme.fillRound(ctx, 14, 7.5, 28, 29, 8, '#ffebb8');
  Theme.strokeRound(ctx, 14, 7.5, 28, 29, 8, '#cc9449', 1.2);
  Theme.drawStorybookCrown(ctx, 28, 22.5, 0.92);
  Theme.drawStyledText(ctx, run.level.title || '救出公主', 48, 15, 14, '#47280d', {
    align: 'left',
    maxWidth: 138
  });
  text(`${run.level.label}`, 48, 31, 9.6, '#9e5d18', 'left', true, 138);

  // 游戏内顶部栏游戏圈入口（Canvas 绘制统一绘本风立体「圈子」按钮，原生透明 GameClubButton 覆盖完整热区）
  const hdrClub = BookUI.GAME_CLUB_LAYOUTS.playHeader;
  const hdrClubNative = Boolean(uiState.gameClubNativeActive && uiState.gameClubSlot === 'playHeader');
  const hdrClubAllowed = !run.won && !run.lost && !uiState.pauseOpen && !currentGuide(run);
  if (hdrClubAllowed) {
    const clubPressed = !hdrClubNative && isRectPressed(hdrClub.x, hdrClub.y, hdrClub.w, hdrClub.h);
    const clubLabel = hdrClub.text || '圈子';
    if (Theme && typeof Theme.drawTactileButton === 'function') {
      Theme.drawTactileButton(ctx, clubLabel, hdrClub.x, hdrClub.y, hdrClub.w, hdrClub.h, {
        variant: 'green',
        fontSize: 11.5,
        pressed: clubPressed
      });
    } else {
      panel(hdrClub.x, hdrClub.y, hdrClub.w, hdrClub.h, '#3cab65', '#21693e', 1.5);
      text(clubLabel, hdrClub.x + hdrClub.w / 2, hdrClub.y + hdrClub.h / 2, 11.5, '#ffffff', 'center', true);
    }
    if (!hdrClubNative) {
      hitAreas.push({
        x: hdrClub.x,
        y: hdrClub.y,
        w: hdrClub.w,
        h: hdrClub.h,
        bypassGuide: true,
        action: openGameClubFallback
      });
    }
  }

  button('重开', 238, 7.5, 50, 29, handleQuickRestart, { bypassGuide: true });
  button('菜单', 294, 7.5, 50, 29, () => openPauseModal(false), { selected: true, bypassGuide: true });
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

function isTimerGroupIntact(cells, g) {
  for (let dy = 0; dy < g.h; dy++) {
    for (let dx = 0; dx < g.w; dx++) {
      if (!isPixel(cells[g.y + dy]?.[g.x + dx])) return false;
    }
  }
  return true;
}

function drawSolidMergedBlock(gx, gy, gw, gh, tone, borderColor, innerBorderColor) {
  const pad = 0.6;
  const x = gx + pad;
  const y = gy + pad;
  const w = gw - pad * 2;
  const h = gh - pad * 2;
  const r = Math.max(4, Math.min(8, Math.min(w, h) * 0.2));

  // 1. 厚实立体底座
  Theme.fillRound(ctx, x, y + 1.8, w, h - 1.0, r, tone.dark);
  // 2. 完整同色大方块主体（无内部 1x1 格线）
  Theme.fillRound(ctx, x, y, w, h - 1.8, r, tone.main);
  // 3. 顶部柔和釉面高光带
  Theme.fillRound(ctx, x + 2, y + 1.5, w - 4, Math.max(4, (h - 4) * 0.30), Math.max(2, r * 0.65), tone.light);
  // 4. 外层高质感边框
  Theme.strokeRound(ctx, x + 0.6, y + 0.6, w - 1.2, h - 2.4, r, borderColor, 2.2);
  if (innerBorderColor) {
    Theme.strokeRound(ctx, x + 2.6, y + 2.6, w - 5.2, h - 6.4, Math.max(2, r - 2), innerBorderColor, 1);
  }
}

function drawTileMergedGroups(row, col, tileX, tileY, step) {
  const tSize = run.level.tileSize;
  const originX = col * tSize;
  const originY = row * tSize;

  // 合并护甲块：整块立体圆角大方块 + 居中大号清晰数字（不再露出里面多余的 1×1 小格子，也不再叠多余黑底小框）
  (run.armorGroups || []).forEach((g) => {
    if (g.hp <= 0) return;
    if (g.x < originX || g.x >= originX + tSize || g.y < originY || g.y >= originY + tSize) return;
    const gx = tileX + 4 + (g.x - originX) * step;
    const gy = tileY + 4 + (g.y - originY) * step;
    const gw = g.w * step;
    const gh = g.h * step;
    const tone = getTone(run, g.color);
    const cx = gx + gw / 2;
    const cy = gy + gh / 2;
    const fontSize = Math.min(18, Math.max(12, Math.min(gw, gh) * 0.46));
    ctx.save();
    drawSolidMergedBlock(gx, gy, gw, gh, tone, '#ffffff', 'rgba(34, 24, 54, 0.45)');
    Theme.drawStyledText(ctx, String(g.hp), cx, cy + 0.5, fontSize, '#ffffff', {
      stroke: '#241838',
      strokeWidth: 3.2
    });
    ctx.restore();
  });

  // 定时魔球块：完整时画成纯净大方块并叠放高清红宝石魔球徽章 + 居中清晰倒计时数字
  const timerOrbImg = UIAssets ? UIAssets.get('fxTimerOrb') : null;
  (run.timerGroups || []).forEach((g) => {
    if (!isGroupAlive(run.cells, g)) return;
    if (g.x < originX || g.x >= originX + tSize || g.y < originY || g.y >= originY + tSize) return;
    const gx = tileX + 4 + (g.x - originX) * step;
    const gy = tileY + 4 + (g.y - originY) * step;
    const gw = g.w * step;
    const gh = g.h * step;
    const tone = getTone(run, g.color);
    const intact = isTimerGroupIntact(run.cells, g);
    const borderCol = g.timer <= 3 ? '#ff3b5c' : '#ff8c42';
    const cx = gx + gw / 2;
    const cy = gy + gh / 2;
    const fontSize = Math.min(16, Math.max(11, Math.min(gw, gh) * 0.42));
    ctx.save();
    if (intact) {
      drawSolidMergedBlock(gx, gy, gw, gh, tone, borderCol, 'rgba(255, 240, 224, 0.55)');
    } else {
      Theme.strokeRound(ctx, gx + 1, gy + 1, gw - 2, gh - 2, 5, borderCol, 2.2);
    }
    if (timerOrbImg && typeof ctx.drawImage === 'function') {
      const orbSize = Math.min(gw, gh) * 0.92;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(timerOrbImg, cx - orbSize / 2, cy - orbSize / 2 - orbSize * 0.06, orbSize, orbSize);
    }
    Theme.drawStyledText(ctx, String(g.timer), cx, cy + 1.5, fontSize, g.timer <= 3 ? '#ffe3e8' : '#fffdf5', {
      stroke: '#540a1a',
      strokeWidth: 3.2
    });
    ctx.restore();
  });
}

function drawOuterRing(layout) {
  const { outer } = layout;
  const holdingWhole = drag && drag.whole && !drag.armed;
  const armedWhole = drag && drag.whole && drag.armed;

  // Handcrafted Walnut Storybook Frame with recessed shadow
  Theme.fillRound(ctx, outer.x + 1, outer.y + 5, outer.size, outer.size, 18, 'rgba(38, 22, 8, 0.26)');
  let frameFill = '#b57e43';
  if (typeof ctx.createLinearGradient === 'function') {
    const wg = ctx.createLinearGradient(outer.x, outer.y, outer.x, outer.y + outer.size);
    wg.addColorStop(0, armedWhole ? '#f5b342' : (holdingWhole ? '#dead54' : '#cf995c'));
    wg.addColorStop(1, armedWhole ? '#c97816' : '#8c5825');
    frameFill = wg;
  }
  Theme.fillRound(ctx, outer.x, outer.y, outer.size, outer.size, 18, frameFill);
  Theme.strokeRound(ctx, outer.x, outer.y, outer.size, outer.size, 18, armedWhole ? '#7a3e05' : '#593310', 2);
  Theme.strokeRound(ctx, outer.x + 2.5, outer.y + 2.5, outer.size - 5, outer.size - 5, 15.5, 'rgba(255, 240, 200, 0.35)', 1);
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
    // Recessed walnut tray behind 2x2 sub-boards
    Theme.fillRound(ctx, bx - 5, by - 5, bsize + 10, bsize + 10, 12, '#543519');
  } else {
    // Single-board carved walnut frame + soft porcelain tray
    Theme.fillRound(ctx, bx - 9, by - 5, bsize + 18, bsize + 18, 16, 'rgba(38, 22, 8, 0.25)');
    Theme.fillRound(ctx, bx - 9, by - 9, bsize + 18, bsize + 18, 16, '#ad763c');
    Theme.strokeRound(ctx, bx - 9, by - 9, bsize + 18, bsize + 18, 16, '#5c3410', 2);
    Theme.fillRound(ctx, bx - 4, by - 4, bsize + 8, bsize + 8, 11, '#dcebf7');
    Theme.strokeRound(ctx, bx - 4, by - 4, bsize + 8, bsize + 8, 11, whole && (animation || drag?.armed) ? '#e58e15' : '#9eb8cf', 1.6);
  }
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
        const border = locked ? '#c96b7e' : (isArmedTile ? '#e58e15' : (isHoldingTile ? '#e5a93c' : '#a9c2d6'));
        const fill = locked ? '#ebd3dc' : (isArmedTile ? '#fff2cf' : '#dfeef9');
        Theme.fillRound(ctx, x + 1.5, y + 1.5, tile - 3, tile - 3, 9, fill);
        Theme.strokeRound(ctx, x + 1.5, y + 1.5, tile - 3, tile - 3, 9, border, isArmedTile ? 2.2 : 1.2);
      } else if (isArmedTile || isHoldingTile) {
        Theme.fillRound(ctx, x + 1, y + 1, tile - 2, tile - 2, 9, 'rgba(255, 245, 219, 0.4)');
        Theme.strokeRound(ctx, x + 1, y + 1, tile - 2, tile - 2, 9, isArmedTile ? '#e58e15' : '#e5a93c', 2);
      }
      // 预收集本宫格内将被整块渲染的合并大块坐标（护甲块 & 完整的定时魔球块），避免在底下重复画 1×1 小格
      const mergedHiddenCells = new Set();
      (run.armorGroups || []).forEach((g) => {
        if (g.hp <= 0) return;
        for (let dy = 0; dy < g.h; dy++) {
          for (let dx = 0; dx < g.w; dx++) mergedHiddenCells.add(`${g.x + dx},${g.y + dy}`);
        }
      });
      (run.timerGroups || []).forEach((g) => {
        if (!isTimerGroupIntact(cells, g)) return;
        for (let dy = 0; dy < g.h; dy++) {
          for (let dx = 0; dx < g.w; dx++) mergedHiddenCells.add(`${g.x + dx},${g.y + dy}`);
        }
      });

      // 计算当前箭楼上弓手在底排可直接命中的同色系目标，供轻量瞄准微光提示
      const wallColors = new Set();
      let hasWildWall = false;
      run.walls.forEach((w) => {
        if (w && w.count > 0) {
          if (w.color === 'W' || w.type === 'wild') hasWildWall = true;
          else wallColors.add(w.color);
        }
      });
      const aimedBottomSet = new Set();
      if (!animation && (hasWildWall || wallColors.size > 0)) {
        const boardN = cells.length;
        for (let cx = 0; cx < boardN; cx++) {
          for (let cy = boardN - 1; cy >= 0; cy--) {
            const c = cells[cy][cx];
            if (!isPixel(c)) continue;
            if (c.frozen || c.vine) break;
            if (c.shield && c.shield !== 'S') break;
            if (hasWildWall || wallColors.has(c.color)) aimedBottomSet.add(`${cx},${cy}`);
            break;
          }
        }
      }

      for (let iy = 0; iy < level.tileSize; iy++) {
        for (let ix = 0; ix < level.tileSize; ix++) {
          const cellX = col * level.tileSize + ix;
          const cellY = row * level.tileSize + iy;
          const cell = cells[cellY][cellX];
          if (!isPixel(cell)) continue;
          if (mergedHiddenCells.has(`${cellX},${cellY}`)) continue;
          const px = x + 4 + ix * step;
          const py = y + 4 + iy * step;
          // 视觉层渲染 6~10 种精细原画色，逻辑层按 4~5 大色系统一消除
          const cellTone = getVisualTone(run, cell);
          if (isBgArtCode(level, cell.color) && typeof Theme.drawMatteBgCell === 'function') {
            Theme.drawMatteBgCell(ctx, px, py, step, cellTone, cell);
          } else {
            Theme.drawEnamelCell(ctx, px, py, step, cellTone, cell);
          }
          if (aimedBottomSet.has(`${cellX},${cellY}`)) {
            const pulse = 0.45 + 0.45 * Math.sin(now / 190);
            ctx.save();
            ctx.strokeStyle = `rgba(255, 236, 138, ${pulse.toFixed(2)})`;
            ctx.lineWidth = 1.6;
            ctx.strokeRect(px + 1, py + 1, step - 2, step - 2);
            ctx.restore();
          }
        }
      }
      // 主体与背景交界处绘制 1.1px 柔和轮廓隔离线，让原色主角剪影清晰浮出满格背景
      ctx.save();
      ctx.strokeStyle = level.bgToneMode === 'dark' ? 'rgba(255, 250, 236, 0.52)' : 'rgba(42, 26, 16, 0.42)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (let iy = 0; iy < level.tileSize; iy++) {
        for (let ix = 0; ix < level.tileSize; ix++) {
          const cellX = col * level.tileSize + ix;
          const cellY = row * level.tileSize + iy;
          const cell = cells[cellY][cellX];
          if (!isPixel(cell) || isBgArtCode(level, cell.color)) continue;
          const px = x + 4 + ix * step;
          const py = y + 4 + iy * step;
          // 上邻
          if (iy > 0) {
            const up = cells[cellY - 1][cellX];
            if (isPixel(up) && isBgArtCode(level, up.color)) { ctx.moveTo(px, py); ctx.lineTo(px + step, py); }
          }
          // 下邻
          if (iy + 1 < level.tileSize) {
            const dn = cells[cellY + 1][cellX];
            if (isPixel(dn) && isBgArtCode(level, dn.color)) { ctx.moveTo(px, py + step); ctx.lineTo(px + step, py + step); }
          }
          // 左邻
          if (ix > 0) {
            const lt = cells[cellY][cellX - 1];
            if (isPixel(lt) && isBgArtCode(level, lt.color)) { ctx.moveTo(px, py); ctx.lineTo(px, py + step); }
          }
          // 右邻
          if (ix + 1 < level.tileSize) {
            const rt = cells[cellY][cellX + 1];
            if (isPixel(rt) && isBgArtCode(level, rt.color)) { ctx.moveTo(px + step, py); ctx.lineTo(px + step, py + step); }
          }
        }
      }
      ctx.stroke();
      ctx.restore();
      drawTileMergedGroups(row, col, x, y, step);
      if (locked && side > 1) {
        const lockImg = UIAssets ? UIAssets.get('fxLock') : null;
        if (lockImg && typeof ctx.drawImage === 'function') {
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(lockImg, x + tile - 23, y + 2, 21, 21);
          ctx.restore();
        } else {
          Theme.fillRound(ctx, x + tile - 21, y + 4, 17, 15, 5, 'rgba(42, 24, 46, 0.88)');
          Theme.strokeRound(ctx, x + tile - 21, y + 4, 17, 15, 5, '#e3a6be', 1);
          text('锁', x + tile - 12.5, y + 11.5, 9, '#ffd7e6', 'center', true);
        }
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
  const cx = cage.x + cage.w / 2;

  if (!isPrincessBoss) {
    // Non-Boss Stages: Sealed Starlight Codex Treasure Chest
    const chestImg = UIAssets.get('chest');
    if (chestImg) {
      if (opened > 0.05 && typeof ctx.createRadialGradient === 'function') {
        ctx.save();
        const glow = ctx.createRadialGradient(cx, cage.y + cage.h / 2, 3, cx, cage.y + cage.h / 2, 28);
        glow.addColorStop(0, `rgba(255, 232, 138, ${0.85 * opened})`);
        glow.addColorStop(1, 'rgba(255, 232, 138, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cage.y + cage.h / 2, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const bounce = opened > 0 ? Math.sin(opened * Math.PI) * 5 : Math.sin(now / 520) * 1.1;
      const scaleBoost = 1 + opened * 0.14;
      UIAssets.drawContain(ctx, chestImg, cx, cage.y + cage.h - 2 - bounce, 48 * scaleBoost, 44 * scaleBoost, {
        anchorBottom: true,
        alpha: opened > 0.85 ? Math.max(0.25, 1 - (opened - 0.85) * 4) : 1
      });
      return;
    }
    const lidLift = opened * 12;
    panel(cage.x + 2, cage.y + 14, cage.w - 4, cage.h - 14, '#7a4a24', '#3d220e', 1.5);
    if (opened > 0.05) {
      ctx.save();
      ctx.globalAlpha = opened * 0.85;
      ctx.fillStyle = '#ffe28a';
      ctx.fillRect(cage.x + 5, cage.y + 12 - lidLift * 0.4, cage.w - 10, 12 + lidLift * 0.4);
      ctx.restore();
    }
    panel(cage.x, cage.y + 3 - lidLift, cage.w, 15, '#9e622f', '#3d220e', 1.5);
    ctx.fillStyle = '#f2c155';
    ctx.fillRect(cage.x + 9, cage.y + 4 - lidLift, 5, 13);
    ctx.fillRect(cage.x + cage.w - 14, cage.y + 4 - lidLift, 5, 13);
    ctx.fillRect(cage.x + 10, cage.y + 16, 4, cage.h - 17);
    ctx.fillRect(cage.x + cage.w - 14, cage.y + 16, 4, cage.h - 17);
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
  const ch = run.level.chapter || 1;
  const princessImg = UIAssets.getPrincess(ch);
  const cageImg = UIAssets.get('cage');
  if (cageImg) {
    if (opened > 0.05 && typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      const glow = ctx.createRadialGradient(cx, cage.y + cage.h / 2, 4, cx, cage.y + cage.h / 2, 30);
      glow.addColorStop(0, `rgba(255, 224, 148, ${0.72 * opened})`);
      glow.addColorStop(1, 'rgba(255, 224, 148, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cage.y + cage.h / 2, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Draw captive chapter princess behind the wide-gapped cage bars
      if (princessImg) {
        UIAssets.drawContain(ctx, princessImg, cx, cage.y + cage.h - 5, 28, 32, {
          anchorBottom: true,
          flipX: ch <= 2
        });
      } else {
        Theme.drawStorybookPrincess(ctx, cx, cage.y + 24, 0.9, run.level, ch - 1);
      }
    }
    const barAlpha = 1 - opened;
    if (barAlpha > 0.02) {
      UIAssets.drawContain(ctx, cageImg, cx, cage.y + cage.h + 1 - opened * 12, 42, 50, {
        anchorBottom: true,
        alpha: barAlpha
      });
    }
    return;
  }

  panel(cage.x - 2, cage.y - 4, cage.w + 4, 5, '#534166', '#8a73a0');
  panel(cage.x, cage.y, cage.w, cage.h, '#140d22', '#6e5b82', 1.5);
  panel(cage.x - 2, cage.y + cage.h - 1, cage.w + 4, 5, '#4d3b5e', '#7c6790');

  if (opened > 0) {
    ctx.save();
    ctx.globalAlpha = opened * 0.65;
    Theme.fillRound(ctx, cage.x + 2, cage.y + 2, cage.w - 4, cage.h - 4, 6, '#ffd994');
    ctx.restore();
  } else {
    Theme.fillRound(ctx, cage.x + 5, cage.y + 5, cage.w - 10, cage.h - 8, 5, '#221738');
    if (princessImg) {
      UIAssets.drawContain(ctx, princessImg, cx, cage.y + cage.h - 4, 30, 34, { anchorBottom: true, flipX: ch <= 2 });
    } else {
      Theme.drawStorybookPrincess(ctx, cage.x + cage.w / 2, cage.y + 22, 0.92, run.level, run.index);
    }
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
    const ch = run.level.chapter || 1;
    const princessImg = UIAssets.getPrincess(ch);
    const h = 44 + (128 - 44) * ease;
    if (princessImg) {
      UIAssets.drawContain(ctx, princessImg, px, py, h, h);
    } else {
      const pScale = 1.35 + (4.2 - 1.35) * ease;
      const fh = 34 * pScale;
      if (!Theme.drawStorybookPrincess(ctx, px, py, pScale, run.level, ch - 1)) {
        const w = 30 * pScale;
        paintPrincess(sprite(px - w / 2, py - fh / 2, pScale), run.level, ch - 1);
      }
    }
    if (elapsed >= 1450 && victoryState.thanksLine) {
      const bubbleAlpha = clamp((elapsed - 1450) / 260, 0, 1);
      drawComicBubble(victoryState.thanksLine, px, py - h / 2 - 6, 220, bubbleAlpha);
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
    const my = 204;
    const mw = 292;
    const mh = 268;
    Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d96b7c', lineWidth: 2.4, stitched: true, shadowDy: 6 });
    Theme.drawRibbonBanner(ctx, '挑战失败', width / 2, my + 24, 168, 30);
    text(`${run.level.isPrologue ? '序章' : `第 ${run.level.id} 关`} · ${run.level.title}`, width / 2, my + 58, 12, '#9e5d18', 'center', true);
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
    const defeatClub = BookUI.GAME_CLUB_LAYOUTS.defeat;
    BookUI.drawGameClubActionButton(
      ctx,
      defeatClub.x,
      defeatClub.y,
      defeatClub.w,
      defeatClub.h,
      defeatClub.text,
      openGameClubFallback,
      hitAreas,
      Boolean(uiState.gameClubNativeActive && uiState.gameClubSlot === 'defeat')
    );
    return;
  }

  // Victory modal with unlocked Collection Badge + Post-Level Story Description (bright parchment theme!)
  ctx.fillStyle = 'rgba(28, 22, 40, 0.44)';
  ctx.fillRect(0, 276, width, height - 276);
  const mx = 22;
  const my = 286;
  const mw = 316;
  const mh = 334;
  Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d9993a', lineWidth: 2.4, stitched: true, shadowDy: 6 });
  Theme.drawRibbonBanner(ctx, '通关成功！', width / 2, my + 18, 178, 30);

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
  const victoryClub = BookUI.GAME_CLUB_LAYOUTS.victory;
  BookUI.drawGameClubActionButton(
    ctx,
    victoryClub.x,
    victoryClub.y,
    victoryClub.w,
    victoryClub.h,
    victoryClub.text,
    openGameClubFallback,
    hitAreas,
    Boolean(uiState.gameClubNativeActive && uiState.gameClubSlot === 'victory')
  );
}

function drawStoryIntro() {
  // Soft warm overlay over full-bleed scenic background
  ctx.fillStyle = 'rgba(24, 18, 12, 0.34)';
  ctx.fillRect(-60, -120, width + 120, height + 240);

  const mx = 18;
  const my = 20;
  const mw = 324;
  const mh = 640;
  Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d99a38', lineWidth: 2.4, stitched: true, shadowDy: 6 });

  const logoImg = UIAssets.get('logo');
  if (logoImg) {
    UIAssets.drawContain(ctx, logoImg, width / 2, my + 52, 198, 94);
  } else {
    Theme.drawStorybookCrown(ctx, width / 2, my + 30, 1.35);
    Theme.drawRibbonBanner(ctx, '救出公主', width / 2, my + 70, 194, 31);
  }
  text('✦ 星辉王国 · 童话远征物语 ✦', width / 2, my + 106, 11, '#a86016', 'center', true);

  // Full 4:3 Storybook Pixel Illustration Window
  const artX = mx + 18;
  const artY = my + 120;
  const artW = mw - 36;
  const artH = 216;
  const introArt = UIAssets.get('introArt');
  if (introArt) {
    ctx.save();
    Theme.roundRectPath(ctx, artX, artY, artW, artH, 12);
    if (typeof ctx.clip === 'function') ctx.clip();
    UIAssets.drawCover(ctx, introArt, artX, artY, artW, artH, 0.5);
    ctx.restore();
    Theme.strokeRound(ctx, artX, artY, artW, artH, 12, '#c8954d', 2);
  } else {
    Theme.fillRound(ctx, artX, artY, artW, artH, 12, '#dff1fd');
    Theme.strokeRound(ctx, artX, artY, artW, artH, 12, '#a8c8e0', 1.4);
    drawArcherFast(ctx, mx + 48, artY + 76, 16 * 3.8, 'B', 0, levels[0]);
    const p1 = UIAssets.getPrincess(1);
    if (p1) {
      UIAssets.drawContain(ctx, p1, mx + mw - 76, artY + 136, 78, 92, { anchorBottom: true, flipX: true });
    } else {
      Theme.drawStorybookPrincess(ctx, mx + mw - 76, artY + 104, 2.0, levels[0], 0);
    }
  }

  // Story paragraphs in warm parchment inset
  const textBoxY = artY + artH + 12;
  const textBoxH = 186;
  panel(mx + 18, textBoxY, mw - 36, textBoxH, '#f7ebd5', '#d9bd92');
  const paragraphs = [
    '星辉王国原本和平宁静，由五位各掌祝福的公主共同守护。',
    '某夜，深渊魔王率五大魔将突袭王城，将五位公主分别囚禁在五片奇幻大陆的高塔牢笼之中！',
    '年轻的见习弓骑士，拿起你的长弓出发吧！穿过晨露林地、雾海群岛、琥珀沙海、霜火雪峰与暗夜王城，收集沿途风景、美食与萌宠，救出全部公主！'
  ];
  let curY = textBoxY + 17;
  paragraphs.forEach((para) => {
    const lines = wrapLines(para, 22);
    lines.forEach((line) => {
      text(line, mx + 28, curY, 11.2, ink, 'left', false, mw - 56);
      curY += 17;
    });
    curY += 6;
  });

  // Primary CTA -> Prologue guided stage
  button('踏上旅途 · 进入序章 →', mx + 22, my + 546, mw - 44, 44, () => loadLevel(0), { selected: true, bypassGuide: true });
  button('跳过剧情 · 返回首页', mx + 60, my + 598, mw - 120, 30, openHome, { bypassGuide: true });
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
      triggerShare({ title: `我在《救出公主》收录了童话像素藏品「${colLabel}」，快来看看！` });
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
        const fogImg = UIAssets ? UIAssets.get('fxQueueFog') : null;
        if (fogImg && typeof ctx.drawImage === 'function') {
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(fogImg, x, y, 108, 33);
          ctx.restore();
        } else {
          panel(x, y, 108, 33, '#d5e5f2', '#8faec7');
          text('? 迷雾', x + 54, y + 16.5, 11.5, '#435d75', 'center', true);
        }
        return;
      }
      const ready = row === 0 && canDeploy(run, column);
      const color = getTone(run, archer.color);
      const isHeavy = archer.count >= 30;
      ctx.save();
      if (!ready) ctx.globalAlpha = 0.84;
      Theme.fillRound(ctx, x, y + 3, 108, 30, 10, color.dark);
      Theme.fillRound(ctx, x, y, 108, 30, 10, color.main);
      Theme.strokeRound(ctx, x, y, 108, 30, 10, ready ? '#ffd24c' : color.dark, ready ? 2.2 : 1.2);
      Theme.fillRound(ctx, x + 3, y + 2, 102, 10, 6, 'rgba(255, 255, 255, 0.28)');
      drawArcherFast(ctx, x + 6, y + 2.5, 16 * 1.55, archer.color, 0, run, isHeavy);
      ctx.restore();
      Theme.drawStyledText(ctx, String(archer.count), x + 57, y + 15.5, archer.count >= 100 ? 13 : 15, '#ffffff', {
        stroke: '#2c192b',
        strokeWidth: 2.8
      });
      const badge = archerBadge(archer);
      if (badge) {
        const bg = archer.type === 'bomb' ? '#b8352a' : (archer.type === 'pierce' ? '#25608a' : '#73388c');
        Theme.fillRound(ctx, x + 82, y + 5.5, 20, 19, 6, bg);
        Theme.strokeRound(ctx, x + 82, y + 5.5, 20, 19, 6, '#ffe07d', 1.2);
        text(badge, x + 92, y + 15.2, 10.5, '#fff8e7', 'center', true);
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
    hitAreas.push({ x: 0, y: 44, w: width, h: 612, bypassGuide: true, action: () => {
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

function triggerScreenShake(now, duration = 180, power = 3.5) {
  const active = now < screenShakeUntil;
  screenShakeUntil = Math.max(screenShakeUntil, now + duration);
  screenShakePeak = active ? Math.max(screenShakePeak, duration) : Math.max(1, duration);
  screenShakePower = active ? Math.max(screenShakePower, power) : power;
}

function getComboTier(combo) {
  if (combo >= 40) {
    return {
      level: 5,
      title: '破晓无双★',
      bgTop: '#ffdf6b',
      bgMid: '#ff5e8e',
      bgBot: '#7c4dff',
      border: '#ffffff',
      numCol: '#fffef2',
      labelCol: '#fff3b8',
      stroke: '#36104a',
      aura: 'rgba(255, 220, 108, 0.56)',
      barCol: '#fff6a6',
      sparkColors: ['#ffe866', '#ff6699', '#6ee7ff', '#ffffff'],
      flameOuter: [196, 36, 138],
      flameMid: [255, 118, 56],
      flameCore: [255, 248, 186],
      flameMidHex: '#ff7638',
      flameCoreHex: '#fff8ba',
      flamePower: 1.42,
      numSize: 28,
      labelSize: 13
    };
  }
  if (combo >= 25) {
    return {
      level: 4,
      title: '星辉暴走!!!',
      bgTop: '#d46bff',
      bgMid: '#ff4f8b',
      bgBot: '#b81d62',
      border: '#ffe97d',
      numCol: '#fff9cf',
      labelCol: '#ffe68c',
      stroke: '#3c0b38',
      aura: 'rgba(212, 107, 255, 0.48)',
      barCol: '#ffe675',
      sparkColors: ['#ffe675', '#e49bff', '#6ecbff', '#ffffff'],
      flameOuter: [98, 42, 224],
      flameMid: [54, 174, 255],
      flameCore: [224, 249, 255],
      flameMidHex: '#36aeff',
      flameCoreHex: '#e0f9ff',
      flamePower: 1.22,
      numSize: 25.5,
      labelSize: 12.5
    };
  }
  if (combo >= 15) {
    return {
      level: 3,
      title: '烈焰狂袭!!',
      bgTop: '#ff7a59',
      bgMid: '#e82c5b',
      bgBot: '#a8133a',
      border: '#ffd873',
      numCol: '#fff6c2',
      labelCol: '#ffe49e',
      stroke: '#450a18',
      aura: 'rgba(255, 86, 106, 0.42)',
      barCol: '#ffcf5c',
      sparkColors: ['#ffcf5c', '#ff6b6b', '#ffb84d', '#ffffff'],
      flameOuter: [224, 38, 38],
      flameMid: [255, 138, 24],
      flameCore: [255, 244, 168],
      flameMidHex: '#ff8a18',
      flameCoreHex: '#fff4a8',
      flamePower: 0.95,
      numSize: 22.5,
      labelSize: 11.8
    };
  }
  if (combo >= 8) {
    return {
      level: 2,
      title: '疾风连射!',
      bgTop: '#ffd452',
      bgMid: '#ff8a1f',
      bgBot: '#d9570b',
      border: '#ffefb0',
      numCol: '#fffbe0',
      labelCol: '#fff0bd',
      stroke: '#4f1e05',
      aura: 'rgba(255, 162, 46, 0.34)',
      barCol: '#fff099',
      sparkColors: ['#ffe275', '#ff9b30', '#ffffff'],
      flameOuter: [232, 92, 18],
      flameMid: [255, 178, 44],
      flameCore: [255, 246, 194],
      flameMidHex: '#ffb22c',
      flameCoreHex: '#fff6c2',
      flamePower: 0.62,
      numSize: 20.5,
      labelSize: 11.2
    };
  }
  if (combo >= 3) {
    return {
      level: 1,
      title: '连击',
      bgTop: '#ffe98c',
      bgMid: '#f2a92c',
      bgBot: '#c97614',
      border: '#fff5c8',
      numCol: '#fffef0',
      labelCol: '#fff4cc',
      stroke: '#522607',
      aura: 'rgba(255, 212, 92, 0.24)',
      barCol: '#fff4b0',
      sparkColors: ['#ffe87d', '#ffffff'],
      flamePower: 0,
      numSize: 18,
      labelSize: 10.8
    };
  }
  return null;
}

// 方案 1：小丑牌风格离屏像素噪声火焰（2D FBM 滚动噪声 + 胶囊距离场 + 3 阶硬切卡通色带，30fps 刷新缓冲 + 60fps 近邻放大贴图）
const FLAME_PIX_W = 116;
const FLAME_PIX_H = 68;
const FLAME_PERM = new Uint8Array(512);
const FLAME_VALS = new Float32Array(256);
(() => {
  let s = 1337;
  for (let i = 0; i < 256; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    FLAME_VALS[i] = s / 4294967296;
    FLAME_PERM[i] = i;
  }
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = FLAME_PERM[i];
    FLAME_PERM[i] = FLAME_PERM[j];
    FLAME_PERM[j] = tmp;
  }
  for (let i = 0; i < 256; i++) FLAME_PERM[i + 256] = FLAME_PERM[i];
})();

let comboFlameBuf = null;

function ensureComboFlameBuffer() {
  if (comboFlameBuf !== null) return comboFlameBuf || null;
  try {
    let off = null;
    if (typeof wx !== 'undefined' && typeof wx.createCanvas === 'function') {
      off = wx.createCanvas();
    } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      off = document.createElement('canvas');
    }
    if (!off || typeof off.getContext !== 'function') {
      comboFlameBuf = false;
      return null;
    }
    off.width = FLAME_PIX_W;
    off.height = FLAME_PIX_H;
    const offCtx = off.getContext('2d');
    if (!offCtx || typeof offCtx.createImageData !== 'function' || typeof offCtx.putImageData !== 'function') {
      comboFlameBuf = false;
      return null;
    }
    comboFlameBuf = {
      canvas: off,
      ctx: offCtx,
      img: offCtx.createImageData(FLAME_PIX_W, FLAME_PIX_H),
      lastUpdateAt: -9999,
      lastTier: -1
    };
    return comboFlameBuf;
  } catch (_) {
    comboFlameBuf = false;
    return null;
  }
}

function flameNoise2D(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const X = xi & 255;
  const Y = yi & 255;
  const aa = FLAME_VALS[FLAME_PERM[FLAME_PERM[X] + Y]];
  const ba = FLAME_VALS[FLAME_PERM[FLAME_PERM[X + 1] + Y]];
  const ab = FLAME_VALS[FLAME_PERM[FLAME_PERM[X] + Y + 1]];
  const bb = FLAME_VALS[FLAME_PERM[FLAME_PERM[X + 1] + Y + 1]];
  const x1 = aa + (ba - aa) * u;
  const x2 = ab + (bb - ab) * u;
  return x1 + (x2 - x1) * v;
}

function drawComboPixelFlame(pillW, pillH, tier, now, intensity, hitSurge) {
  if (!tier || !(tier.flamePower > 0) || intensity <= 0.04) return;
  const buf = ensureComboFlameBuffer();
  if (!buf || typeof ctx.drawImage !== 'function') return;

  const pixelScale = 2.2;
  const boxW = FLAME_PIX_W * pixelScale;
  const boxH = FLAME_PIX_H * pixelScale;
  const localCx = FLAME_PIX_W * 0.5;
  const localCy = FLAME_PIX_H * 0.68;
  const t = now * 0.001;

  // 30fps 刷新噪声缓冲（切档或刚命中时立即刷新），低端机型也能稳定 60fps
  const needUpdate = (now - buf.lastUpdateAt >= 32) || (buf.lastTier !== tier.level) || (hitSurge > 0.72 && now - buf.lastUpdateAt >= 16);
  if (needUpdate) {
    buf.lastUpdateAt = now;
    buf.lastTier = tier.level;
    const data = buf.img.data;
    const halfPillX = (pillW * 0.5) / pixelScale;
    const halfPillY = (pillH * 0.5) / pixelScale;
    const capR = halfPillY;
    const segHalf = Math.max(0, halfPillX - capR);

    const power = tier.flamePower * intensity * (1 + hitSurge * 0.28);
    const riseHeight = 6.2 + 12.2 * power;
    const sideReach = 3.0 + 4.2 * power;
    const cOut = tier.flameOuter;
    const cMid = tier.flameMid;
    const cCore = tier.flameCore;
    const speed = 3.6 + tier.level * 0.7;

    for (let py = 0; py < FLAME_PIX_H; py++) {
      const dy = py - localCy;
      const upFactor = dy < 0 ? (-dy / riseHeight) : (dy / (halfPillY + 4.5));
      for (let px = 0; px < FLAME_PIX_W; px++) {
        const off = (py * FLAME_PIX_W + px) * 4;
        const dx = px - localCx;
        const qx = Math.max(0, Math.abs(dx) - segHalf);
        const dist = Math.hypot(qx, dy) - capR;

        if (dist > riseHeight + 4 || dy > halfPillY + 5 || Math.abs(dx) > halfPillX + sideReach + 6) {
          data[off + 3] = 0;
          continue;
        }

        const taper = dy < 0 ? (1 - clamp(-dy / (riseHeight + 6), 0, 1) * 0.42) : 1;
        const nx = (dx / (6.8 * taper)) + Math.sin(t * 2.2 + py * 0.12) * 0.25;
        const ny = (py / 6.2) + t * speed;
        const n = flameNoise2D(nx + 40, ny + 40) * 0.65 + flameNoise2D(nx * 2.15 + 51.3, ny * 2.15 + 34.3) * 0.35;

        const radialMask = dy < 0
          ? (Math.max(0, Math.abs(dx) - (halfPillX - 1) * taper) / Math.max(1, sideReach))
          : (dist / Math.max(1, sideReach * 0.85));

        let heat;
        if (dist <= 0) {
          heat = 1.1;
        } else if (dy < 0) {
          heat = (1.0 - upFactor * 0.86) - radialMask * 0.58 + (n - 0.36) * 1.15;
        } else {
          heat = (1.0 - dist / (3.8 + power * 2.8)) + (n - 0.42) * 0.72;
        }

        if (heat > 0.74) {
          data[off] = cCore[0]; data[off + 1] = cCore[1]; data[off + 2] = cCore[2]; data[off + 3] = 255;
        } else if (heat > 0.48) {
          data[off] = cMid[0]; data[off + 1] = cMid[1]; data[off + 2] = cMid[2]; data[off + 3] = 248;
        } else if (heat > 0.26) {
          data[off] = cOut[0]; data[off + 1] = cOut[1]; data[off + 2] = cOut[2]; data[off + 3] = 232;
        } else {
          data[off + 3] = 0;
        }
      }
    }
    buf.ctx.putImageData(buf.img, 0, 0);
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf.canvas, -localCx * pixelScale, -localCy * pixelScale, boxW, boxH);

  // 零星像素小方块火星升腾
  const emberCount = 5 + tier.level * 3;
  for (let i = 0; i < emberCount; i++) {
    const p = ((t * (0.9 + (i % 4) * 0.22)) + i * 0.19) % 1;
    const ex = Math.sin(i * 2.3 + p * 5.2) * (pillW * 0.52);
    const ey = -pillH * 0.2 - p * (34 + tier.level * 11) * intensity;
    const sz = p < 0.7 ? 3 : 2;
    ctx.globalAlpha = (1 - p) * intensity;
    ctx.fillStyle = i % 2 === 0 ? tier.flameCoreHex : tier.flameMidHex;
    ctx.fillRect(Math.round(ex), Math.round(ey), sz, sz);
  }
  ctx.restore();
}

function drawFourPointStar(x, y, r, color, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  const inner = r * 0.34;
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const ang = (i * Math.PI) / 4;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function spawnComboBurst(cx, cy, tier, now, extraCount = 0) {
  const colors = tier ? tier.sparkColors : ['#ffe87d', '#ffffff'];
  const level = tier ? tier.level : 1;
  comboFx.rings.push({
    x: cx,
    y: cy,
    born: now,
    life: 360 + level * 40,
    startR: 16,
    maxR: 46 + level * 14,
    color: colors[0],
    lineWidth: 2.2 + level * 0.5
  });
  if (level >= 4) {
    comboFx.rings.push({
      x: cx,
      y: cy,
      born: now + 55,
      life: 440,
      startR: 12,
      maxR: 68 + level * 12,
      color: colors[1] || '#ffffff',
      lineWidth: 2
    });
  }
  const sparkCount = 6 + level * 2 + extraCount;
  for (let i = 0; i < sparkCount; i++) {
    const ang = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.35;
    const spd = 48 + Math.random() * (46 + level * 14);
    particles.push({
      x: cx + Math.cos(ang) * 14,
      y: cy + Math.sin(ang) * 8,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 24,
      size: 3.8 + Math.random() * (1.8 + level * 0.45),
      color: colors[i % colors.length],
      shape: i % 2 === 0 ? 'star' : 'dot',
      rot: Math.random() * Math.PI,
      born: now,
      life: 360 + Math.random() * 190
    });
  }
  if (particles.length > 95) particles.splice(0, particles.length - 95);
}

function drawBattleFeedback(now) {
  if (!run || run.won || run.lost || currentGuide(run)) return;

  // 1. 顶层冲击波环（升阶 / 整十连击 / 色系全清）
  if (comboFx.rings.length) {
    const aliveRings = [];
    ctx.save();
    for (let i = 0; i < comboFx.rings.length; i++) {
      const r = comboFx.rings[i];
      const elapsed = now - r.born;
      if (elapsed < 0) {
        aliveRings.push(r);
        continue;
      }
      const p = elapsed / r.life;
      if (p >= 1) continue;
      aliveRings.push(r);
      const ease = 1 - Math.pow(1 - p, 3);
      const radius = r.startR + (r.maxR - r.startR) * ease;
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.8, r.lineWidth * (1 - p * 0.65));
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    comboFx.rings = aliveRings;
  }

  // 2. 多阶弹性连击勋章（严格位于最上层 HUD：连射时居中放大，思考时上浮微缩不挡棋盘；静止慢降档、空操作直降档）
  const idleLimit = comboIdleStepMs || 4500;
  const hitElapsed = Math.max(0, now - (run.lastHitAt || 0));
  const tier = getComboTier(run.combo || 0);
  const comboVisible = Boolean(tier);
  const dropInfo = run.comboDrop;
  const dropElapsed = dropInfo ? Math.max(0, now - dropInfo.at) : 99999;

  if (comboVisible) {
    // 思考停顿 > 0.9s 后平滑收缩并上浮到棋盘顶沿，既留出完整看盘视野，又清晰保留当前档位与续航条
    const dockP = clamp((hitElapsed - 900) / 280, 0, 1);
    const dockEase = dockP * (2 - dockP);
    const baseScale = 1 - dockEase * 0.2;
    const alpha = 1 - dockEase * 0.12;

    // 每次命中触发递进弹性回弹（1~3 阶 1.14×~1.21×，4~5 阶强化爆发至 1.26×~1.31×，升阶叠加封顶 1.36×）
    const peakByTier = [1, 1.14, 1.17, 1.21, 1.26, 1.31];
    const peak = peakByTier[tier.level] || 1.14;
    let popScale = baseScale;
    if (hitElapsed < 40) {
      popScale = 1 + (peak - 1) * (hitElapsed / 40);
    } else if (hitElapsed < 170) {
      const k = (hitElapsed - 40) / 130;
      popScale = 1 + (peak - 1) * Math.pow(1 - k, 2.2) - Math.sin(k * Math.PI) * 0.03;
    } else if (tier.level >= 4 && dockP < 0.5) {
      popScale = baseScale + Math.sin(now / 95) * (tier.level >= 5 ? 0.036 : 0.028);
    }

    // 升阶瞬间额外爆发脉冲（4~5 阶上限放宽至 1.32× / 1.36×，兼顾张力与安全边界）
    const tierElapsed = now - (comboFx.tierUpAt || 0);
    if (tierElapsed >= 0 && tierElapsed < 250) {
      popScale += Math.sin((tierElapsed / 250) * Math.PI) * 0.09;
    }
    const maxCapByTier = [1.2, 1.24, 1.26, 1.28, 1.32, 1.36];
    popScale = Math.min(maxCapByTier[tier.level] || 1.28, popScale);
    let dropDy = 0;
    if (dropElapsed < 320) {
      const dp = dropElapsed / 320;
      dropDy = Math.sin(dp * Math.PI) * 4.5;
      popScale *= (1 - Math.sin(dp * Math.PI) * 0.06);
    }

    // 命中瞬间微倾回正，强化节奏打击感
    const tiltDir = (run.combo % 2 === 0 ? 1 : -1);
    const tiltDecay = hitElapsed < 170 ? Math.pow(1 - hitElapsed / 170, 2) : 0;
    const tilt = tiltDir * (0.02 + tier.level * 0.01) * tiltDecay;

    const cx = width / 2;
    const cy = 116 - dockEase * 10 + dropDy;
    const numStr = `${run.combo}`;
    const pillW = Math.min(206, 78 + numStr.length * 13 + tier.title.length * 9.2 + tier.level * 3.5);
    const pillH = 26 + tier.level * 2.2;
    const halfW = pillW / 2;
    const halfH = pillH / 2;
    const radius = halfH;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);

    // Tier 4 & 5: 背后旋转星辉射线光环
    if (tier.level >= 4) {
      const rayCount = tier.level >= 5 ? 12 : 8;
      const rayR = (halfW + 18 + (tier.level >= 5 ? 8 : 0)) * baseScale;
      ctx.save();
      ctx.rotate(now / (tier.level >= 5 ? 900 : 1400));
      for (let i = 0; i < rayCount; i++) {
        const a = (Math.PI * 2 * i) / rayCount;
        ctx.fillStyle = tier.level >= 5
          ? (i % 2 === 0 ? 'rgba(255, 232, 118, 0.28)' : 'rgba(255, 118, 178, 0.22)')
          : 'rgba(232, 170, 255, 0.22)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.11) * rayR, Math.sin(a - 0.11) * rayR * 0.52);
        ctx.lineTo(Math.cos(a + 0.11) * rayR, Math.sin(a + 0.11) * rayR * 0.52);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 柔光氛围光晕
    if (typeof ctx.createRadialGradient === 'function') {
      const auraR = (halfW + 14 + tier.level * 4) * baseScale;
      const ag = ctx.createRadialGradient(0, 0, 6, 0, 0, auraR);
      ag.addColorStop(0, tier.aura);
      ag.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.ellipse(0, 0, auraR, (halfH + 14 + tier.level * 2) * baseScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.rotate(tilt);
    ctx.scale(popScale, popScale);

    // 方案 1：小丑牌风格周身像素火焰（随思考续航自然压低，每次命中瞬间喷高）
    const flameRemain = clamp(1 - (run.comboIdleMs || 0) / idleLimit, 0, 1);
    const flameIntensity = 0.28 + 0.72 * flameRemain;
    const hitSurge = hitElapsed < 220 ? Math.pow(1 - hitElapsed / 220, 2) : 0;
    drawComboPixelFlame(pillW, pillH, tier, now, flameIntensity, hitSurge);

    // 徽章投影与渐变底板
    Theme.fillRound(ctx, -halfW, -halfH + 3.5, pillW, pillH, radius, 'rgba(34, 14, 10, 0.46)');
    let bgFill = tier.bgMid;
    if (typeof ctx.createLinearGradient === 'function') {
      const g = ctx.createLinearGradient(-halfW, -halfH, tier.level >= 5 ? halfW : -halfW, halfH);
      g.addColorStop(0, tier.bgTop);
      g.addColorStop(0.52, tier.bgMid);
      g.addColorStop(1, tier.bgBot);
      bgFill = g;
    }
    Theme.fillRound(ctx, -halfW, -halfH, pillW, pillH, radius, bgFill);
    // 顶部玻璃月牙高光
    Theme.fillRound(ctx, -halfW + 5, -halfH + 2.5, pillW - 10, pillH * 0.36, radius * 0.7, 'rgba(255, 255, 255, 0.32)');

    // Tier 3+: 动态流光扫过特效
    if (tier.level >= 3) {
      const sweepP = (now % 950) / 950;
      const sx = -halfW - 22 + sweepP * (pillW + 44);
      ctx.save();
      Theme.roundRectPath(ctx, -halfW, -halfH, pillW, pillH, radius);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.beginPath();
      ctx.moveTo(sx, -halfH);
      ctx.lineTo(sx + 16, -halfH);
      ctx.lineTo(sx + 4, halfH);
      ctx.lineTo(sx - 12, halfH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 命中瞬间白金高光闪动 / 降档瞬间冷色轻闪
    if (hitElapsed < 85) {
      Theme.fillRound(ctx, -halfW, -halfH, pillW, pillH, radius, `rgba(255, 255, 240, ${(1 - hitElapsed / 85) * 0.42})`);
    } else if (dropElapsed < 220) {
      Theme.fillRound(ctx, -halfW, -halfH, pillW, pillH, radius, `rgba(170, 214, 255, ${(1 - dropElapsed / 220) * 0.35})`);
    }

    // 外描边（高阶双框提亮）
    Theme.strokeRound(ctx, -halfW, -halfH, pillW, pillH, radius, tier.stroke, 3.2);
    Theme.strokeRound(ctx, -halfW + 1, -halfH + 1, pillW - 2, pillH - 2, radius - 1, tier.border, tier.level >= 3 ? 2 : 1.5);

    // 底部连击续航条（动画/长按期间冻结满格，纯思考时 4.5s 缓慢耗尽并平滑降 1 档）
    const remainRatio = clamp(1 - (run.comboIdleMs || 0) / idleLimit, 0, 1);
    const barW = pillW - 24;
    const barY = halfH - 5.2;
    Theme.fillRound(ctx, -barW / 2, barY, barW, 2.8, 1.4, 'rgba(28, 10, 8, 0.45)');
    if (remainRatio > 0.02) {
      const lowWarn = remainRatio < 0.25 && Math.sin(now / 85) > 0;
      Theme.fillRound(ctx, -barW / 2, barY, barW * remainRatio, 2.8, 1.4, lowWarn ? '#ff7d7d' : tier.barCol);
    }

    // Tier 5: 顶部迷你王冠徽饰
    if (tier.level >= 5 && typeof Theme.drawStorybookCrown === 'function') {
      Theme.drawStorybookCrown(ctx, 0, -halfH - 5, 0.72);
    }

    // 连击大数字 + 称号（左右排布，数字更醒目）
    const numBlockW = numStr.length * (tier.numSize * 0.62) + 12;
    const labelBlockW = tier.title.length * (tier.labelSize * 0.96);
    const totalTextW = numBlockW + labelBlockW;
    const numX = -totalTextW / 2 + numBlockW / 2;
    const labelX = -totalTextW / 2 + numBlockW + labelBlockW / 2 + 2;

    Theme.drawStyledText(ctx, `${numStr}×`, numX, -1, tier.numSize, tier.numCol, {
      stroke: tier.stroke,
      strokeWidth: 4.4,
      shadowColor: 'rgba(32, 10, 4, 0.5)',
      shadowDy: 2
    });
    Theme.drawStyledText(ctx, tier.title, labelX, -0.5, tier.labelSize, tier.labelCol, {
      stroke: tier.stroke,
      strokeWidth: 3.2
    });

    // Tier 3+: 环绕星火 / 上升余烬粒子
    if (tier.level >= 3) {
      const sparkTotal = tier.level >= 5 ? 6 : (tier.level >= 4 ? 4 : 3);
      for (let i = 0; i < sparkTotal; i++) {
        const phase = ((now * 0.0022) + i / sparkTotal) % 1;
        const side = i % 2 === 0 ? -1 : 1;
        const sx = side * (halfW - 6 + Math.sin(phase * Math.PI * 2 + i) * 14);
        const sy = halfH - 4 - phase * (pillH + 18);
        const sr = (2.6 + tier.level * 0.55) * Math.sin(phase * Math.PI);
        if (sr > 0.6) {
          drawFourPointStar(sx, sy, sr, tier.sparkColors[i % tier.sparkColors.length], phase * Math.PI);
        }
      }
    }

    ctx.restore();
  }

  // 2.5 降档轻量浮字提示（让玩家清晰感知“空派/空转/撤退/超时降档”）
  if (dropInfo && dropElapsed < 900) {
    const dp = dropElapsed / 900;
    const labelMap = {
      'miss-deploy': '未命中 · 降档',
      'miss-rotate': '空转 · 降档',
      recall: '撤退 · 降档',
      idle: dropInfo.toTier > 0 ? '降温 · 降档' : '连击中断'
    };
    const dropLabel = labelMap[dropInfo.reason] || '降档';
    const dy = (comboVisible ? 136 : 114) + dp * 10;
    ctx.save();
    ctx.globalAlpha = dp < 0.65 ? 0.95 : Math.max(0, (1 - dp) / 0.35);
    Theme.drawStyledText(ctx, dropLabel, width / 2, dy, 10.5, '#d6ecff', {
      stroke: '#24304a',
      strokeWidth: 2.6
    });
    ctx.restore();
  }

  // 3. 色系全清高光横幅（自动避开连击勋章，永不重叠）
  if (run.lastColorClear && now - run.lastColorClear.at <= 1450) {
    const p = (now - run.lastColorClear.at) / 1450;
    const cTone = getTone(run, run.lastColorClear.color);
    const bannerAlpha = p < 0.72 ? 1 : Math.max(0, (1 - p) / 0.28);
    const pop = p < 0.12 ? (0.7 + 0.42 * (p / 0.12)) : (p < 0.24 ? (1.12 - 0.12 * ((p - 0.12) / 0.12)) : 1);
    const baseY = comboVisible ? 156 : 118;
    const py = baseY - p * 12;
    const bw = 132;
    const bh = 24;

    ctx.save();
    ctx.globalAlpha = bannerAlpha;
    ctx.translate(width / 2, py);
    ctx.scale(pop, pop);
    Theme.fillRound(ctx, -bw / 2, -bh / 2 + 2, bw, bh, 12, 'rgba(20, 10, 8, 0.42)');
    Theme.fillRound(ctx, -bw / 2, -bh / 2, bw, bh, 12, 'rgba(42, 22, 16, 0.92)');
    Theme.strokeRound(ctx, -bw / 2, -bh / 2, bw, bh, 12, cTone.light || '#ffe07d', 1.8);
    // 左侧色系宝石徽章
    ctx.fillStyle = cTone.main || '#ffd24c';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-bw / 2 + 15, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    Theme.drawStyledText(ctx, '★ 色系全清！', 7, 0.5, 12, '#fff0a8', {
      stroke: '#2d1408',
      strokeWidth: 2.6
    });
    ctx.restore();
  }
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
    if (p.shape === 'star') {
      drawFourPointStar(px, py, Math.max(1.5, p.size * (1 - age * 0.4)), p.color, (p.rot || 0) + age * 2.2);
    } else if (typeof ctx.arc === 'function') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, p.size * 0.58 * (1 - age * 0.35)), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(px - p.size / 2, py - p.size / 2, p.size, p.size);
    }
  }
  ctx.restore();
  particles = alive;
}

function spawnImpactParticles(impacts, now) {
  const combo = run ? (run.combo || 0) : 0;
  const highCombo = combo >= 8;
  const feverCombo = combo >= 25;
  for (const imp of impacts) {
    if (imp._sparked) continue;
    imp._sparked = true;
    const pos = boardTarget(imp);
    const tone = getTone(run, imp.color);
    const count = (imp.splash ? 4 : 3) + (feverCombo ? 2 : (highCombo ? 1 : 0));
    for (let k = 0; k < count; k++) {
      const ang = (Math.PI * 2 * k) / count + Math.random() * 0.8;
      const spd = (highCombo ? 38 : 28) + Math.random() * (feverCombo ? 62 : 44);
      const isStar = (highCombo && k === 0) || (feverCombo && k === 1);
      particles.push({
        x: pos.x, y: pos.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (highCombo ? 34 : 26),
        size: isStar ? (feverCombo ? 5.2 : 4.2) : (imp.splash ? 4.5 : 3.2),
        color: isStar ? (feverCombo && k === 1 ? '#ff78b4' : '#ffe875') : (k % 2 === 0 ? tone.main : tone.light),
        shape: isStar ? 'star' : 'dot',
        rot: Math.random() * Math.PI,
        born: now,
        life: 320 + Math.random() * 150
      });
    }
  }
  if (particles.length > 95) particles.splice(0, particles.length - 95);
}

function draw(now = Date.now()) {
  const renderNow = (screen === 'play' && uiState.pauseOpen && uiState.pausedAt) ? uiState.pausedAt : now;
  syncGameClubButton(renderNow);
  const { ratio, scale, x, y, w, h } = viewport;
  hitAreas.length = 0;
  Object.keys(focusRects).forEach((k) => delete focusRects[k]);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const activeHomeChapter = BookUI.getActiveHomeChapter(levels, completed);
  const bgChapter = screen === 'play'
    ? (run.level.chapter || 1)
    : (screen === 'book' ? uiState.bookChapterId : (screen === 'finale' ? 5 : activeHomeChapter));
  const outerBgMap = { 1: '#56b5f5', 2: '#3aa8ef', 3: '#e89062', 4: '#2d7ce0', 5: '#1e2c82' };
  const bgImg = UIAssets.getBg(bgChapter);

  if (bgImg) {
    if (screen === 'play') {
      // Seamless scenic cover for top battlefield + warm parchment deck extending to physical bottom
      const deckSplitY = Math.round(y + 506 * scale);
      UIAssets.drawCover(ctx, bgImg, 0, 0, w, Math.max(1, deckSplitY + 8), 0.35);
      ctx.fillStyle = '#eddaba';
      ctx.fillRect(0, deckSplitY, w, Math.max(0, h - deckSplitY));
    } else {
      // Full-bleed edge-to-edge 9:16 fairytale illustration across entire phone screen (zero blue sidebars!)
      UIAssets.drawCover(ctx, bgImg, 0, 0, w, h, 0.45);
    }
  } else {
    panel(0, 0, w, h, outerBgMap[bgChapter] || '#56b5f5');
  }

  const shakeAmt = screen === 'play' && renderNow < screenShakeUntil
    ? ((screenShakeUntil - renderNow) / Math.max(1, screenShakePeak)) * screenShakePower
    : 0;
  if (renderNow >= screenShakeUntil) screenShakePower = 0;
  const shakeX = shakeAmt ? Math.sin(renderNow * 0.08) * shakeAmt : 0;
  const shakeY = shakeAmt ? Math.cos(renderNow * 0.11) * shakeAmt * 0.6 : 0;
  ctx.translate(x + shakeX * scale, y + shakeY * scale);
  ctx.scale(scale, scale);

  if (!bgImg) {
    Theme.drawChapterBackdrop(ctx, bgChapter, () => drawLandscapeFast(ctx, bgChapter));
  }
  if (screen === 'play' || screen === 'home' || screen === 'finale') {
    Theme.drawAmbientMotes(ctx, bgChapter, renderNow);
  }
  // Warm carved wood-trimmed parchment deck ONLY on battle screen (never slices Home/Book/Intro!)
  if (screen === 'play') {
    if (typeof ctx.createLinearGradient === 'function') {
      const dg = ctx.createLinearGradient(0, 506, 0, height);
      dg.addColorStop(0, '#fcf4e3');
      dg.addColorStop(1, '#eddaba');
      ctx.fillStyle = dg;
      ctx.fillRect(0, 506, width, height - 506);
    } else {
      panel(0, 506, width, height - 506, '#f7efd9');
    }
    panel(0, 505, width, 5, '#b88244');
    panel(0, 510, width, 2, '#ffeac2');
  }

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
  drawBattleFeedback(renderNow);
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

  // Trigger monster skill / hit animations + escalating combo audio/haptics/bursts
  const curCombo = run.combo || 0;
  const curTierObj = getComboTier(curCombo);
  const curTierLevel = curTierObj ? curTierObj.level : 0;

  // 监听降档事件（静止超时慢降档 / 无命中操作直降档），同步阶数并播放轻柔降温音
  if (run.comboDrop && run.comboDrop.at > comboFx.lastDropAt) {
    comboFx.lastDropAt = run.comboDrop.at;
    comboFx.lastCombo = curCombo;
    comboFx.lastTier = curTierLevel;
    Audio.playSfx('comboDrop', settings);
  }

  if (curCombo <= 0) {
    comboFx.lastCombo = 0;
    comboFx.lastTier = 0;
  } else if (curCombo > comboFx.lastCombo) {
    const crossedTier = curTierLevel > comboFx.lastTier;
    const hitTenMilestone = curCombo >= 10 && curCombo % 10 === 0;
    comboFx.lastCombo = curCombo;
    if (crossedTier || hitTenMilestone) {
      comboFx.lastTier = Math.max(comboFx.lastTier, curTierLevel);
      comboFx.tierUpAt = now;
      if (curTierObj) {
        spawnComboBurst(width / 2, 114, curTierObj, now, hitTenMilestone ? 4 : 0);
        if (curTierLevel >= 2) {
          Audio.playSfx(curTierLevel >= 4 ? 'comboFever' : 'comboUp', settings);
          Audio.vibrate(curTierLevel >= 3 ? 'medium' : 'light', settings);
          triggerScreenShake(now, 100 + curTierLevel * 18, 1.4 + curTierLevel * 0.45);
        }
      }
    } else if (curTierLevel >= 3 && curCombo % 5 === 0) {
      triggerScreenShake(now, 80, 1.2 + curTierLevel * 0.25);
    }
  }

  if (run.lastColorClear && run.lastColorClear.at > comboFx.lastColorClearAt) {
    comboFx.lastColorClearAt = run.lastColorClear.at;
    const cTone = getTone(run, run.lastColorClear.color);
    spawnComboBurst(width / 2, 148, {
      level: 3,
      sparkColors: [cTone.light || '#ffe875', cTone.main || '#ffd24c', '#ffffff']
    }, now, 2);
    Audio.playSfx('comboFever', settings);
    Audio.vibrate('light', settings);
  }

  const deltaRemoved = run.removed - monsterActor.lastRemoved;
  if (run.triggeredCounters.length > monsterActor.lastCounterCount) {
    monsterActor.lastCounterCount = run.triggeredCounters.length;
    triggerMonsterAction('skill', now, 680);
    triggerScreenShake(now, 220, 3.8);
    Audio.vibrate('medium', settings);
  } else if (deltaRemoved > 0) {
    monsterActor.lastRemoved = run.removed;
    if (deltaRemoved >= 4) {
      Audio.playSfx('armorBreak', settings);
      Audio.vibrate('medium', settings);
      triggerScreenShake(now, 180, 3.5);
    } else if (typeof Audio.playComboHit === 'function') {
      Audio.playComboHit(curCombo, settings);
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
  const prevArmorBreak = run.lastArmorBreakAt || 0;
  advanceBattle(run, now, { interacting: Boolean(drag || animation || uiState.pauseOpen) });
  if (run.lastArmorBreakAt && run.lastArmorBreakAt > prevArmorBreak) {
    triggerScreenShake(now, 180, 3.5);
    Audio.vibrate('medium', settings);
  }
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
  // 倒序匹配热区：后绘制的顶层按钮/弹窗优先响应，彻底避免底层元素截胡
  let hit = null;
  for (let i = hitAreas.length - 1; i >= 0; i--) {
    if (inside(pt, hitAreas[i])) {
      hit = hitAreas[i];
      break;
    }
  }
  if (hit) {
    if (guide && guide.action === 'ack' && !hit.bypassGuide) return;
    uiState.pressedRect = { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
    uiState.pressedUntil = Date.now() + 110;
    if (pressedTimer) clearTimeout(pressedTimer);
    hit.action();
    pressedTimer = setTimeout(() => {
      pressedTimer = null;
      if (viewport && Date.now() >= uiState.pressedUntil) {
        uiState.pressedRect = null;
        draw();
      }
    }, 120);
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
gameClubController = WxPlatform.createGameClubController({
  icon: 'green',
  onTap: () => {
    Audio.playSfx('deploy', settings);
    Audio.vibrate('light', settings);
  }
});
WxPlatform.initShareMenu(getShareState);
WxPlatform.initRuntimeGuards({
  onLowMemory: () => {
    clearRenderCaches();
    Theme.clearThemeCaches();
    comboFlameBuf = null;
    UIAssets.clearNonEssential(BookUI.getActiveHomeChapter(levels, completed));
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
  appHidden = true;
  clearDrag();
  uiState.bookDrag = null;
  if (screen === 'play' && !run.won && !run.lost && !uiState.pauseOpen && run.deployments > 0) {
    openPauseModal(false);
  }
  gameClubController?.hide();
  uiState.gameClubSlot = null;
  uiState.gameClubNativeActive = false;
  Audio.pauseBgm();
});
wx.onShow?.(() => {
  appHidden = false;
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
UIAssets.setOnLoad(() => {
  if (viewport) draw();
});
UIAssets.preloadCore(BookUI.getActiveHomeChapter(levels, completed));
resize();
setTimeout(() => {
  UIAssets.preloadSecondary();
  preloadCampSprites(() => {
    if (viewport && screen === 'play') draw();
  });
  preloadLevelAssets(nextPlayableLevel());
}, 60);
