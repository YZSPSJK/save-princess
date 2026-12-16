(function () {
  'use strict';

  const PATHS = {
    logo: 'assets/ui/home_logo.png',
    ageBadge8: 'assets/ui/cadpa_age_8.png',
    introArt: 'assets/ui/story_intro_art.jpg',
    chest: 'assets/ui/prop_magic_chest.png',
    cage: 'assets/ui/prop_princess_cage.png',
    iconSettings: 'assets/ui/icon_settings.png',
    iconStory: 'assets/ui/icon_story.png',
    iconBookshelf: 'assets/ui/icon_bookshelf.png',
    iconCodex: 'assets/ui/icon_codex.png',
    bg1: 'assets/ui/home_bg_ch01.jpg',
    bg2: 'assets/ui/home_bg_ch02.jpg',
    bg3: 'assets/ui/home_bg_ch03.jpg',
    bg4: 'assets/ui/home_bg_ch04.jpg',
    bg5: 'assets/ui/home_bg_ch05.jpg',
    princess1: 'assets/ui/princess_ch01.png',
    princess2: 'assets/ui/princess_ch02.png',
    princess3: 'assets/ui/princess_ch03.png',
    princess4: 'assets/ui/princess_ch04.png',
    princess5: 'assets/ui/princess_ch05.png',
    archerHero: 'assets/ui/archer_hero.png',
    archerRainbow: 'assets/ui/archer_rainbow.png',
    fxIce: 'assets/ui/fx_ice_block.png',
    fxVine: 'assets/ui/fx_vine_wrap.png',
    fxShield: 'assets/ui/fx_shield_u.png',
    fxLock: 'assets/ui/fx_lock_padlock.png',
    fxTimerOrb: 'assets/ui/fx_timer_orb.png',
    fxTowerSeal: 'assets/ui/fx_tower_seal.png',
    fxQueueFog: 'assets/ui/fx_queue_fog.png'
  };

  const cache = {};
  let readyCallback = null;

  function setOnLoad(fn) {
    readyCallback = typeof fn === 'function' ? fn : null;
  }

  function createPlatformImage() {
    if (typeof wx !== 'undefined' && typeof wx.createImage === 'function') {
      return wx.createImage();
    }
    if (typeof Image === 'function') {
      return new Image();
    }
    return null;
  }

  function get(key) {
    const src = PATHS[key];
    if (!src) return null;
    if (!cache[key]) {
      const img = createPlatformImage();
      if (!img) return null;
      img._ready = false;
      img.onload = () => {
        img._ready = true;
        if (readyCallback) readyCallback(key, img);
      };
      img.onerror = () => {
        img._ready = false;
      };
      img.src = src;
      cache[key] = img;
    }
    const entry = cache[key];
    return entry && entry._ready && entry.width > 0 && entry.height > 0 ? entry : null;
  }

  function clampChapter(ch) {
    const n = Number(ch) || 1;
    return Math.max(1, Math.min(5, n));
  }

  function getBg(chapter) {
    return get(`bg${clampChapter(chapter)}`);
  }

  function getPrincess(chapter) {
    return get(`princess${clampChapter(chapter)}`);
  }

  // Preload core Home assets first, then secondary chapter/story assets
  function preloadCore(activeChapter = 1) {
    const ch = clampChapter(activeChapter);
    [
      'logo', 'ageBadge8', `bg${ch}`, `princess${ch}`, 'archerHero', 'chest', 'iconSettings', 'iconStory', 'iconBookshelf', 'iconCodex',
      'archerRainbow', 'fxIce', 'fxVine', 'fxShield', 'fxLock', 'fxTimerOrb', 'fxTowerSeal', 'fxQueueFog'
    ].forEach(get);
  }

  function preloadSecondary() {
    ['introArt', 'cage', 'princess1', 'princess2', 'princess3', 'princess4', 'princess5'].forEach(get);
  }

  function clearNonEssential(activeChapter = 1) {
    const ch = clampChapter(activeChapter);
    const keep = new Set([
      'logo', 'ageBadge8', `bg${ch}`, `princess${ch}`, 'archerHero', 'chest', 'cage',
      'iconSettings', 'iconStory', 'iconBookshelf', 'iconCodex',
      'archerRainbow', 'fxIce', 'fxVine', 'fxShield', 'fxLock', 'fxTimerOrb', 'fxTowerSeal', 'fxQueueFog'
    ]);
    Object.keys(cache).forEach((k) => {
      if (!keep.has(k)) delete cache[k];
    });
  }

  // Draw opaque image covering (x, y, w, h) without distortion
  function drawCover(ctx, img, x, y, w, h, alignY = 0.5) {
    if (!img || !img.width || !img.height || w <= 0 || h <= 0) return false;
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let drawW = w;
    let drawH = h;
    let dx = x;
    let dy = y;
    if (boxRatio > imgRatio) {
      drawW = w;
      drawH = w / imgRatio;
      dy = y + (h - drawH) * alignY;
    } else {
      drawH = h;
      drawW = h * imgRatio;
      dx = x + (w - drawW) * 0.5;
    }
    ctx.save();
    if (typeof ctx.beginPath === 'function' && typeof ctx.clip === 'function') {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    }
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.imageSmoothingEnabled = prev;
    ctx.restore();
    return true;
  }

  // Draw cutout sprite preserving aspect ratio, anchored at center or bottom-center
  function drawContain(ctx, img, cx, anchorY, maxW, maxH, opts = {}) {
    if (!img || !img.width || !img.height) return false;
    const { flipX = false, anchorBottom = false, alpha = 1 } = opts;
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dy = anchorBottom ? -dh : -dh / 2;

    ctx.save();
    if (alpha < 1) ctx.globalAlpha *= alpha;
    ctx.translate(cx, anchorY);
    if (flipX) ctx.scale(-1, 1);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, -dw / 2, dy, dw, dh);
    ctx.imageSmoothingEnabled = prev;
    ctx.restore();
    return true;
  }

  const api = {
    PATHS,
    setOnLoad,
    get,
    getBg,
    getPrincess,
    preloadCore,
    preloadSecondary,
    clearNonEssential,
    drawCover,
    drawContain
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (typeof window !== 'undefined') window.UIAssets = api;
}());
