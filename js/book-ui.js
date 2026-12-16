(function () {
  'use strict';

  const isModule = typeof module === 'object' && module.exports;
  const Theme = isModule ? require('./storybook-theme.js') : (typeof window !== 'undefined' ? window.StorybookTheme : null);
  const UIAssets = isModule ? require('./ui-assets.js') : (typeof window !== 'undefined' ? window.UIAssets : null);
  const SETTINGS_KEY = 'save_princess_settings_v1';

  // 微信小游戏合规与备案信息配置：取得备案号/软著号后填入下方字段即可自动在首页底栏与关于弹窗展示
  const COMPLIANCE_INFO = {
    version: '1.0.0',
    ageRating: '8+',
    copyrightHolder: '', // 示例：'著作权人：XXX'
    softCopyrightNo: '', // 示例：'软著登字第XXXXXXXX号'
    icpFilingNo: ''      // 示例：'粤ICP备XXXXXXXX号-XX'
  };

  const HEALTH_NOTICE_LINES = [
    '抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。',
    '适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。'
  ];

  const CHAPTERS = [
    {
      id: 1,
      title: '晨露林地',
      subtitle: '森林藤蔓 · 20 关',
      princess: '晨露公主 · 艾琳',
      cover: '#3b8c54',
      spine: '#235c35',
      accent: '#f5cb62',
      light: '#b9f0bd',
      emblem: 'leaf',
      unlocked: true,
      comingSoon: false
    },
    {
      id: 2,
      title: '雾海群岛',
      subtitle: '迷雾列阵 · 20 关',
      princess: '潮汐公主 · 赛琳',
      cover: '#2f6d91',
      spine: '#1c4661',
      accent: '#9ee4ff',
      light: '#bfeaff',
      emblem: 'wave',
      unlocked: false,
      comingSoon: false,
      unlockHint: '通关第 1 章《晨露林地》解锁'
    },
    {
      id: 3,
      title: '琥珀沙海',
      subtitle: '沙盾锁盘 · 20 关',
      princess: '日曜公主 · 莎拉',
      cover: '#c7812c',
      spine: '#875114',
      accent: '#ffe38a',
      light: '#ffebb0',
      emblem: 'sun',
      unlocked: false,
      comingSoon: false,
      unlockHint: '通关第 2 章《雾海群岛》解锁'
    },
    {
      id: 4,
      title: '霜火雪峰',
      subtitle: '冰封定时 · 20 关',
      princess: '霜雪公主 · 芙蕾',
      cover: '#548ab8',
      spine: '#31597d',
      accent: '#e0f5ff',
      light: '#ffffff',
      emblem: 'snow',
      unlocked: false,
      comingSoon: false,
      unlockHint: '通关第 3 章《琥珀沙海》解锁'
    },
    {
      id: 5,
      title: '暗夜王城',
      subtitle: '魔王决战 · 20 关',
      princess: '星辉公主 · 维多利亚',
      cover: '#5e3c82',
      spine: '#382052',
      accent: '#ffd875',
      light: '#e2c4ff',
      emblem: 'crown',
      unlocked: false,
      comingSoon: false,
      unlockHint: '通关第 4 章《霜火雪峰》解锁'
    },
    {
      id: 6,
      title: '冒险图鉴',
      subtitle: '全旅途像素收藏',
      princess: '童话典藏',
      cover: '#9b6b3e',
      spine: '#6b4522',
      accent: '#ffe399',
      light: '#fff4dc',
      emblem: 'codex',
      unlocked: true,
      comingSoon: false,
      isCodexBook: true
    }
  ];

  function loadSettings() {
    const defaults = { bgm: true, sfx: true, vibrate: true };
    try {
      let raw = null;
      if (typeof wx !== 'undefined' && wx.getStorageSync) {
        raw = wx.getStorageSync(SETTINGS_KEY);
      } else if (typeof localStorage !== 'undefined') {
        raw = localStorage.getItem(SETTINGS_KEY);
      }
      if (raw) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return { ...defaults, ...parsed };
      }
    } catch (_) {}
    return defaults;
  }

  function saveSettings(settings) {
    try {
      const data = JSON.stringify(settings);
      if (typeof wx !== 'undefined' && wx.setStorageSync) {
        wx.setStorageSync(SETTINGS_KEY, data);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_KEY, data);
      }
    } catch (_) {}
  }

  function getChapterLevels(levels, chapterId) {
    return levels
      .map((lvl, index) => ({ lvl, index }))
      .filter(({ lvl }) => !lvl.isPrologue && (lvl.chapter || 1) === chapterId);
  }

  function isChapterUnlocked(ch, levels, completed) {
    if (!ch || ch.comingSoon) return false;
    if (ch.isCodexBook) return true;
    if (ch.id === 1) return true;
    const prevLevels = getChapterLevels(levels, ch.id - 1);
    if (!prevLevels.length) return false;
    return prevLevels.every(({ index }) => completed.has(index));
  }

  function getChapterFrontier(chapterLevels, completed) {
    for (let i = 0; i < chapterLevels.length; i++) {
      if (!completed.has(chapterLevels[i].index)) return i;
    }
    return chapterLevels.length;
  }

  function pageVisibility(pageIdx, frontier) {
    if (pageIdx < frontier) return 'cleared';
    if (pageIdx === frontier) return 'current';
    if (pageIdx <= frontier + 2) return 'locked_preview';
    return 'fog';
  }

  function drawEmblem(ctx, emblem, cx, cy, accent, light) {
    ctx.save();
    ctx.translate(cx, cy);
    if (emblem === 'leaf') {
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(18, -6, 0, 18);
      ctx.quadraticCurveTo(-18, -6, 0, -18);
      ctx.fill();
      ctx.strokeStyle = '#235c35';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(0, 15);
      ctx.moveTo(0, -2);
      ctx.lineTo(7, -8);
      ctx.moveTo(0, 4);
      ctx.lineTo(-7, -2);
      ctx.stroke();
      ctx.fillStyle = '#fff5b8';
      ctx.beginPath();
      ctx.arc(-8, -10, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (emblem === 'wave') {
      ctx.fillStyle = light;
      ctx.fillRect(-5, -16, 10, 22);
      ctx.fillStyle = accent;
      ctx.fillRect(-7, -18, 14, 5);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(-3, -13, 6, 5);
      ctx.strokeStyle = light;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-16, 10);
      ctx.quadraticCurveTo(-8, 4, 0, 10);
      ctx.quadraticCurveTo(8, 16, 16, 10);
      ctx.stroke();
    } else if (emblem === 'sun') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, -6, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(-17, 15);
      ctx.lineTo(0, -2);
      ctx.lineTo(17, 15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(135, 81, 20, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.lineTo(17, 15);
      ctx.lineTo(4, 15);
      ctx.closePath();
      ctx.fill();
    } else if (emblem === 'snow') {
      ctx.strokeStyle = light;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
        ctx.stroke();
      }
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (emblem === 'crown') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-16, 10);
      ctx.lineTo(-14, -8);
      ctx.lineTo(-6, 1);
      ctx.lineTo(0, -14);
      ctx.lineTo(6, 1);
      ctx.lineTo(14, -8);
      ctx.lineTo(16, 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e05875';
      ctx.fillRect(-3, 2, 6, 5);
    } else if (emblem === 'codex') {
      // Open storybook + star emblem for Codex Collection
      ctx.fillStyle = light;
      ctx.fillRect(-14, -10, 13, 20);
      ctx.fillRect(1, -10, 13, 20);
      ctx.strokeStyle = '#6b4522';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-14, -10, 13, 20);
      ctx.strokeRect(1, -10, 13, 20);
      ctx.fillStyle = accent;
      ctx.fillRect(-10, -5, 6, 3);
      ctx.fillRect(-10, 1, 6, 3);
      ctx.fillRect(4, -5, 6, 3);
      ctx.fillRect(4, 1, 6, 3);
      ctx.fillStyle = '#e59a24';
      ctx.beginPath();
      ctx.arc(0, -14, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = light;
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
    }
    ctx.restore();
  }

  function drawChainLine(ctx, x1, y1, x2, y2) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const links = Math.max(4, Math.floor(dist / 13));
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    for (let i = 0; i <= links; i++) {
      const t = i / links;
      const lx = x1 + (x2 - x1) * t;
      const ly = y1 + (y2 - y1) * t;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(20, 14, 28, 0.45)';
      ctx.fillRect(-6, -3, 12, 8);
      ctx.strokeStyle = i % 2 === 0 ? '#8c95a6' : '#596173';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(-5.5, -3.5, 11, 7);
      ctx.strokeStyle = '#d4dce8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-4, -2.5);
      ctx.lineTo(4, -2.5);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPadlock(ctx, cx, cy, scale = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    // Shackle
    ctx.strokeStyle = '#d8b468';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, -9, 7, Math.PI, 0);
    ctx.stroke();
    // Body shadow
    ctx.fillStyle = 'rgba(24, 14, 18, 0.45)';
    ctx.fillRect(-12, -5, 26, 22);
    // Body
    ctx.fillStyle = '#c99034';
    ctx.strokeStyle = '#4f2f0b';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-13, -7, 26, 21);
    ctx.strokeRect(-13, -7, 26, 21);
    // Highlight bar
    ctx.fillStyle = '#ffe29c';
    ctx.fillRect(-11, -5, 22, 3);
    // Keyhole
    ctx.fillStyle = '#3b2109';
    ctx.beginPath();
    ctx.arc(0, 1, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-1.5, 2, 3, 6);
    ctx.restore();
  }

  function fillRoundRect(ctx, x, y, w, h, r) {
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

  // 按原比例显示标准 CADPA 8+ 适龄提示标识（图片未就绪时自动降级为清晰矢量徽章，确保始终可点击）
  function drawCadpaAgeBadge(ctx, x, y, w, h) {
    if (UIAssets && UIAssets.drawContain(ctx, UIAssets.get('ageBadge8'), x + w / 2, y + h / 2, w, h)) {
      return true;
    }
    ctx.save();
    if (Theme) {
      Theme.fillRound(ctx, x, y, w, h, 8, '#ffffff');
      Theme.strokeRound(ctx, x, y, w, h, 8, '#38a846', 2);
      Theme.fillRound(ctx, x + 3, y + 3, w - 6, h - 18, 5, '#42b850');
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#38a846';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#42b850';
      ctx.fillRect(x + 3, y + 3, w - 6, h - 18);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('8+', x + w / 2, y + (h - 15) / 2 + 2);
    ctx.fillStyle = '#2d7a38';
    ctx.font = 'bold 8.5px sans-serif';
    ctx.fillText('适龄提示', x + w / 2, y + h - 8);
    ctx.restore();
    return true;
  }

  function wrapLinesLocal(str, maxChars) {
    if (!str) return [];
    const out = [];
    let cur = '';
    for (const ch of str) {
      cur += ch;
      if (cur.length >= maxChars) {
        out.push(cur);
        cur = '';
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  function buildFilingFooterLine() {
    const parts = [
      COMPLIANCE_INFO.copyrightHolder,
      COMPLIANCE_INFO.softCopyrightNo,
      COMPLIANCE_INFO.icpFilingNo
    ].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    return `版本 ${COMPLIANCE_INFO.version} · 纯单机益智 · 不含充值付费与陌生人社交`;
  }

  function findFrontierLevelIndex(levels, completed) {
    for (let i = 0; i < levels.length; i++) {
      if (!completed.has(i)) return i;
    }
    return -1;
  }

  function getActiveHomeChapter(levels, completed) {
    const frontierIdx = findFrontierLevelIndex(levels, completed);
    if (frontierIdx === -1) return 5;
    const lvl = levels[frontierIdx];
    if (!lvl || lvl.isPrologue) return 1;
    return Math.max(1, Math.min(5, Number(lvl.chapter) || 1));
  }

  function isAreaPressed(uiState, x, y, w, h, now) {
    const pr = uiState && uiState.pressedRect;
    if (!pr || now >= (uiState.pressedUntil || 0)) return false;
    return Math.abs(pr.x - x) < 1 && Math.abs(pr.y - y) < 1 && Math.abs(pr.w - w) < 1;
  }

  function drawGroundShadow(ctx, cx, cy, rx, ry, alpha = 0.28) {
    ctx.save();
    ctx.fillStyle = `rgba(22, 26, 18, ${alpha})`;
    if (typeof ctx.ellipse === 'function') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    }
    ctx.restore();
  }

  // 游戏内全场景游戏圈布局常量（Canvas 绘制统一绘本风格按钮，微信原生 GameClubButton 以透明贴图完整覆盖热区）
  const HOME_GAME_CLUB_LAYOUT = {
    x: 64,
    y: 10,
    size: 40,
    iconBox: {
      x: 64,
      y: 10,
      w: 40,
      h: 40
    }
  };

  const GAME_CLUB_LAYOUTS = {
    home: HOME_GAME_CLUB_LAYOUT,
    playHeader: {
      x: 190,
      y: 7.5,
      w: 42,
      h: 29,
      text: '圈子',
      iconBox: {
        x: 190,
        y: 7.5,
        w: 42,
        h: 29
      }
    },
    pause: {
      x: 185,
      y: 470,
      w: 125,
      h: 34,
      text: '游戏圈攻略'
    },
    defeat: {
      x: 60,
      y: 424,
      w: 240,
      h: 34,
      text: '去游戏圈看攻略'
    },
    victory: {
      x: 38,
      y: 574,
      w: 284,
      h: 34,
      text: '去游戏圈晒战绩'
    }
  };

  function drawGameClubFallbackIcon(ctx, cx, cy, scale = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    if (scale !== 1) ctx.scale(scale, scale);
    // 微信游戏圈风格绿色气泡 + 手柄轮廓（仅在非原生降级模式绘制）
    ctx.fillStyle = '#07c160';
    ctx.beginPath();
    ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-5.5, -2, 11, 4);
    ctx.fillRect(-3.8, -3.8, 2.2, 7.6);
    ctx.beginPath();
    ctx.arc(3.5, -1.6, 1.3, 0, Math.PI * 2);
    ctx.arc(3.5, 1.6, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawGameClubActionButton(ctx, x, y, w, h, label, action, hitAreas, nativeActive) {
    const r = Math.min(10, Math.round(h * 0.28));
    ctx.save();
    if (Theme) {
      Theme.fillRound(ctx, x + 0.5, y + 2.5, w, h, r, 'rgba(20, 64, 34, 0.26)');
      Theme.fillRound(ctx, x, y, w, h, r, '#2ea053');
      Theme.strokeRound(ctx, x, y, w, h, r, '#1f7039', 1.6);
      Theme.fillRound(ctx, x + 3, y + 2, w - 6, h * 0.34, Math.max(4, r - 2), 'rgba(255, 255, 255, 0.24)');
      Theme.drawStyledText(ctx, label, x + w / 2, y + h / 2, 12.5, '#ffffff', {
        stroke: 'rgba(18, 72, 34, 0.72)',
        strokeWidth: 2,
        maxWidth: w - 12
      });
    } else {
      ctx.fillStyle = '#2ea053';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#1f7039';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + h / 2, w - 12);
    }
    ctx.restore();

    if (!nativeActive && typeof action === 'function') {
      hitAreas.push({ x, y, w, h, bypassGuide: true, action });
    }
  }

  function drawCornerIconBadge(ctx, iconImg, fallbackChar, label, x, y, size, action, hitAreas, uiState, now, opts = {}) {
    const { hideInnerIcon = false, customIconDraw = null, skipHitArea = false } = opts;
    const pressed = !skipHitArea && isAreaPressed(uiState, x, y, size, size + 14, now);
    const dy = pressed ? 1.8 : 0;
    const r = 11;
    const capH = size - 2.5;

    ctx.save();
    if (Theme) {
      if (!pressed) {
        Theme.fillRound(ctx, x + 0.5, y + 3.5, size, capH, r, 'rgba(30, 18, 6, 0.26)');
      }
      Theme.fillRound(ctx, x, y + 2.5, size, capH, r, '#9e6828');
      let fill = '#fffaf0';
      if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(x, y + dy, x, y + dy + capH);
        g.addColorStop(0, '#fffdf7');
        g.addColorStop(1, '#f3dfb8');
        fill = g;
      }
      Theme.fillRound(ctx, x, y + dy, size, capH, r, fill);
      Theme.strokeRound(ctx, x, y + dy, size, capH, r, '#8a5216', 1.5);
      Theme.fillRound(ctx, x + 3, y + dy + 2, size - 6, capH * 0.32, 6, 'rgba(255, 255, 255, 0.5)');
    } else {
      ctx.fillStyle = '#fff8ea';
      ctx.fillRect(x, y + dy, size, size);
      ctx.strokeStyle = '#9e6828';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y + dy, size, size);
    }

    if (!hideInnerIcon) {
      if (typeof customIconDraw === 'function') {
        customIconDraw(ctx, x + size / 2, y + dy + capH / 2);
      } else if (UIAssets && iconImg) {
        UIAssets.drawContain(ctx, iconImg, x + size / 2, y + dy + capH / 2, size - 10, capH - 10);
      } else if (Theme) {
        Theme.drawStyledText(ctx, fallbackChar, x + size / 2, y + dy + capH / 2, 16, '#6e3d0f');
      }
    }

    if (Theme) {
      Theme.drawStyledText(ctx, label, x + size / 2, y + size + 7, 9.5, '#fffdf5', {
        stroke: 'rgba(36, 22, 8, 0.85)',
        strokeWidth: 2.6
      });
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + size / 2, y + size + 7);
    }
    ctx.restore();

    if (!skipHitArea && typeof action === 'function') {
      hitAreas.push({ x, y, w: size, h: size + 14, bypassGuide: true, action });
    }
  }

  function drawPrimaryHeroButton(ctx, title, subtitle, x, y, w, h, action, hitAreas, uiState, now) {
    const pressed = isAreaPressed(uiState, x, y, w, h, now);
    const dy = pressed ? 2.5 : 0;
    const capH = h - 4;
    const r = 16;

    ctx.save();
    if (Theme) {
      if (!pressed) {
        Theme.fillRound(ctx, x + 1, y + 6, w, capH, r, 'rgba(34, 22, 6, 0.28)');
      }
      // Deep amber 3D bottom lip
      Theme.fillRound(ctx, x, y + 4, w, capH, r, '#a8510a');
      let capFill = '#f8a825';
      if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(x, y + dy, x, y + dy + capH);
        g.addColorStop(0, '#ffe478');
        g.addColorStop(0.48, '#ffb638');
        g.addColorStop(1, '#ec8518');
        capFill = g;
      }
      Theme.fillRound(ctx, x, y + dy, w, capH, r, capFill);
      Theme.strokeRound(ctx, x, y + dy, w, capH, r, '#7d3906', 2);
      // Glossy top sheen
      Theme.fillRound(ctx, x + 5, y + dy + 2.5, w - 10, capH * 0.34, 11, 'rgba(255, 255, 255, 0.44)');
      // Main CTA headline
      Theme.drawStyledText(ctx, title, x + w / 2, y + dy + (subtitle ? capH * 0.40 : capH * 0.52), 18, '#fffef7', {
        stroke: '#6b2f04',
        strokeWidth: 3.4,
        shadowColor: 'rgba(60, 24, 2, 0.35)',
        shadowDy: 1.5,
        maxWidth: w - 24
      });
      if (subtitle) {
        Theme.drawStyledText(ctx, subtitle, x + w / 2, y + dy + capH * 0.76, 10.2, '#fff6d8', {
          stroke: 'rgba(102, 46, 6, 0.72)',
          strokeWidth: 2,
          maxWidth: w - 24
        });
      }
    } else {
      ctx.fillStyle = '#f5a623';
      ctx.fillRect(x, y + dy, w, capH);
    }
    ctx.restore();

    hitAreas.push({ x, y, w, h, bypassGuide: true, action });
  }

  function drawSecondaryIconButton(ctx, iconImg, fallbackChar, title, subtitle, x, y, w, h, action, hitAreas, uiState, now) {
    const pressed = isAreaPressed(uiState, x, y, w, h, now);
    const dy = pressed ? 2 : 0;
    const capH = h - 3.5;
    const r = 14;

    ctx.save();
    if (Theme) {
      if (!pressed) {
        Theme.fillRound(ctx, x + 0.8, y + 5, w, capH, r, 'rgba(28, 18, 6, 0.22)');
      }
      Theme.fillRound(ctx, x, y + 3.5, w, capH, r, '#b08048');
      let capFill = '#fffaf0';
      if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(x, y + dy, x, y + dy + capH);
        g.addColorStop(0, '#fffefb');
        g.addColorStop(1, '#f3e1c2');
        capFill = g;
      }
      Theme.fillRound(ctx, x, y + dy, w, capH, r, capFill);
      Theme.strokeRound(ctx, x, y + dy, w, capH, r, '#9e6c34', 1.6);
      Theme.fillRound(ctx, x + 4, y + dy + 2, w - 8, capH * 0.34, 10, 'rgba(255, 255, 255, 0.55)');
    }

    // Left icon medallion
    const iconCx = x + 26;
    const iconCy = y + dy + capH / 2;
    if (UIAssets && iconImg) {
      UIAssets.drawContain(ctx, iconImg, iconCx, iconCy, 32, 32);
    } else if (Theme) {
      Theme.drawStyledText(ctx, fallbackChar, iconCx, iconCy, 16, '#8a5014');
    }

    // Right stacked title + sub-label
    const textX = x + 47;
    if (Theme) {
      Theme.drawStyledText(ctx, title, textX, y + dy + capH * 0.38, 13, '#47280d', {
        align: 'left',
        maxWidth: w - 54
      });
      if (subtitle) {
        Theme.drawStyledText(ctx, subtitle, textX, y + dy + capH * 0.72, 9.5, '#8c6030', {
          align: 'left',
          bold: false,
          maxWidth: w - 54
        });
      }
    }
    ctx.restore();

    hitAreas.push({ x, y, w, h, bypassGuide: true, action });
  }

  function drawHome(api, now) {
    const { ctx, width, height, panel, text, button, sprite, hitAreas, paintCrown, paintArcher, drawArcherFast, paintPrincess, levels, completed, uiState, actions } = api;
    const bob = Math.sin(now / 420) * 2.2;
    const floatSlow = Math.sin(now / 720) * 2.4;
    const activeChapter = getActiveHomeChapter(levels, completed);
    const activeChapterInfo = CHAPTERS.find((c) => c.id === activeChapter) || CHAPTERS[0];
    const frontierIdx = findFrontierLevelIndex(levels, completed);
    const finaleCleared = completed.has(levels.length - 1);

    // 1. Top-Left CADPA 8+ Age Rating Badge + WeChat Game Club Badge
    const badgeX = 12;
    const badgeY = 8;
    const badgeW = 42;
    const badgeH = 54;
    if (drawCadpaAgeBadge(ctx, badgeX, badgeY, badgeW, badgeH)) {
      hitAreas.push({
        x: badgeX - 4, y: badgeY - 4, w: badgeW + 8, h: badgeH + 8,
        bypassGuide: true,
        action: actions.openAgeNotice
      });
    }

    // 游戏圈入口：Canvas 始终绘制统一风格的绘本手柄图标；原生透明 GameClubButton 激活时接管点击热区
    const nativeClubActive = Boolean(uiState && uiState.gameClubNativeActive && uiState.gameClubSlot === 'home');
    drawCornerIconBadge(
      ctx,
      null,
      '🎮',
      '游戏圈',
      HOME_GAME_CLUB_LAYOUT.x,
      HOME_GAME_CLUB_LAYOUT.y,
      HOME_GAME_CLUB_LAYOUT.size,
      actions.openGameClubFallback,
      hitAreas,
      uiState,
      now,
      {
        hideInnerIcon: false,
        customIconDraw: drawGameClubFallbackIcon,
        skipHitArea: nativeClubActive
      }
    );

    // 2. Top-Right Lightweight Corner Icon Strip (Story & Settings)
    const iconStory = UIAssets ? UIAssets.get('iconStory') : null;
    const iconSettings = UIAssets ? UIAssets.get('iconSettings') : null;
    drawCornerIconBadge(ctx, iconStory, '📖', '故事', 260, 10, 40, actions.openIntro, hitAreas, uiState, now);
    drawCornerIconBadge(ctx, iconSettings, '⚙', '设置', 308, 10, 40, actions.openSettings, hitAreas, uiState, now);

    // 3. Hero Game Title Logo (Large centerpiece in clean upper sky)
    const logoImg = UIAssets ? UIAssets.get('logo') : null;
    if (UIAssets && logoImg) {
      UIAssets.drawContain(ctx, logoImg, width / 2, 132 + floatSlow * 0.7, 276, 148);
    } else if (Theme) {
      Theme.drawStorybookCrown(ctx, width / 2, 76, 1.8);
      Theme.drawRibbonBanner(ctx, '救出公主', width / 2, 128, 240, 42);
    } else {
      panel(width / 2 - 28, 52, 56, 56, '#fff7e0', '#d99a38', 2);
      paintCrown(sprite(width / 2 - 19, 61, 2.35));
      text('救出公主', width / 2, 128, 30, '#36200d', 'center', true);
    }

    // Compact subtitle badge tucked neatly beneath the wide logo (inverted triangle hierarchy)
    const subTag = completed.size === 0
      ? '✦ 星辉王国 · 童话远征 ✦'
      : `✦ 第 ${activeChapter} 章 · ${activeChapterInfo.title} ✦`;
    if (Theme) {
      Theme.fillRound(ctx, width / 2 - 86, 206, 172, 22, 11, 'rgba(54, 30, 12, 0.56)');
      Theme.strokeRound(ctx, width / 2 - 86, 206, 172, 22, 11, 'rgba(255, 226, 148, 0.75)', 1.2);
      Theme.drawStyledText(ctx, subTag, width / 2, 217, 10.2, '#fff4d4', {
        stroke: 'rgba(34, 16, 4, 0.65)',
        strokeWidth: 2
      });
    } else {
      text(subTag, width / 2, 217, 10.5, '#fff4d4', 'center', true);
    }

    // 4. Open-Air Scenic Diorama (No card box! Characters stand directly on the meadow/terrain)
    const stageFeetY = 368;
    // Soft ground contact shadows
    drawGroundShadow(ctx, 74, stageFeetY + 2, 26, 6.5, 0.30);
    drawGroundShadow(ctx, 180, stageFeetY + 2, 30, 7.5, 0.26);
    drawGroundShadow(ctx, 286, stageFeetY + 2, 28, 6.5, 0.30);

    // Subtle warm golden aura behind the center Magic Chest
    if (typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      const aura = ctx.createRadialGradient(180, stageFeetY - 34, 6, 180, stageFeetY - 34, 52);
      aura.addColorStop(0, 'rgba(255, 236, 150, 0.52)');
      aura.addColorStop(0.55, 'rgba(255, 214, 102, 0.18)');
      aura.addColorStop(1, 'rgba(255, 214, 102, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(180, stageFeetY - 34, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Left: Hero Chibi Archer (HD cutout matching Princess crispness, facing right toward chest & princess)
    const archerHeroImg = UIAssets ? UIAssets.get('archerHero') : null;
    if (UIAssets && archerHeroImg) {
      UIAssets.drawContain(ctx, archerHeroImg, 74, stageFeetY + 2 + bob * 0.85, 84, 96, {
        anchorBottom: true
      });
    } else if (typeof drawArcherFast === 'function') {
      const archerSize = 78;
      drawArcherFast(ctx, 74 - archerSize / 2, stageFeetY - archerSize + 4 + bob, archerSize, 'B', 0, levels[0]);
    } else {
      paintArcher(sprite(74 - 36, stageFeetY - 72 + bob, 4.5), 'B', 0, levels[0]);
    }

    // Center: Sealed Magic Codex Chest with floating colorful cubes
    const chestImg = UIAssets ? UIAssets.get('chest') : null;
    if (UIAssets && chestImg) {
      UIAssets.drawContain(ctx, chestImg, 180, stageFeetY - 2 + floatSlow * 1.15, 76, 70, { anchorBottom: true });
    } else if (Theme) {
      Theme.drawStyledText(ctx, '✦', 180, stageFeetY - 36 + floatSlow, 24, '#ffd859', { stroke: '#7a4106', strokeWidth: 3 });
    }

    // Right: Active Chapter Princess (mirrored for ch1 & ch2 so she always faces left toward the hero!)
    const princessImg = UIAssets ? UIAssets.getPrincess(activeChapter) : null;
    if (UIAssets && princessImg) {
      UIAssets.drawContain(ctx, princessImg, 286, stageFeetY + 2 - bob * 0.75, 86, 102, {
        anchorBottom: true,
        flipX: activeChapter <= 2
      });
    } else if (Theme && !Theme.drawStorybookPrincess(ctx, 286, stageFeetY - 36 - bob * 0.7, 2.2, levels[0], activeChapter - 1)) {
      paintPrincess(sprite(252, stageFeetY - 74 - bob * 0.7, 2.2), levels[0], activeChapter - 1);
    }

    // 5. Floating Primary CTA + Twin Icon Navigation Buttons (No heavy parchment card behind them!)
    let primaryTitle = '自由选关 ▶';
    let primarySub = `全 ${levels.length} 关已通关 · 随时重温`;
    let primaryAction = actions.openChapters;
    if (completed.size === 0) {
      primaryTitle = '开始冒险 ▶';
      primarySub = '序章演武 · 30 秒上手弓手解谜';
      primaryAction = actions.playPrologue;
    } else if (frontierIdx !== -1) {
      const nextLvl = levels[frontierIdx];
      primaryTitle = '继续闯关 ▶';
      primarySub = nextLvl.isPrologue
        ? '序章演武 · 新手启程'
        : `第 ${nextLvl.id} 关 · ${nextLvl.title}`;
      primaryAction = () => actions.playLevel(frontierIdx);
    }
    drawPrimaryHeroButton(ctx, primaryTitle, primarySub, 42, 396, 276, 60, primaryAction, hitAreas, uiState, now);

    // Count unlocked chapters (1..5)
    let unlockedChapterCount = 0;
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (!CHAPTERS[i].isCodexBook && isChapterUnlocked(CHAPTERS[i], levels, completed)) {
        unlockedChapterCount++;
      }
    }
    const iconBookshelf = UIAssets ? UIAssets.get('iconBookshelf') : null;
    const iconCodex = UIAssets ? UIAssets.get('iconCodex') : null;
    drawSecondaryIconButton(ctx, iconBookshelf, '📚', '章节书架', `已解 ${unlockedChapterCount}/5 章`, 42, 468, 132, 50, actions.openChapters, hitAreas, uiState, now);
    drawSecondaryIconButton(ctx, iconCodex, '🏆', '冒险图鉴', `已收 ${completed.size}/${levels.length}`, 186, 468, 132, 50, actions.openCodex, hitAreas, uiState, now);

    // Celebratory Finale Replay Pill (shown only after clearing all levels)
    if (finaleCleared) {
      button('★ 重温破晓凯旋大结局', 76, 528, 208, 30, actions.openFinale, { selected: true, bypassGuide: true });
    }

    // 6. Seamless Translucent Compliance Footer (Zero solid white box!)
    if (typeof ctx.createLinearGradient === 'function') {
      ctx.save();
      const scrim = ctx.createLinearGradient(0, 560, 0, height);
      scrim.addColorStop(0, 'rgba(12, 18, 16, 0)');
      scrim.addColorStop(0.32, 'rgba(12, 18, 16, 0.48)');
      scrim.addColorStop(1, 'rgba(10, 14, 16, 0.72)');
      ctx.fillStyle = scrim;
      ctx.fillRect(-40, 560, width + 80, height - 560 + 80);
      ctx.restore();
    }

    const drawFooterText = (str, yPos, size, col, bold = false) => {
      if (Theme) {
        Theme.drawStyledText(ctx, str, width / 2, yPos, size, col, {
          bold,
          shadowColor: 'rgba(0, 0, 0, 0.65)',
          shadowDy: 1,
          maxWidth: 336
        });
      } else {
        text(str, width / 2, yPos, size, col, 'center', bold, 336);
      }
    };

    drawFooterText('健康游戏忠告', 598, 9.6, '#ffe5a3', true);
    drawFooterText(HEALTH_NOTICE_LINES[0], 614, 8.8, 'rgba(255, 248, 234, 0.92)', false);
    drawFooterText(HEALTH_NOTICE_LINES[1], 628, 8.8, 'rgba(255, 248, 234, 0.92)', false);
    drawFooterText(buildFilingFooterLine(), 648, 8.2, 'rgba(255, 244, 220, 0.78)', false);
    drawFooterText('隐私保护说明（点击查看）', 666, 9, '#ffd978', true);
    hitAreas.push({
      x: 84, y: 655, w: 192, h: 22,
      bypassGuide: true,
      action: actions.openPrivacy
    });
  }

  function drawAgeNoticeModal(api) {
    const { ctx, width, height, panel, text, button, actions, ink, muted } = api;
    ctx.fillStyle = 'rgba(28, 20, 38, 0.64)';
    ctx.fillRect(0, 0, width, height);

    const mx = 18;
    const my = 78;
    const mw = 324;
    const mh = 516;
    panel(mx, my, mw, mh, '#fffaf0', '#3eb249', 2.5);
    panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#cde8cf', 1);

    drawCadpaAgeBadge(ctx, mx + 20, my + 18, 42, 54);
    text('适龄提示说明', mx + 74, my + 34, 18, '#2b6e32', 'left', true);
    text('依据中国音数协《网络游戏适龄提示》标准', mx + 74, my + 56, 9.5, muted, 'left', false, mw - 90);

    const boxX = mx + 16;
    const boxY = my + 82;
    const boxW = mw - 32;
    const boxH = 362;
    panel(boxX, boxY, boxW, boxH, '#f7f1e3', '#d9bd92', 1.2);

    const items = [
      '1. 本游戏是一款童话绘本风格的像素益智解谜游戏，适用于年满 8 周岁及以上的用户，建议未成年人在家长监护下使用游戏产品。',
      '2. 本游戏画风清新柔和，以观察颜色、合理派遣弓手及旋转解谜为核心玩法，不含写实暴力、血腥、恐怖等不良内容。',
      '3. 本游戏为纯单机本地运行，不设充值付费及抽奖系统，不含陌生人聊天、语音或竞技对抗等社交功能，不收集用户个人身份信息。',
      '4. 游戏进度仅保存在当前设备本地。请合理安排娱乐时间，保护视力，做到适度游戏、健康生活。'
    ];
    let curY = boxY + 18;
    items.forEach((para) => {
      const lines = wrapLinesLocal(para, 22);
      lines.forEach((line) => {
        text(line, boxX + 12, curY, 11, ink, 'left', false, boxW - 24);
        curY += 17;
      });
      curY += 10;
    });

    button('我知道了', mx + 72, my + 460, mw - 144, 38, actions.closeAgeNotice, { selected: true, bypassGuide: true });
  }

  function drawPrivacyModal(api) {
    const { ctx, width, height, panel, text, button, actions, ink, muted } = api;
    ctx.fillStyle = 'rgba(28, 20, 38, 0.64)';
    ctx.fillRect(0, 0, width, height);

    const mx = 18;
    const my = 96;
    const mw = 324;
    const mh = 474;
    panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
    panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#ebd1a0', 1);

    text('隐私保护与合规说明', width / 2, my + 30, 17.5, '#7d440d', 'center', true);
    text(`《救出公主》版本 ${COMPLIANCE_INFO.version}`, width / 2, my + 52, 10, muted, 'center');

    const boxX = mx + 16;
    const boxY = my + 68;
    const boxW = mw - 32;
    const boxH = 330;
    panel(boxX, boxY, boxW, boxH, '#f7ebd5', '#d9bd92', 1.2);

    const items = [
      '【信息收集说明】本游戏为纯单机小游戏，不会主动收集、上传或共享您的微信昵称、头像、手机号、地理位置或通讯录等个人信息。',
      '【本地数据存储】游戏仅使用设备本地存储保存您的关卡进度、图鉴收录状态、音频缓存及音效震动偏好设置。您可随时在「系统设置」中重置游戏进度。',
      '【未成年人保护】本游戏适龄等级为 8+，不含任何充值付费项目与陌生人社交功能，倡导绿色健康、适度娱乐。',
      '【健康游戏忠告】抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。'
    ];
    let curY = boxY + 18;
    items.forEach((para) => {
      const lines = wrapLinesLocal(para, 22);
      lines.forEach((line) => {
        text(line, boxX + 12, curY, 10.5, ink, 'left', false, boxW - 24);
        curY += 16;
      });
      curY += 9;
    });

    button('查看适龄提示', mx + 22, my + 414, 134, 38, actions.openAgeNotice, { bypassGuide: true });
    button('关闭', mx + 168, my + 414, 134, 38, actions.closePrivacy, { selected: true, bypassGuide: true });
  }

  function drawSettingsModal(api) {
    const { ctx, width, height, panel, text, button, settings, uiState, actions, ink, muted } = api;
    ctx.fillStyle = 'rgba(28, 20, 38, 0.58)';
    ctx.fillRect(0, 0, width, height);

    const mx = 30;
    const my = 128;
    const mw = 300;
    const mh = 414;
    if (Theme) {
      Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d99a38', lineWidth: 2.4, stitched: true, shadowDy: 6 });
      Theme.drawRibbonBanner(ctx, '系统设置', width / 2, my + 24, 168, 30);
    } else {
      panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
      panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#ebd1a0', 1);
      text('系统设置', width / 2, my + 30, 20, '#7d440d', 'center', true);
    }

    const rows = [
      { key: 'bgm', label: '背景音乐' },
      { key: 'sfx', label: '战斗音效' },
      { key: 'vibrate', label: '触感震动' }
    ];
    rows.forEach((row, idx) => {
      const ry = my + 58 + idx * 44;
      panel(mx + 18, ry, mw - 36, 36, '#f7ebd5', '#d9bd92');
      text(row.label, mx + 32, ry + 18, 13, ink, 'left', true);
      const on = Boolean(settings[row.key]);
      button(on ? '开启' : '关闭', mx + mw - 96, ry + 5, 68, 26, () => actions.toggleSetting(row.key), {
        selected: on,
        bypassGuide: true
      });
    });

    button('重看开场故事', mx + 24, my + 196, mw - 48, 34, actions.openIntroFromSettings, { bypassGuide: true });

    const halfW = (mw - 58) / 2;
    button('适龄提示 (8+)', mx + 24, my + 238, halfW, 34, actions.openAgeNotice, { bypassGuide: true });
    button('隐私与合规说明', mx + 34 + halfW, my + 238, halfW, 34, actions.openPrivacy, { bypassGuide: true });

    const resetLabel = uiState.confirmReset ? '再次点击确认清空进度！' : '重置游戏进度';
    button(resetLabel, mx + 24, my + 282, mw - 48, 34, actions.resetProgress, {
      selected: uiState.confirmReset,
      bypassGuide: true
    });

    button('完成', mx + 72, my + 332, mw - 144, 36, actions.closeSettings, { selected: true, bypassGuide: true });
    text(`设置仅保存在本地 · 版本 ${COMPLIANCE_INFO.version}`, width / 2, my + 392, 9.5, muted, 'center');
  }

  function drawPauseModal(api) {
    const { ctx, width, height, panel, text, button, settings, uiState, actions, ink, muted } = api;
    ctx.fillStyle = 'rgba(22, 16, 32, 0.62)';
    ctx.fillRect(0, 0, width, height);

    const mx = 28;
    const my = 126;
    const mw = 304;
    const mh = 424;
    if (Theme) {
      Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d99a38', lineWidth: 2.4, stitched: true, shadowDy: 6 });
      Theme.drawRibbonBanner(ctx, '游戏暂停', width / 2, my + 22, 168, 30);
    } else {
      panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
      panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#ebd1a0', 1);
      text('游戏暂停', width / 2, my + 28, 20, '#7d440d', 'center', true);
    }
    if (uiState.pauseLevelLabel) {
      text(uiState.pauseLevelLabel, width / 2, my + 48, 11, muted, 'center', false, mw - 36);
    }

    const rows = [
      { key: 'bgm', label: '背景音乐' },
      { key: 'sfx', label: '战斗音效' },
      { key: 'vibrate', label: '触感震动' }
    ];
    rows.forEach((row, idx) => {
      const ry = my + 66 + idx * 42;
      panel(mx + 18, ry, mw - 36, 34, '#f7ebd5', '#d9bd92');
      text(row.label, mx + 32, ry + 17, 12.5, ink, 'left', true);
      const on = Boolean(settings[row.key]);
      button(on ? '开启' : '关闭', mx + mw - 96, ry + 4, 68, 26, () => actions.toggleSetting(row.key), {
        selected: on,
        bypassGuide: true
      });
    });

    button('▶ 继续本关', mx + 22, my + 202, mw - 44, 40, actions.resumePlay, { selected: true, bypassGuide: true });

    const restartLabel = uiState.confirmRestart ? '再次点击确认重开本关！' : '重新开始本关';
    button(restartLabel, mx + 22, my + 252, mw - 44, 36, actions.restartFromPause, {
      selected: uiState.confirmRestart,
      bypassGuide: true
    });

    const halfW = (mw - 54) / 2;
    button('返回书架', mx + 22, my + 298, halfW, 36, actions.exitToChapters, { bypassGuide: true });
    button('返回首页', mx + 32 + halfW, my + 298, halfW, 36, actions.exitToHome, { bypassGuide: true });

    button('分享本关', mx + 22, my + 344, halfW, 34, actions.shareCurrent, { bypassGuide: true });
    const pauseClub = GAME_CLUB_LAYOUTS.pause;
    const pauseClubNative = Boolean(uiState && uiState.gameClubNativeActive && uiState.gameClubSlot === 'pause');
    drawGameClubActionButton(
      ctx,
      pauseClub.x,
      pauseClub.y,
      pauseClub.w,
      pauseClub.h,
      pauseClub.text,
      actions.openGameClubFallback,
      api.hitAreas,
      pauseClubNative
    );
    text('暂停期间不会消耗箭矢与回合', width / 2, my + 398, 9.5, muted, 'center');
  }

  function drawBookCover(api, ch, unlocked, x, y, w, h, now, progressText, shakeOffset) {
    const { ctx, panel, text, hitAreas, actions } = api;
    const bx = x + shakeOffset;

    if (Theme) {
      // Soft book shadow + rounded ivory pages + leather hardcover + spine
      Theme.fillRound(ctx, bx + 4, y + 5, w - 1, h - 1, 9, 'rgba(42, 24, 10, 0.26)');
      Theme.fillRound(ctx, bx + 4, y + 2, w - 2, h - 2, 8, '#fff9eb');
      Theme.strokeRound(ctx, bx + 4, y + 2, w - 2, h - 2, 8, '#cdb793', 1);

      Theme.fillRound(ctx, bx, y, w - 4, h - 4, 8, ch.cover);
      Theme.strokeRound(ctx, bx, y, w - 4, h - 4, 8, '#3b2412', 1.8);

      Theme.fillRound(ctx, bx, y, 16, h - 4, 6, ch.spine);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(bx + 16, y + 4, 2, h - 12);
    } else {
      ctx.fillStyle = 'rgba(42, 26, 12, 0.28)';
      ctx.fillRect(bx + 4, y + 5, w, h);
      panel(bx + 4, y + 3, w - 2, h - 2, '#fff9eb', '#cdb793', 1);
      panel(bx, y, w - 4, h - 4, ch.cover, '#3b2412', 1.8);
      panel(bx, y, 16, h - 4, ch.spine, '#2c190c', 1);
    }

    // Gold decorative inner frame
    const fx = bx + 22;
    const fy = y + 8;
    const fw = w - 32;
    const fh = h - 20;
    if (Theme) {
      Theme.strokeRound(ctx, fx, fy, fw, fh, 5, ch.accent, 1.4);
    } else {
      ctx.strokeStyle = ch.accent;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(fx, fy, fw, fh);
    }

    // Chapter tag
    const topTag = ch.isCodexBook ? '典藏册' : `第 ${ch.id} 章`;
    if (Theme) {
      Theme.drawStyledText(ctx, topTag, fx + fw / 2, y + 22, 10, ch.accent, { stroke: 'rgba(26, 14, 6, 0.65)', strokeWidth: 2 });
    } else {
      text(topTag, fx + fw / 2, y + 22, 10, ch.accent, 'center', true);
    }

    // Emblem medallion
    ctx.save();
    ctx.fillStyle = 'rgba(20, 14, 24, 0.25)';
    ctx.beginPath();
    ctx.arc(fx + fw / 2, y + 66, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ch.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    drawEmblem(ctx, ch.emblem, fx + fw / 2, y + 66, ch.accent, ch.light);

    // Book title & subtitle
    if (Theme) {
      Theme.drawStyledText(ctx, ch.title, fx + fw / 2, y + 109, 14, '#fffaf0', {
        stroke: 'rgba(30, 16, 6, 0.72)',
        strokeWidth: 2.6,
        maxWidth: fw - 6
      });
    } else {
      text(ch.title, fx + fw / 2, y + 109, 14, '#fffaf0', 'center', true, fw - 6);
    }
    text(ch.subtitle, fx + fw / 2, y + 127, 9.5, ch.light, 'center', false, fw - 6);

    // Bottom status pill
    if (unlocked) {
      if (Theme) {
        Theme.fillRound(ctx, fx + 5, y + 137, fw - 10, 19, 9.5, '#ffe08a');
        Theme.strokeRound(ctx, fx + 5, y + 137, fw - 10, 19, 9.5, '#9c5a0e', 1.2);
      } else {
        panel(fx + 6, y + 138, fw - 12, 18, '#ffda82', '#9c5a0e', 1);
      }
      text(progressText, fx + fw / 2, y + 146.8, 9.5, '#472506', 'center', true, fw - 14);
    } else {
      if (Theme) {
        Theme.fillRound(ctx, bx + 1, y + 1, w - 6, h - 6, 8, 'rgba(18, 16, 28, 0.34)');
      } else {
        ctx.fillStyle = 'rgba(18, 16, 28, 0.34)';
        ctx.fillRect(bx + 1, y + 1, w - 6, h - 6);
      }
      drawChainLine(ctx, bx + 4, y + 20, bx + w - 8, y + h - 22);
      drawChainLine(ctx, bx + w - 8, y + 20, bx + 4, y + h - 22);
      drawPadlock(ctx, bx + (w - 4) / 2, y + (h - 4) / 2 - 4, 0.95);
      if (Theme) {
        Theme.fillRound(ctx, fx + 4, y + 137, fw - 8, 19, 9.5, 'rgba(24, 18, 32, 0.85)');
        Theme.strokeRound(ctx, fx + 4, y + 137, fw - 8, 19, 9.5, '#b6a8c7', 1);
      } else {
        panel(fx + 4, y + 138, fw - 8, 18, 'rgba(24, 18, 32, 0.82)', '#a699b5', 1);
      }
      text('锁链封印中', fx + fw / 2, y + 146.8, 9.5, '#e8dff2', 'center', true);
    }

    hitAreas.push({
      x, y, w, h, bypassGuide: true,
      action: () => actions.selectChapter(ch, unlocked)
    });
  }

  function drawChapterShelf(api, now) {
    const { width, panel, text, button, levels, completed, uiState, actions } = api;

    // Header
    panel(10, 6, 340, 38, 'rgba(255, 250, 238, 0.94)', '#d8ae74', 1.5);
    button('← 首页', 16, 11, 66, 28, actions.openHome, { bypassGuide: true });
    text('冒险故事书架', width / 2 + 12, 25, 16.5, '#7d440d', 'center', true);
    text(`${completed.size}/${levels.length}`, 340, 25, 11.5, '#8c5112', 'right', true);

    // Prologue bookmark banner
    const proDone = completed.has(0);
    button(`序章 · 王城演武（新兵手记 · 玩法教学）${proDone ? ' ✓' : ''}`, 14, 52, 332, 32, actions.playPrologue, {
      selected: !proDone,
      bypassGuide: true
    });

    // Warm wooden bookshelf container
    panel(12, 92, 336, 560, 'rgba(255, 248, 234, 0.93)', '#c79b63', 2);

    const cols = 2;
    const bw = 152;
    const bh = 166;
    const gapX = 12;
    const gapY = 16;
    const startX = 22;
    const startY = 104;

    // Wooden shelf ledges behind rows
    for (let r = 0; r < 3; r++) {
      const ledgeY = startY + r * (bh + gapY) + bh - 4;
      panel(16, ledgeY, 328, 10, '#c7935a', '#8c5d2c', 1);
    }

    CHAPTERS.forEach((ch, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = startX + col * (bw + gapX);
      const y = startY + row * (bh + gapY);
      const unlocked = isChapterUnlocked(ch, levels, completed);

      let progressText = '点击翻阅 ▶';
      if (ch.isCodexBook) {
        progressText = `已收录 ${completed.size}/${levels.length} · 翻阅`;
      } else if (unlocked) {
        const chLevels = getChapterLevels(levels, ch.id);
        const doneCount = chLevels.filter(({ index }) => completed.has(index)).length;
        progressText = doneCount >= chLevels.length ? `★ 已全通 · 翻阅` : `已通 ${doneCount}/${chLevels.length} · 翻阅`;
      }

      let shakeOffset = 0;
      if (uiState.shakeBookId === ch.id && now < uiState.shakeUntil) {
        const p = (uiState.shakeUntil - now) / 360;
        shakeOffset = Math.sin(p * Math.PI * 6) * 5 * p;
      }

      drawBookCover(api, ch, unlocked, x, y, bw, bh, now, progressText, shakeOffset);
    });

    // Bottom shelf tip / locked book toast
    const hasToast = uiState.shelfToast && now < uiState.shelfToastUntil;
    panel(12, 658, 336, 20, hasToast ? '#ffe9c4' : 'rgba(255, 250, 238, 0.9)', hasToast ? '#d9822b' : '#d9bd92', 1);
    text(
      hasToast ? uiState.shelfToast : '选择一本已解锁的故事书，翻开每一关的像素画卷',
      width / 2, 668, 10.5, hasToast ? '#8c3b08' : '#7c5c38', 'center', hasToast, 324
    );
  }

  function drawWarFog(ctx, x, y, size, now) {
    // Deep mysterious slate-blue mist base
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();

    ctx.fillStyle = '#2c384d';
    ctx.fillRect(x, y, size, size);

    const t = now / 1000;
    const clouds = [
      { cx: 0.2, cy: 0.25, r: 0.34, speed: 0.45, color: 'rgba(92, 114, 148, 0.72)' },
      { cx: 0.75, cy: 0.3, r: 0.38, speed: -0.35, color: 'rgba(116, 138, 173, 0.65)' },
      { cx: 0.45, cy: 0.68, r: 0.42, speed: 0.3, color: 'rgba(72, 92, 125, 0.78)' },
      { cx: 0.82, cy: 0.78, r: 0.32, speed: -0.5, color: 'rgba(136, 158, 191, 0.58)' },
      { cx: 0.18, cy: 0.75, r: 0.3, speed: 0.4, color: 'rgba(105, 128, 163, 0.62)' }
    ];
    clouds.forEach((c, idx) => {
      const ox = Math.sin(t * c.speed + idx * 1.4) * 14;
      const oy = Math.cos(t * c.speed * 0.8 + idx) * 8;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(x + c.cx * size + ox, y + c.cy * size + oy, c.r * size, 0, Math.PI * 2);
      ctx.fill();
    });

    // Subtle swirling fog bands
    ctx.fillStyle = 'rgba(210, 226, 245, 0.16)';
    for (let i = 0; i < 4; i++) {
      const shift = Math.sin(t * 0.7 + i * 1.7) * 18;
      ctx.fillRect(x - 10 + shift, y + 26 + i * 48, size + 20, 14);
    }

    // Center mystical question emblem
    ctx.fillStyle = 'rgba(24, 30, 44, 0.62)';
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2 - 6, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(196, 218, 245, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#e4f0ff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x + size / 2, y + size / 2 - 5);

    ctx.fillStyle = '#c4d8f2';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('神秘迷雾笼罩', x + size / 2, y + size / 2 + 40);
    ctx.restore();
  }

  function drawBoardPreview(ctx, level, x, y, size, getTone, desaturated = false) {
    const useVisual = Boolean(level && level.visualRows && level.visualPalette);
    const rows = useVisual ? level.visualRows : (level.rawRows || level.rows);
    if (!rows || !rows.length) return;
    const n = rows.length;
    const step = size / n;
    const bgSet = new Set(useVisual ? (level.bgVisualCodes || ['x', 'y', 'z']) : (Array.isArray(level.bgCodes) ? level.bgCodes : ['X', 'Y', 'Z']));
    for (let ry = 0; ry < n; ry++) {
      for (let rx = 0; rx < rows[ry].length; rx++) {
        const ch = rows[ry][rx];
        if (ch === '.' || ch === '-' || bgSet.has(ch)) continue;
        const tone = useVisual
          ? (level.visualPalette[ch] || getTone(level, ch))
          : ((level.artPalette && level.artPalette[ch]) ? level.artPalette[ch] : getTone(level, ch));
        if (Theme) {
          Theme.drawEnamelCell(ctx, x + rx * step, y + ry * step, step, tone, null);
        } else {
          ctx.fillStyle = tone.main;
          ctx.fillRect(x + rx * step, y + ry * step, step - 0.3, step - 0.3);
        }
      }
    }
    if (desaturated) {
      if (Theme) {
        Theme.fillRound(ctx, x, y, size, size, 8, 'rgba(32, 26, 44, 0.42)');
      } else {
        ctx.fillStyle = 'rgba(32, 26, 44, 0.44)';
        ctx.fillRect(x, y, size, size);
      }
    }
  }

  function renderBookPageContent(api, ch, chapterLevels, pageIdx, frontier, now, interactive) {
    const { ctx, width, panel, text, button, getTone, actions, ink, muted } = api;
    const entry = chapterLevels[pageIdx];
    if (!entry) return;
    const { lvl, index } = entry;
    const vis = pageVisibility(pageIdx, frontier);

    const px = 28;
    const py = 62;
    const pw = 304;
    const ph = 526;

    // Warm parchment page sheet
    panel(px, py, pw, ph, '#fffbf0', '#d4b587', 1.5);
    // Spine inner shadow on left edge
    const spineGrad = ctx.createLinearGradient(px, 0, px + 22, 0);
    spineGrad.addColorStop(0, 'rgba(92, 62, 28, 0.22)');
    spineGrad.addColorStop(1, 'rgba(92, 62, 28, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(px + 1, py + 1, 22, ph - 2);

    // Decorative top & bottom corner accents
    ctx.strokeStyle = '#e0c292';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px + 8, py + 8, pw - 16, ph - 16);

    // Page top header: Level number & status badge
    const pageTag = `第 ${lvl.id} 关${lvl.isPeak ? (lvl.isChapterBoss ? (lvl.isFinaleBoss ? ' · 最终首领' : ' · 章末首领') : ' · 精英') : ''}`;
    text(pageTag, px + 18, py + 26, 12, lvl.isPeak ? '#c93852' : '#8c5112', 'left', true);

    const badgeMap = {
      cleared: { label: '★ 已通关', bg: '#dff5e2', border: '#56a868', fg: '#246b37' },
      current: { label: '当前可挑战', bg: '#ffe39c', border: '#c97812', fg: '#783e06' },
      locked_preview: { label: '🔒 待解锁', bg: '#eee4d8', border: '#a89684', fg: '#6b5a4d' },
      fog: { label: '☁ 迷雾中', bg: '#dce6f2', border: '#7b94b0', fg: '#394f69' }
    };
    const b = badgeMap[vis];
    panel(px + pw - 96, py + 15, 80, 22, b.bg, b.border, 1.2);
    text(b.label, px + pw - 56, py + 26, 10, b.fg, 'center', true);

    // Level title
    const displayTitle = vis === 'fog' ? '??? · 迷雾深处' : lvl.title;
    text(displayTitle, width / 2, py + 56, 19, vis === 'fog' ? '#566880' : ink, 'center', true, pw - 36);

    // Main pixel-art board showcase frame (centered, crisp 212x212)
    const artSize = 212;
    const artX = Math.round((width - artSize) / 2);
    const artY = py + 76;
    panel(artX - 6, artY - 6, artSize + 12, artSize + 12, '#d5e4f2', '#b88d58', 2);

    if (vis === 'fog') {
      drawWarFog(ctx, artX, artY, artSize, now);
    } else {
      drawBoardPreview(ctx, lvl, artX, artY, artSize, getTone, vis === 'locked_preview');
      if (vis === 'locked_preview') {
        drawChainLine(ctx, artX + 8, artY + 18, artX + artSize - 8, artY + artSize - 18);
        drawChainLine(ctx, artX + artSize - 8, artY + 18, artX + 8, artY + artSize - 18);
        drawPadlock(ctx, artX + artSize / 2, artY + artSize / 2 - 4, 1.25);
        panel(artX + 26, artY + artSize - 34, artSize - 52, 24, 'rgba(26, 20, 36, 0.86)', '#e5b963', 1.2);
        text(`通关第 ${lvl.id - 1} 关解锁`, artX + artSize / 2, artY + artSize - 22, 10.5, '#ffebb8', 'center', true);
      }
    }

    // Info panel beneath artwork
    const infoY = artY + artSize + 18;
    panel(px + 18, infoY, pw - 36, 100, '#f7ebd5', '#d9bd92', 1.2);

    if (vis === 'fog') {
      text('前方道路被浓密的神秘迷雾遮蔽。', width / 2, infoY + 34, 12, '#4a5c73', 'center', true);
      text(`当前进度：第 ${Math.min(chapterLevels.length, frontier + 1)} 关`, width / 2, infoY + 58, 11, muted, 'center');
      text('继续闯关即可逐步驱散迷雾，揭晓像素画卷！', width / 2, infoY + 78, 10.5, '#7c624d', 'center');
    } else {
      const side = (lvl.rows?.length || 16) / (lvl.rawTileSize || 16);
      const gridTag = side > 1 ? '2×2 四宫格旋转' : '单盘像素画';
      const mechTags = [];
      if (lvl.vines && lvl.vines.length) mechTags.push('森林藤蔓');
      if (lvl.fogVisible) mechTags.push('潮汐迷雾');
      if (lvl.shields && lvl.shields.length) mechTags.push('方向护盾');
      if (lvl.lockedTiles && lvl.lockedTiles.length) mechTags.push('锁定宫格');
      if (lvl.frozen && lvl.frozen.length) mechTags.push('冰封方块');
      if (lvl.armorGroups && lvl.armorGroups.length) mechTags.push('合并护甲');
      if (lvl.timerGroups && lvl.timerGroups.length) mechTags.push('定时危机');
      if (lvl.counter) mechTags.push('守卫反制');
      const mechLine = mechTags.length ? mechTags.slice(0, 4).join(' · ') : '经典消除解谜';

      text(`守卫：${lvl.guardName || lvl.title}   ·   ${gridTag}`, width / 2, infoY + 22, 11, ink, 'center', true, pw - 52);
      text(`特色机制：${mechLine}`, width / 2, infoY + 46, 10.5, '#8c5112', 'center', true, pw - 52);
      const hintLine = vis === 'cleared'
        ? `★ 已收录图鉴：${lvl.collection?.name || lvl.title}`
        : (vis === 'locked_preview' ? `可预览画卷轮廓，通关第 ${lvl.id - 1} 关后即可挑战` : (lvl.hint || '点击下方按钮开始解救公主！'));
      text(hintLine, width / 2, infoY + 74, 10.5, vis === 'cleared' ? '#246b37' : muted, 'center', vis === 'cleared', pw - 52);
    }

    // Bottom CTA button inside page
    const btnY = infoY + 114;
    if (interactive) {
      if (vis === 'current' || vis === 'cleared') {
        button(
          vis === 'cleared' ? '重温本关 →' : '开始挑战 →',
          px + 42, btnY, pw - 84, 42,
          () => actions.playLevel(index),
          { selected: vis === 'current', bypassGuide: true }
        );
      } else {
        button(
          vis === 'fog' ? '迷雾封锁中' : `需先通关第 ${lvl.id - 1} 关`,
          px + 42, btnY, pw - 84, 42,
          () => {},
          { disabled: true, bypassGuide: true }
        );
      }
    } else {
      panel(px + 42, btnY, pw - 84, 42, vis === 'current' ? '#ffb946' : '#efe3cd', '#cfa26b', 1.2);
      text(
        vis === 'current' ? '开始挑战 →' : (vis === 'cleared' ? '重温本关 →' : (vis === 'fog' ? '迷雾封锁中' : '待解锁')),
        width / 2, btnY + 21, 12, vis === 'current' ? '#3d2108' : muted, 'center', true
      );
    }

    // Page number stamp & swipe hint
    text(`— 第 ${pageIdx + 1} / ${chapterLevels.length} 页 —`, width / 2, py + ph - 18, 10, muted, 'center', true);
  }

  function drawPagePeel(api, ch, chapterLevels, topPage, underPage, progress, frontier, now) {
    const { ctx } = api;
    const px = 28;
    const py = 62;
    const pw = 304;
    const ph = 526;
    const p = Math.max(0, Math.min(1, progress));

    // 1. Underneath page rendered 1:1 with zero distortion
    renderBookPageContent(api, ch, chapterLevels, underPage, frontier, now, false);

    // 2. Top page clipped cleanly at splitX — 1:1 original proportions, zero squashing!
    const splitX = px + pw * (1 - p);
    const remainW = Math.max(0, splitX - px);
    if (remainW > 0.5) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, remainW, ph);
      ctx.clip();
      renderBookPageContent(api, ch, chapterLevels, topPage, frontier, now, false);
      ctx.restore();
    }

    // 3. Realistic paper curl strip & soft cast shadow along the peel edge
    const arc = Math.sin(p * Math.PI);
    if (arc > 0.015) {
      const curlW = Math.min(42, 6 + arc * 44);
      const shadowW = Math.min(44, 8 + arc * 40);

      // Soft cast shadow falling onto the revealed underneath page (right of splitX)
      const shadowStart = Math.max(px, splitX - 2);
      const shadowEnd = Math.min(px + pw, splitX + shadowW);
      if (shadowEnd > shadowStart) {
        const shadowGrad = ctx.createLinearGradient(shadowStart, 0, shadowEnd, 0);
        shadowGrad.addColorStop(0, `rgba(42, 26, 10, ${0.34 * arc})`);
        shadowGrad.addColorStop(0.45, `rgba(42, 26, 10, ${0.14 * arc})`);
        shadowGrad.addColorStop(1, 'rgba(42, 26, 10, 0)');
        ctx.fillStyle = shadowGrad;
        ctx.fillRect(shadowStart, py, shadowEnd - shadowStart, ph);
      }

      // Curled parchment underside catching warm highlight (left of splitX)
      const curlLeft = Math.max(px, splitX - curlW);
      const actualCurlW = splitX - curlLeft;
      if (actualCurlW > 1) {
        // Subtle crease shadow just left of the curl on the top page
        const creaseLeft = Math.max(px, curlLeft - 8);
        if (curlLeft > creaseLeft) {
          const creaseGrad = ctx.createLinearGradient(creaseLeft, 0, curlLeft, 0);
          creaseGrad.addColorStop(0, 'rgba(72, 48, 20, 0)');
          creaseGrad.addColorStop(1, `rgba(72, 48, 20, ${0.22 * arc})`);
          ctx.fillStyle = creaseGrad;
          ctx.fillRect(creaseLeft, py, curlLeft - creaseLeft, ph);
        }

        // Cylindrical paper-back gradient simulating lifted parchment
        const curlGrad = ctx.createLinearGradient(curlLeft, 0, splitX, 0);
        curlGrad.addColorStop(0, '#c8ae82');
        curlGrad.addColorStop(0.28, '#f7ebd4');
        curlGrad.addColorStop(0.62, '#fffcf2');
        curlGrad.addColorStop(0.88, '#e8d4b0');
        curlGrad.addColorStop(1, '#b69562');
        ctx.fillStyle = curlGrad;
        ctx.fillRect(curlLeft, py, actualCurlW, ph);

        // Crisp paper edge highlight & border
        ctx.strokeStyle = 'rgba(138, 102, 54, 0.72)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(curlLeft + 0.5, py);
        ctx.lineTo(curlLeft + 0.5, py + ph);
        ctx.moveTo(splitX - 0.5, py);
        ctx.lineTo(splitX - 0.5, py + ph);
        ctx.stroke();
      }
    }
  }

  function drawBookScreen(api, now) {
    const { width, panel, text, button, levels, completed, uiState, actions } = api;
    const ch = CHAPTERS.find((c) => c.id === uiState.bookChapterId) || CHAPTERS[0];
    const chapterLevels = getChapterLevels(levels, ch.id);
    if (!chapterLevels.length) return;

    // 优先结算已到期的翻页动画，确保翻页最后一帧直接切换为最新页的交互态并注册“开始挑战/上一页/下一页”全部按钮热区
    if (uiState.bookFlip && (now - uiState.bookFlip.start) >= Math.max(1, uiState.bookFlip.duration)) {
      uiState.bookPage = uiState.bookFlip.finalPage;
      uiState.bookFlip = null;
    }

    const frontier = getChapterFrontier(chapterLevels, completed);
    const totalPages = chapterLevels.length;
    const currentPage = Math.max(0, Math.min(totalPages - 1, uiState.bookPage));

    // Top bar
    panel(10, 6, 340, 38, 'rgba(255, 250, 238, 0.94)', '#d8ae74', 1.5);
    button('← 书架', 16, 11, 66, 28, actions.openChapters, { bypassGuide: true });
    text(`第 ${ch.id} 章 · ${ch.title}`, width / 2 + 4, 25, 14.5, '#7d440d', 'center', true);
    const targetFrontierPage = Math.min(totalPages - 1, frontier);
    if (currentPage !== targetFrontierPage) {
      button('当前关', 284, 11, 58, 28, () => actions.flipToPage(targetFrontierPage), { selected: true, bypassGuide: true });
    } else {
      text(`${Math.min(frontier, totalPages)}/${totalPages}`, 338, 25, 11.5, '#8c5112', 'right', true);
    }

    // Hardcover book shell behind pages (adds real storybook thickness & spine)
    panel(14, 52, 332, 546, ch.cover, '#2c190c', 2);
    panel(14, 52, 16, 546, ch.spine, '#221309', 1);
    // Stacked paper edge layers on right & bottom
    panel(24, 57, 316, 536, '#efe2c8', '#c9b08a', 1);
    panel(26, 59, 310, 532, '#f7eedb', '#d4bc96', 1);

    // Interactive drag peel OR animated peel completion
    const dragPeel = uiState.bookDrag && uiState.bookDrag.active ? uiState.bookDrag : null;
    const flip = uiState.bookFlip;
    if (dragPeel) {
      drawPagePeel(api, ch, chapterLevels, dragPeel.topPage, dragPeel.underPage, dragPeel.progress, frontier, now);
    } else if (flip) {
      const rawT = Math.min(1, (now - flip.start) / Math.max(1, flip.duration));
      // Smooth easeOutCubic for crisp, responsive page settle
      const ease = 1 - Math.pow(1 - rawT, 3);
      const progress = flip.fromProgress + (flip.toProgress - flip.fromProgress) * ease;
      drawPagePeel(api, ch, chapterLevels, flip.topPage, flip.underPage, progress, frontier, now);
    } else {
      renderBookPageContent(api, ch, chapterLevels, currentPage, frontier, now, true);
    }

    // Bottom navigation controls: Previous / Page Indicator / Next
    const canPrev = currentPage > 0;
    const canNext = currentPage < totalPages - 1;
    button('◀ 上一页', 14, 610, 96, 36, () => actions.flipPage(-1), { disabled: !canPrev, bypassGuide: true });
    button('下一页 ▶', 250, 610, 96, 36, () => actions.flipPage(1), { disabled: !canNext, bypassGuide: true });

    panel(118, 612, 124, 32, 'rgba(255, 250, 238, 0.94)', '#cfa26b', 1.2);
    text(`第 ${currentPage + 1} / ${totalPages} 页`, width / 2, 628, 12, '#7d440d', 'center', true);

    text('左右拖动书页揭开翻阅，或点击按钮切换', width / 2, 662, 10, '#7c624d', 'center');
  }

  function lerpColor(c1, c2, t) {
    const k = Math.max(0, Math.min(1, t));
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
    return `rgb(${r},${g},${b})`;
  }

  function drawFinaleScreen(api, now) {
    const { ctx, width, height, panel, text, button, sprite, paintCrown, paintArcher, drawArcherFast, paintPrincess, levels, completed, uiState, actions, ink, muted } = api;
    const elapsed = Math.max(0, now - (uiState.finaleStart || now));
    const dawn = Math.min(1, elapsed / 2000);
    const easeDawn = 1 - Math.pow(1 - dawn, 3);

    // 1. Animated Night-to-Golden-Dawn Sky Backdrop
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 350);
    skyGrad.addColorStop(0, lerpColor([26, 26, 72], [96, 186, 245], easeDawn));
    skyGrad.addColorStop(0.55, lerpColor([58, 42, 108], [255, 206, 146], easeDawn));
    skyGrad.addColorStop(1, lerpColor([92, 58, 128], [255, 242, 198], easeDawn));
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, 360);

    // Twinkling stars fading softly as dawn breaks
    const starAlpha = Math.max(0.18, 1 - easeDawn * 0.78);
    ctx.save();
    for (let i = 0; i < 24; i++) {
      const sx = (i * 53 + 17) % (width - 20) + 10;
      const sy = (i * 29 + 14) % 150 + 12;
      const blink = 0.45 + 0.55 * Math.sin(now / 260 + i * 1.3);
      ctx.globalAlpha = starAlpha * blink;
      ctx.fillStyle = '#fff9d6';
      ctx.fillRect(sx, sy, i % 3 === 0 ? 3 : 2, i % 3 === 0 ? 3 : 2);
    }
    ctx.restore();

    // Rising golden dawn sun & gentle rotating light rays
    const sunY = 232 - easeDawn * 96;
    ctx.save();
    ctx.translate(width / 2, sunY);
    const rayCount = 12;
    ctx.rotate(now / 7000);
    for (let i = 0; i < rayCount; i++) {
      ctx.rotate((Math.PI * 2) / rayCount);
      ctx.fillStyle = `rgba(255, 238, 168, ${0.14 * easeDawn})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-14, -190);
      ctx.lineTo(14, -190);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(255, 244, 186, 0.35)';
    ctx.beginPath();
    ctx.arc(width / 2, sunY, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe27a';
    ctx.beginPath();
    ctx.arc(width / 2, sunY, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbe0';
    ctx.beginPath();
    ctx.arc(width / 2, sunY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Celebratory Pixel Fireworks (after 1.4s, continuous loop)
    if (elapsed > 1400) {
      const bursts = [
        { cx: 74, cy: 88, period: 2200, offset: 0, color: '#ff8da6', core: '#fff2a8' },
        { cx: 286, cy: 96, period: 2400, offset: 700, color: '#8ae8ff', core: '#ffffff' },
        { cx: 180, cy: 66, period: 2600, offset: 1400, color: '#ffe066', core: '#fffbe6' },
        { cx: 118, cy: 132, period: 2100, offset: 1100, color: '#c7a4ff', core: '#ffe9f8' }
      ];
      ctx.save();
      bursts.forEach((b) => {
        const localT = ((elapsed - 1400 + b.offset) % b.period) / b.period;
        if (localT < 0.72) {
          const p = localT / 0.72;
          const easeP = 1 - Math.pow(1 - p, 2);
          const alpha = p > 0.65 ? (1 - p) / 0.35 : 1;
          ctx.globalAlpha = Math.max(0, alpha);
          const rays = 10;
          for (let r = 0; r < rays; r++) {
            const ang = (r * Math.PI * 2) / rays + (b.offset * 0.01);
            const dist = 6 + easeP * 38;
            const fx = b.cx + Math.cos(ang) * dist;
            const fy = b.cy + Math.sin(ang) * dist + p * p * 14;
            ctx.fillStyle = r % 2 === 0 ? b.color : b.core;
            ctx.fillRect(fx - 2, fy - 2, 4, 4);
          }
        }
      });
      ctx.restore();
    }

    // 3. Starlight Kingdom Castle Silhouette + Sunlit Meadow Stage
    const castleColor = lerpColor([46, 38, 86], [238, 224, 206], easeDawn);
    const roofColor = lerpColor([72, 54, 118], [94, 148, 214], easeDawn);
    // Side towers & central keep
    panel(88, 178, 34, 86, castleColor, '#8f7b66', 1);
    panel(238, 178, 34, 86, castleColor, '#8f7b66', 1);
    panel(126, 152, 108, 112, castleColor, '#8f7b66', 1.2);
    // Pointed fairy-tale roofs
    const drawRoof = (rx, ry, rw, rh) => {
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(rx - 4, ry);
      ctx.lineTo(rx + rw / 2, ry - rh);
      ctx.lineTo(rx + rw + 4, ry);
      ctx.closePath();
      ctx.fill();
    };
    drawRoof(88, 178, 34, 28);
    drawRoof(238, 178, 34, 28);
    drawRoof(142, 152, 76, 40);
    // Golden castle gate & glowing windows
    panel(164, 214, 32, 48, '#ffd47a', '#9c621b', 1.5);
    panel(144, 176, 14, 18, '#fff2b0', '#9c7d52');
    panel(202, 176, 14, 18, '#fff2b0', '#9c7d52');

    // Rolling meadow hills & flower field
    panel(0, 248, width, 112, '#6cc273');
    panel(0, 294, width, 66, '#5cb565');
    const flowers = ['#ff90ad', '#ffe066', '#ffffff', '#9ce3ff', '#ffb076'];
    for (let i = 0; i < 22; i++) {
      const fx = (i * 41 + 12) % 344 + 8;
      const fy = 264 + (i * 19) % 82;
      ctx.fillStyle = flowers[i % flowers.length];
      ctx.fillRect(fx, fy, 3, 3);
    }

    // 4. Five Rescued Princesses + Hero Archer Gathering Choreography
    const gather = Math.max(0, Math.min(1, (elapsed - 850) / 1300));
    const easeG = 1 - Math.pow(1 - gather, 3);
    const fivePrincesses = [
      { name: '艾琳', dress: '#6ec47f', targetX: 46, targetY: 278, startX: -30, idx: 0, ch: 1 },
      { name: '赛琳', dress: '#6db5e8', targetX: 108, targetY: 268, startX: -20, idx: 1, ch: 2 },
      { name: '维多利亚', dress: '#b88ae6', targetX: 180, targetY: 262, startX: 180, idx: 4, ch: 5 },
      { name: '莎拉', dress: '#f2b866', targetX: 252, targetY: 268, startX: 380, idx: 2, ch: 3 },
      { name: '芙蕾', dress: '#8ad8f0', targetX: 314, targetY: 278, startX: 390, idx: 3, ch: 4 }
    ];

    fivePrincesses.forEach((p, i) => {
      const px = p.startX + (p.targetX - p.startX) * easeG;
      const hop = gather < 1
        ? -Math.abs(Math.sin(gather * Math.PI * 5 + i)) * 8
        : -Math.abs(Math.sin(now / 360 + i * 0.9)) * 4;
      const py = p.targetY + hop;
      const pImg = UIAssets ? UIAssets.getPrincess(p.ch) : null;
      if (UIAssets && pImg) {
        const spriteH = i === 2 ? 78 : 68;
        drawGroundShadow(ctx, px, p.targetY + 2, 18, 4.5, 0.24);
        UIAssets.drawContain(ctx, pImg, px, py + 2, spriteH, spriteH, { anchorBottom: true });
      } else {
        const pScale = i === 2 ? 1.65 : 1.48;
        if (!Theme || !Theme.drawStorybookPrincess(ctx, px, py - 24, pScale, { dress: p.dress }, p.idx)) {
          const pw = 30 * pScale;
          const ph = 34 * pScale;
          paintPrincess(sprite(px - pw / 2, py - ph - 4, pScale), { dress: p.dress }, p.idx);
        }
      }
    });

    // Hero Chibi Archer standing proudly in front center beneath floating golden crown
    const heroHop = -Math.abs(Math.sin(now / 300)) * 3.5;
    if (typeof drawArcherFast === 'function') {
      drawArcherFast(ctx, width / 2 - 26, 286 + heroHop, 16 * 3.3, 'W', 0, levels[0]);
    } else {
      paintArcher(sprite(width / 2 - 26, 286 + heroHop, 3.3), 'W', 0, levels[0]);
    }
    const crownBob = Math.sin(now / 260) * 3;
    if (Theme) {
      Theme.drawStorybookCrown(ctx, width / 2, 184 + crownBob, 1.35);
    } else {
      paintCrown(sprite(width / 2 - 14, 174 + crownBob, 1.8));
    }

    // Rotating thank-you toast from the 5 princesses
    if (elapsed > 2000) {
      const cheers = [
        '晨露公主：晨露林地又响起了鸟鸣！',
        '潮汐公主：雾海放晴啦，谢谢你骑士！',
        '日曜公主：琥珀沙海永远铭记你的箭术！',
        '霜雪公主：霜火雪峰为你点亮极光！',
        '星辉公主：欢迎凯旋，星辉王国的英雄！'
      ];
      const cheerIdx = Math.floor((elapsed - 2000) / 2600) % cheers.length;
      panel(44, 24, 272, 26, 'rgba(255, 250, 238, 0.94)', '#d99a38', 1.5);
      text(cheers[cheerIdx], width / 2, 37, 11, '#7d440d', 'center', true, 256);
    }

    // 5. Golden Fairy-Tale Epilogue Scroll & Victory Certificate
    const scrollAlpha = Math.max(0, Math.min(1, (elapsed - 1900) / 750));
    panel(0, 356, width, height - 356, '#f7efd9');
    panel(0, 356, width, 4, '#c79b63');

    ctx.save();
    ctx.globalAlpha = scrollAlpha;
    const mx = 16;
    const my = 368;
    const mw = 328;
    const mh = 304;
    if (Theme) {
      Theme.drawPaperCard(ctx, mx, my, mw, mh, { radius: 18, border: '#d99a38', lineWidth: 2.4, stitched: true, shadowDy: 6 });
      Theme.drawRibbonBanner(ctx, '星辉王国 · 破晓凯旋', width / 2, my + 22, 224, 30);
    } else {
      panel(mx, my, mw, mh, '#fffaf0', '#d99a38', 2.5);
      panel(mx + 6, my + 6, mw - 12, mh - 12, null, '#ecd3a4', 1);
      text('★ 星辉王国 · 破晓凯旋 ★', width / 2, my + 28, 18, '#a6570c', 'center', true);
    }
    panel(mx + 22, my + 46, mw - 44, 24, '#ffefc8', '#d9a44b', 1);
    text(`全旅途通关 ${completed.size} / ${levels.length} 关 · 收藏图鉴 ${completed.size} 项`, width / 2, my + 58, 10.5, '#6e3f0d', 'center', true);

    panel(mx + 16, my + 78, mw - 32, 134, '#f7ebd5', '#d9bd92', 1.2);
    const epilogueLines = [
      '跨越晨露林地、雾海群岛、琥珀沙海、',
      '霜火雪峰与暗夜王城，你以百战之弓击溃了',
      '深渊魔王，成功救出了全部五位公主！',
      '星辉皇冠重归王城穹顶，阳光洒满大地。',
      '这本收录风景、美食、伙伴与奇遇的童话书，',
      '将永远传唱勇敢弓骑士的名字！'
    ];
    epilogueLines.forEach((line, li) => {
      const lineReveal = Math.max(0, Math.min(1, (elapsed - 2200 - li * 260) / 360));
      ctx.save();
      ctx.globalAlpha = scrollAlpha * lineReveal;
      text(line, width / 2, my + 95 + li * 20, 11.2, ink, 'center', li === 5, mw - 44);
      ctx.restore();
    });
    ctx.restore();

    if (scrollAlpha >= 0.45) {
      button('查看完整图鉴', mx + 16, my + 224, (mw - 42) / 2, 34, actions.openCodex, { selected: true, bypassGuide: true });
      button('分享凯旋喜悦', mx + 26 + (mw - 42) / 2, my + 224, (mw - 42) / 2, 34, actions.shareCurrent, { bypassGuide: true });
      button('重播动画', mx + 16, my + 264, (mw - 42) / 2, 30, actions.replayFinale, { bypassGuide: true });
      button('返回首页', mx + 26 + (mw - 42) / 2, my + 264, (mw - 42) / 2, 30, actions.openHome, { bypassGuide: true });
    } else {
      text('破晓降临，正在展开凯旋画卷…', width / 2, my + 250, 11, muted, 'center');
    }
  }

  const bookUI = {
    CHAPTERS,
    COMPLIANCE_INFO,
    HOME_GAME_CLUB_LAYOUT,
    GAME_CLUB_LAYOUTS,
    drawGameClubFallbackIcon,
    drawGameClubActionButton,
    loadSettings,
    saveSettings,
    getChapterLevels,
    isChapterUnlocked,
    getChapterFrontier,
    getActiveHomeChapter,
    pageVisibility,
    drawHome,
    drawAgeNoticeModal,
    drawPrivacyModal,
    drawSettingsModal,
    drawPauseModal,
    drawChapterShelf,
    drawBookScreen,
    drawFinaleScreen
  };

  if (typeof module === 'object' && module.exports) module.exports = bookUI;
  else if (typeof window !== 'undefined') window.BookUI = bookUI;
}());
