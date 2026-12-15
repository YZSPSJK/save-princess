(function () {
  'use strict';

  // 方案 A：手工纸雕绘本 × 温润珐琅拼豆风（Papercraft Storybook & Enamel Mosaic）统一视觉引擎
  const isModule = typeof module === 'object' && module.exports;
  const UIAssets = isModule ? require('./ui-assets.js') : (typeof window !== 'undefined' ? window.UIAssets : null);
  const backdropCache = {};

  function createOffscreen(w, h) {
    if (typeof wx !== 'undefined' && typeof wx.createCanvas === 'function') {
      try {
        const c = wx.createCanvas();
        if (c && typeof c.getContext === 'function') {
          c.width = w;
          c.height = h;
          const cctx = c.getContext('2d');
          if (cctx && typeof cctx.fillRect === 'function') return { canvas: c, ctx: cctx };
        }
      } catch (_) {}
    }
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const cctx = c.getContext('2d');
        if (cctx) return { canvas: c, ctx: cctx };
      } catch (_) {}
    }
    return null;
  }

  function clearThemeCaches() {
    Object.keys(backdropCache).forEach((k) => delete backdropCache[k]);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    if (w <= 0 || h <= 0) return;
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    if (rad <= 0.4 || typeof ctx.quadraticCurveTo !== 'function') {
      ctx.rect(x, y, w, h);
      return;
    }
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

  function fillRound(ctx, x, y, w, h, r, fillStyle) {
    ctx.fillStyle = fillStyle;
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fill();
  }

  function strokeRound(ctx, x, y, w, h, r, strokeStyle, lineWidth = 1.5) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    roundRectPath(ctx, x, y, w, h, r);
    ctx.stroke();
  }

  // 圆润外描边手游质感艺术字
  function drawStyledText(ctx, label, x, y, size, fill = '#3d2510', opts = {}) {
    const {
      align = 'center',
      bold = true,
      maxWidth = 340,
      stroke = null,
      strokeWidth = 3,
      shadowColor = null,
      shadowDy = 1.4
    } = opts;
    ctx.save();
    ctx.font = `${bold ? 'bold ' : ''}${size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (shadowColor) {
      ctx.fillStyle = shadowColor;
      ctx.fillText(label, x, y + shadowDy, maxWidth);
    }
    if (stroke && typeof ctx.strokeText === 'function') {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(label, x, y, maxWidth);
    }
    ctx.fillStyle = fill;
    ctx.fillText(label, x, y, maxWidth);
    ctx.restore();
  }

  // 手工车缝线圆角羊皮纸卡片（零 shadowBlur 高性能分层投影）
  function drawPaperCard(ctx, x, y, w, h, opts = {}) {
    const r = opts.radius !== undefined ? opts.radius : Math.min(14, Math.max(6, Math.min(w, h) * 0.24));
    const shadowAlpha = opts.shadowAlpha !== undefined ? opts.shadowAlpha : 0.14;
    const shadowDy = opts.shadowDy !== undefined ? opts.shadowDy : 3;

    if (opts.fill !== null) {
      if (shadowAlpha > 0 && h >= 18) {
        fillRound(ctx, x + 0.5, y + shadowDy, w, h, r, `rgba(48, 28, 10, ${shadowAlpha})`);
      }
      let fillStyle = opts.fill || '#fffbf2';
      if (!opts.fill && h >= 32 && typeof ctx.createLinearGradient === 'function') {
        const grd = ctx.createLinearGradient(x, y, x, y + h);
        grd.addColorStop(0, opts.bgTop || '#fffdf8');
        grd.addColorStop(1, opts.bgBot || '#f6ead2');
        fillStyle = grd;
      }
      fillRound(ctx, x, y, w, h, r, fillStyle);
    }

    if (opts.border !== null) {
      strokeRound(ctx, x, y, w, h, r, opts.border || '#cfa063', opts.lineWidth || 1.6);
    }

    if (opts.stitched && w >= 90 && h >= 44 && typeof ctx.setLineDash === 'function') {
      ctx.save();
      ctx.setLineDash([4, 3]);
      strokeRound(ctx, x + 5, y + 5, w - 10, h - 10, Math.max(4, r - 4), 'rgba(184, 134, 72, 0.42)', 1);
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // 燕尾烫金丝带标题横幅
  function drawRibbonBanner(ctx, title, cx, cy, w = 204, h = 32) {
    ctx.save();
    const halfW = w / 2;
    const halfH = h / 2;
    // Left & right swallowtail folds
    ctx.fillStyle = '#bd6816';
    if (typeof ctx.beginPath === 'function') {
      ctx.beginPath();
      ctx.moveTo(cx - halfW - 15, cy - halfH + 5);
      ctx.lineTo(cx - halfW + 5, cy - halfH + 5);
      ctx.lineTo(cx - halfW + 5, cy + halfH + 3);
      ctx.lineTo(cx - halfW - 15, cy + halfH + 3);
      ctx.lineTo(cx - halfW - 7, cy + 4);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + halfW + 15, cy - halfH + 5);
      ctx.lineTo(cx + halfW - 5, cy - halfH + 5);
      ctx.lineTo(cx + halfW - 5, cy + halfH + 3);
      ctx.lineTo(cx + halfW + 15, cy + halfH + 3);
      ctx.lineTo(cx + halfW + 7, cy + 4);
      ctx.closePath();
      ctx.fill();
    }

    // Soft drop shadow
    fillRound(ctx, cx - halfW, cy - halfH + 3, w, h, 9, 'rgba(54, 26, 6, 0.24)');

    // Warm golden gradient ribbon body
    let ribFill = '#f5ad38';
    if (typeof ctx.createLinearGradient === 'function') {
      const rg = ctx.createLinearGradient(cx, cy - halfH, cx, cy + halfH);
      rg.addColorStop(0, '#ffe27d');
      rg.addColorStop(0.55, '#f5ab35');
      rg.addColorStop(1, '#de861c');
      ribFill = rg;
    }
    fillRound(ctx, cx - halfW, cy - halfH, w, h, 9, ribFill);
    strokeRound(ctx, cx - halfW, cy - halfH, w, h, 9, '#8c4709', 1.8);

    // Top inner sheen
    fillRound(ctx, cx - halfW + 4, cy - halfH + 2.5, w - 8, h * 0.36, 5, 'rgba(255, 255, 255, 0.36)');
    ctx.restore();

    drawStyledText(ctx, title, cx, cy + 0.5, Math.min(21, Math.round(h * 0.64)), '#fffdf6', {
      stroke: '#5e2c05',
      strokeWidth: 3.8,
      shadowColor: 'rgba(42, 18, 2, 0.35)',
      shadowDy: 1.5,
      maxWidth: w - 16
    });
  }

  // 温润立体压感按钮（带 3D 底唇、顶部月牙高光、按压真实下沉回弹）
  function drawTactileButton(ctx, label, x, y, w, h, opts = {}) {
    const {
      selected = false,
      disabled = false,
      pressed = false,
      variant = 'default', // 'default' | 'green' | 'danger'
      fontSize = 12.5
    } = opts;

    const r = Math.min(12, h * 0.38);
    if (disabled) {
      fillRound(ctx, x, y + 1.5, w, h - 1.5, r, '#cbbba4');
      fillRound(ctx, x, y, w, h - 2, r, '#efe6d5');
      strokeRound(ctx, x, y, w, h - 2, r, '#c9b79c', 1.2);
      drawStyledText(ctx, label, x + w / 2, y + (h - 2) / 2 + 0.5, fontSize, '#a38e76', {
        maxWidth: w - 10
      });
      return;
    }

    const pressOffset = pressed ? 2.2 : 0;
    const capH = Math.max(14, h - 3.2);
    const lipY = y + 3.2;

    let lipColor = '#b38550';
    let topCol = '#fffdf8';
    let botCol = '#f2dfc0';
    let borderCol = '#b5844e';
    let textCol = '#472a10';
    let textStroke = null;

    if (selected || variant === 'primary') {
      lipColor = '#ad590e';
      topCol = '#ffdc6b';
      botCol = '#f09728';
      borderCol = '#964b09';
      textCol = '#fffef7';
      textStroke = '#753604';
    } else if (variant === 'green') {
      lipColor = '#267547';
      topCol = '#78e39a';
      botCol = '#3cab65';
      borderCol = '#21693e';
      textCol = '#fffef7';
      textStroke = '#1b5733';
    } else if (variant === 'danger') {
      lipColor = '#9e2f44';
      topCol = '#ff94a6';
      botCol = '#e3566f';
      borderCol = '#8c2438';
      textCol = '#fffef7';
      textStroke = '#6e1929';
    }

    // Soft ground shadow beneath button
    if (!pressed) {
      fillRound(ctx, x + 0.5, lipY + 1.5, w, capH, r, 'rgba(48, 28, 10, 0.16)');
    }
    // 3D Bottom Lip
    fillRound(ctx, x, lipY, w, capH, r, lipColor);

    // Main Cap
    let capFill = topCol;
    if (typeof ctx.createLinearGradient === 'function') {
      const cg = ctx.createLinearGradient(x, y + pressOffset, x, y + pressOffset + capH);
      cg.addColorStop(0, topCol);
      cg.addColorStop(1, botCol);
      capFill = cg;
    }
    fillRound(ctx, x, y + pressOffset, w, capH, r, capFill);
    strokeRound(ctx, x, y + pressOffset, w, capH, r, borderCol, 1.5);

    // Glossy top crescent sheen
    fillRound(
      ctx,
      x + 3,
      y + pressOffset + 2,
      Math.max(4, w - 6),
      Math.max(3, capH * 0.38),
      Math.max(3, r - 2.5),
      selected ? 'rgba(255, 255, 255, 0.42)' : 'rgba(255, 255, 255, 0.55)'
    );

    drawStyledText(ctx, label, x + w / 2, y + pressOffset + capH / 2 + 0.5, fontSize, textCol, {
      stroke: textStroke,
      strokeWidth: 2.8,
      maxWidth: w - 10
    });
  }

  // 温润釉面珐琅块 / 立体拼豆渲染器（根据格子尺寸自适应高精度/高速 LOD）
  function drawCellModifiers(ctx, px, py, step, cell) {
    if (!cell) return;

    if (cell.vine) {
      const vineImg = UIAssets ? UIAssets.get('fxVine') : null;
      if (vineImg && typeof ctx.drawImage === 'function') {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(vineImg, px - 0.6, py - 0.6, step + 1.2, step + 1.2);
        ctx.restore();
      } else {
        ctx.save();
        ctx.strokeStyle = '#1f783b';
        ctx.lineWidth = Math.max(1.6, step * 0.18);
        ctx.beginPath();
        ctx.moveTo(px + 1.2, py + step - 1.5);
        if (typeof ctx.quadraticCurveTo === 'function') {
          ctx.quadraticCurveTo(px + step * 0.46, py + step * 0.32, px + step - 1.2, py + 1.2);
        } else {
          ctx.lineTo(px + step - 1.2, py + 1.2);
        }
        ctx.stroke();
        ctx.fillStyle = '#7ef286';
        if (typeof ctx.ellipse === 'function' && step >= 10) {
          ctx.beginPath();
          ctx.ellipse(px + step * 0.34, py + step * 0.36, step * 0.18, step * 0.11, -0.6, 0, Math.PI * 2);
          ctx.ellipse(px + step * 0.68, py + step * 0.64, step * 0.18, step * 0.11, 0.6, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(px + step * 0.22, py + step * 0.22, Math.max(2, step * 0.24), Math.max(2, step * 0.24));
          ctx.fillRect(px + step * 0.58, py + step * 0.58, Math.max(2, step * 0.24), Math.max(2, step * 0.24));
        }
        ctx.restore();
      }
    }

    if (cell.frozen) {
      const iceImg = UIAssets ? UIAssets.get('fxIce') : null;
      if (iceImg && typeof ctx.drawImage === 'function') {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(iceImg, px - 0.5, py - 0.5, step + 1.0, step + 1.0);
        ctx.restore();
      } else {
        const r = step >= 10 ? 2.5 : 0;
        fillRound(ctx, px + 0.4, py + 0.4, step - 0.8, step - 0.8, r, 'rgba(180, 238, 255, 0.62)');
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px + 1.5, py + step - 2);
        ctx.lineTo(px + step - 2, py + 1.5);
        ctx.stroke();
      }
    }

    if (cell.shield) {
      const dir = cell.shield;
      const shieldImg = UIAssets ? UIAssets.get('fxShield') : null;
      if (shieldImg && typeof ctx.drawImage === 'function') {
        // fx_shield_u.png 默认为开口朝下（S），按开口方向旋转 0/90/180/270°
        const rotMap = { S: 0, W: Math.PI / 2, N: Math.PI, E: -Math.PI / 2 };
        const angle = rotMap[dir] || 0;
        ctx.save();
        ctx.translate(px + step / 2, py + step / 2);
        if (angle) ctx.rotate(angle);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(shieldImg, -step / 2 - 0.4, -step / 2 - 0.4, step + 0.8, step + 0.8);
        ctx.restore();
      } else {
        const thick = Math.max(1.8, step * 0.23);
        ctx.fillStyle = '#ffd966';
        if (dir !== 'N') ctx.fillRect(px + 0.4, py + 0.4, step - 0.8, thick);
        if (dir !== 'S') ctx.fillRect(px + 0.4, py + step - 0.4 - thick, step - 0.8, thick);
        if (dir !== 'W') ctx.fillRect(px + 0.4, py + 0.4, thick, step - 0.8);
        if (dir !== 'E') ctx.fillRect(px + step - 0.4 - thick, py + 0.4, thick, step - 0.8);
      }
    }
  }

  function drawEnamelCell(ctx, px, py, step, tone, cell) {
    if (step >= 10) {
      const pad = 0.5;
      const x = px + pad;
      const y = py + pad;
      const s = step - pad * 2;
      const r = Math.max(2, s * 0.23);

      // 1. Ceramic dark base thickness
      fillRound(ctx, x, y + 1.15, s, s - 0.6, r, tone.dark);
      // 2. Main glaze cap
      fillRound(ctx, x, y, s, s - 1.25, r, tone.main);
      // 3. Soft upper glaze rim
      fillRound(ctx, x + 1, y + 0.85, s - 2, (s - 2) * 0.36, r * 0.65, tone.light);
      // 4. Specular highlight dot
      if (typeof ctx.arc === 'function') {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.76)';
        ctx.beginPath();
        ctx.arc(x + s * 0.27, y + s * 0.26, Math.max(0.85, s * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Fast micro-bevel enamel LOD for dense 32x32 boards (~7.8px per cell)
      const s = step - 0.55;
      ctx.fillStyle = tone.dark;
      ctx.fillRect(px + 0.3, py + 0.9, s, s - 0.4);
      ctx.fillStyle = tone.main;
      ctx.fillRect(px + 0.3, py + 0.2, s, s - 0.85);
      ctx.fillStyle = tone.light;
      ctx.fillRect(px + 0.9, py + 0.65, Math.max(1.5, s - 1.2), Math.max(1.3, s * 0.28));
    }

    drawCellModifiers(ctx, px, py, step, cell);
  }

  // 哑光低饱和地形背景砖：比主体亮釉方块更平、去高光点，带柔和砖缝与微斜纹，视觉退后半层以衬托原色立体主体
  function drawMatteBgCell(ctx, px, py, step, tone, cell) {
    if (step >= 10) {
      const pad = 0.45;
      const x = px + pad;
      const y = py + pad;
      const s = step - pad * 2;
      const r = Math.max(1.4, s * 0.13);

      // 1. 微薄砖缝底边（比立体主体平缓）
      fillRound(ctx, x, y + 0.5, s, s - 0.4, r, tone.dark);
      // 2. 哑光砖面主体
      fillRound(ctx, x, y, s, s - 0.65, r, tone.main);
      // 3. 柔和微内嵌纹理线（不刺眼、无白色高光点）
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + 1.4);
      ctx.lineTo(x + s - 2, y + 1.4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.10)';
      ctx.beginPath();
      ctx.moveTo(x + 2.4, y + s - 2.6);
      ctx.lineTo(x + s - 2.4, y + 2.4);
      ctx.stroke();
      ctx.restore();
    } else {
      const s = step - 0.45;
      ctx.fillStyle = tone.dark;
      ctx.fillRect(px + 0.25, py + 0.5, s, s - 0.25);
      ctx.fillStyle = tone.main;
      ctx.fillRect(px + 0.25, py + 0.2, s, s - 0.55);
    }

    drawCellModifiers(ctx, px, py, step, cell);
  }

  // 绘本级圆润皇冠徽章
  function drawStorybookCrown(ctx, cx, cy, scale = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Base cushion shadow
    if (typeof ctx.ellipse === 'function') {
      ctx.fillStyle = 'rgba(92, 48, 8, 0.18)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 13, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    let goldFill = '#ffd859';
    if (typeof ctx.createLinearGradient === 'function') {
      const g = ctx.createLinearGradient(0, -10, 0, 8);
      g.addColorStop(0, '#fff099');
      g.addColorStop(0.55, '#ffd24c');
      g.addColorStop(1, '#e0931f');
      goldFill = g;
    }
    ctx.fillStyle = goldFill;
    ctx.strokeStyle = '#8c4a08';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, 7);
    ctx.lineTo(-13, -5);
    ctx.lineTo(-5.5, 1);
    ctx.lineTo(0, -10);
    ctx.lineTo(5.5, 1);
    ctx.lineTo(13, -5);
    ctx.lineTo(11, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crown rim & center ruby gem
    fillRound(ctx, -11.5, 5, 23, 3.8, 1.8, '#f5b83d');
    strokeRound(ctx, -11.5, 5, 23, 3.8, 1.8, '#8c4a08', 1.2);
    if (typeof ctx.arc === 'function') {
      ctx.fillStyle = '#ff5277';
      ctx.beginPath();
      ctx.arc(0, 1.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff5bd';
      ctx.beginPath();
      ctx.arc(-13, -6, 1.7, 0, Math.PI * 2);
      ctx.arc(0, -11, 2, 0, Math.PI * 2);
      ctx.arc(13, -6, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 绘本手绘感 Q 版五位公主（柔和曲线发丝、渐变蓬松礼裙、灵动大眼睛与皇冠）
  const PRINCESS_STYLES = [
    { hair: '#733a44', hairLight: '#96505c', dressTop: '#82e69b', dressBot: '#3ba160', stroke: '#23663b', gem: '#ff5c82' },
    { hair: '#384678', hairLight: '#5266a8', dressTop: '#8cd4ff', dressBot: '#3e88c7', stroke: '#235585', gem: '#6ef2ff' },
    { hair: '#6e3d2e', hairLight: '#965742', dressTop: '#ffd678', dressBot: '#d98829', stroke: '#854c0c', gem: '#ff6b4a' },
    { hair: '#4a5a85', hairLight: '#6e82b5', dressTop: '#b5eeff', dressBot: '#5ca7db', stroke: '#2e6894', gem: '#e0f7ff' },
    { hair: '#4f3268', hairLight: '#734b94', dressTop: '#d6a8ff', dressBot: '#8450bf', stroke: '#4c2678', gem: '#ffe066' }
  ];

  function drawStorybookPrincess(ctx, cx, cy, scale = 1, level = null, index = 0) {
    if (typeof ctx.arc !== 'function' || typeof ctx.quadraticCurveTo !== 'function') return false;
    const preset = PRINCESS_STYLES[Math.abs(index || 0) % PRINCESS_STYLES.length];
    const dressMain = (level && level.dress) ? level.dress : preset.dressTop;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Soft shadow ellipse
    if (typeof ctx.ellipse === 'function') {
      ctx.fillStyle = 'rgba(42, 30, 22, 0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 15.5, 11, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Back flowing hair curls
    ctx.fillStyle = preset.hair;
    ctx.beginPath();
    ctx.arc(0, -3, 9.5, 0, Math.PI * 2);
    ctx.arc(-7, 3.5, 5.5, 0, Math.PI * 2);
    ctx.arc(7, 3.5, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Puff sleeves
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(-5.8, 4.5, 2.8, 0, Math.PI * 2);
    ctx.arc(5.8, 4.5, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Flowing fairy-tale ballgown
    let gownFill = dressMain;
    if (typeof ctx.createLinearGradient === 'function') {
      const dg = ctx.createLinearGradient(0, 2, 0, 15.5);
      dg.addColorStop(0, dressMain);
      dg.addColorStop(1, preset.dressBot);
      gownFill = dg;
    }
    ctx.fillStyle = gownFill;
    ctx.strokeStyle = preset.stroke;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-4.5, 2.5);
    ctx.quadraticCurveTo(-11.5, 10.5, -10.5, 14.8);
    ctx.quadraticCurveTo(0, 17, 10.5, 14.8);
    ctx.quadraticCurveTo(11.5, 10.5, 4.5, 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cream center lace panel & golden ribbon sash
    ctx.fillStyle = 'rgba(255, 250, 236, 0.88)';
    ctx.beginPath();
    ctx.moveTo(-2.4, 3.5);
    ctx.lineTo(-4.4, 15.2);
    ctx.quadraticCurveTo(0, 16, 4.4, 15.2);
    ctx.lineTo(2.4, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd45c';
    ctx.fillRect(-4.6, 4.2, 9.2, 2);

    // Chibi face
    ctx.fillStyle = '#ffe1c4';
    ctx.beginPath();
    ctx.arc(0, -3.2, 6.8, 0, Math.PI * 2);
    ctx.fill();

    // Rosy cheeks
    ctx.fillStyle = 'rgba(255, 126, 148, 0.55)';
    ctx.beginPath();
    ctx.arc(-3.8, -1.6, 1.5, 0, Math.PI * 2);
    ctx.arc(3.8, -1.6, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Expressive eyes with white starlight glint
    ctx.fillStyle = '#331d2c';
    ctx.beginPath();
    ctx.arc(-2.5, -3.1, 1.25, 0, Math.PI * 2);
    ctx.arc(2.5, -3.1, 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-2.8, -3.6, 0.5, 0, Math.PI * 2);
    ctx.arc(2.2, -3.6, 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Sweet smile
    ctx.strokeStyle = '#a85258';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0, -2, 1.4, 0.2, Math.PI - 0.2);
    ctx.stroke();

    // Soft bangs
    ctx.fillStyle = preset.hairLight;
    ctx.beginPath();
    ctx.arc(0, -5.6, 6.9, Math.PI, 0);
    ctx.quadraticCurveTo(3, -4.5, 0, -6.8);
    ctx.quadraticCurveTo(-3, -4.5, -6.9, -5.6);
    ctx.closePath();
    ctx.fill();

    // Royal Tiara
    ctx.fillStyle = '#ffd95e';
    ctx.strokeStyle = '#8f4c08';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-4.8, -9.2);
    ctx.lineTo(-3.8, -13.5);
    ctx.lineTo(-1.2, -10.8);
    ctx.lineTo(0, -15);
    ctx.lineTo(1.2, -10.8);
    ctx.lineTo(3.8, -13.5);
    ctx.lineTo(4.8, -9.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = preset.gem;
    ctx.beginPath();
    ctx.arc(0, -11.2, 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    return true;
  }

  // ==========================================================================
  // 5-CHAPTER HANDCRAFTED PAPERCRAFT STORYBOOK BACKDROPS (OFF-SCREEN 2X BAKED)
  // ==========================================================================
  function paintPaperCloud(g, cx, cy, s, col = '#fffdf7', shadow = 'rgba(42, 86, 122, 0.12)') {
    g.save();
    g.fillStyle = shadow;
    g.beginPath();
    g.arc(cx, cy + 3, 15 * s, 0, Math.PI * 2);
    g.arc(cx + 14 * s, cy - 1 * s, 18 * s, 0, Math.PI * 2);
    g.arc(cx + 31 * s, cy + 4 * s, 13 * s, 0, Math.PI * 2);
    g.arc(cx - 12 * s, cy + 5 * s, 11 * s, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, 15 * s, 0, Math.PI * 2);
    g.arc(cx + 14 * s, cy - 4 * s, 18 * s, 0, Math.PI * 2);
    g.arc(cx + 31 * s, cy + 1 * s, 13 * s, 0, Math.PI * 2);
    g.arc(cx - 12 * s, cy + 2 * s, 11 * s, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function paintCurveHill(g, yStart, cp1x, cp1y, cp2x, cp2y, yEnd, topCol, botCol, rimCol = null) {
    const minY = Math.min(yStart, cp1y, cp2y, yEnd);
    const grd = g.createLinearGradient(0, minY, 0, 506);
    grd.addColorStop(0, topCol);
    grd.addColorStop(1, botCol);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, yStart);
    g.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, 360, yEnd);
    g.lineTo(360, 506);
    g.lineTo(0, 506);
    g.closePath();
    g.fill();

    if (rimCol) {
      g.strokeStyle = rimCol;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(0, yStart);
      g.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, 360, yEnd);
      g.stroke();
    }
  }

  function bakePaperBackdrop(g, chapter) {
    if (chapter === 2) {
      // Chapter 2: Mist Islands — Papercraft Ocean, Red-White Lighthouse & Shell Beach
      const sky = g.createLinearGradient(0, 0, 0, 400);
      sky.addColorStop(0, '#4caae3');
      sky.addColorStop(0.45, '#8dd4f7');
      sky.addColorStop(0.85, '#dff7fa');
      sky.addColorStop(1, '#fff8dc');
      g.fillStyle = sky;
      g.fillRect(0, 0, 360, 506);

      const sun = g.createRadialGradient(44, 96, 6, 44, 96, 92);
      sun.addColorStop(0, 'rgba(255, 253, 224, 0.95)');
      sun.addColorStop(0.32, 'rgba(255, 236, 156, 0.45)');
      sun.addColorStop(1, 'rgba(255, 236, 156, 0)');
      g.fillStyle = sun;
      g.fillRect(0, 0, 180, 200);

      paintPaperCloud(g, 298, 90, 0.9);
      paintPaperCloud(g, 32, 156, 0.75);

      // Distant papercraft island & lighthouse
      g.fillStyle = '#7ec4a8';
      g.beginPath();
      g.moveTo(246, 382);
      g.quadraticCurveTo(306, 336, 360, 372);
      g.lineTo(360, 410);
      g.lineTo(246, 410);
      g.closePath();
      g.fill();

      // Lighthouse tower + warm beacon
      g.fillStyle = '#fffdf7';
      g.beginPath();
      g.moveTo(305, 352); g.lineTo(308, 304); g.lineTo(318, 304); g.lineTo(321, 352);
      g.closePath(); g.fill();
      g.fillStyle = '#e86464';
      g.fillRect(307, 314, 12, 8);
      g.fillRect(306, 332, 14, 8);
      g.fillStyle = '#ffe478';
      g.fillRect(309, 297, 8, 7);
      g.fillStyle = '#475c78';
      g.beginPath(); g.moveTo(306, 297); g.lineTo(313, 289); g.lineTo(320, 297); g.closePath(); g.fill();

      // Layered papercraft ocean waves
      paintCurveHill(g, 378, 110, 366, 240, 390, 376, '#4cc2de', '#2f96ba', 'rgba(255,255,255,0.65)');
      paintCurveHill(g, 412, 130, 424, 250, 398, 414, '#6cd6eb', '#45afc9', 'rgba(255,255,255,0.75)');

      // Golden sandy beach
      paintCurveHill(g, 454, 150, 444, 240, 464, 454, '#fae0a5', '#e3ba72', '#fff4d2');
      const shells = ['#fff8e8', '#ff9e8a', '#ffd46b'];
      for (let i = 0; i < 14; i++) {
        g.fillStyle = shells[i % shells.length];
        g.beginPath();
        g.arc((i * 49 + 18) % 336 + 12, 468 + (i * 11) % 24, 2.5, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }

    if (chapter === 3) {
      // Chapter 3: Amber Desert — Warm Sunset Glow, Pyramids & Silky Dunes
      const sky = g.createLinearGradient(0, 0, 0, 420);
      sky.addColorStop(0, '#f09d51');
      sky.addColorStop(0.42, '#fac882');
      sky.addColorStop(0.82, '#ffebbf');
      sky.addColorStop(1, '#fff6dc');
      g.fillStyle = sky;
      g.fillRect(0, 0, 360, 506);

      // Layered concentric desert sun
      [44, 30, 18].forEach((rad, idx) => {
        g.fillStyle = idx === 2 ? '#fffdf0' : (idx === 1 ? '#ffe27a' : 'rgba(255, 238, 172, 0.45)');
        g.beginPath();
        g.arc(54, 106, rad, 0, Math.PI * 2);
        g.fill();
      });

      // Papercraft pyramids with sunlit & shaded facets
      const drawPyramid = (cx, by, halfW, h) => {
        g.fillStyle = '#e8b96d';
        g.beginPath(); g.moveTo(cx - halfW, by); g.lineTo(cx, by - h); g.lineTo(cx + 6, by); g.closePath(); g.fill();
        g.fillStyle = '#c48d41';
        g.beginPath(); g.moveTo(cx, by - h); g.lineTo(cx + halfW, by); g.lineTo(cx + 4, by); g.closePath(); g.fill();
      };
      drawPyramid(64, 392, 46, 54);
      drawPyramid(302, 398, 38, 44);

      // Flowing amber sand dunes
      paintCurveHill(g, 392, 110, 358, 230, 408, 382, '#f5cc84', '#d99e4e', '#ffe6b0');
      paintCurveHill(g, 430, 120, 452, 240, 406, 428, '#f0be6e', '#cf8e3c', '#ffdf9e');
      paintCurveHill(g, 460, 160, 448, 250, 466, 458, '#e6ae5c', '#c48535', '#f7cf86');

      // Cute papercraft round cacti
      [24, 330].forEach((cx) => {
        fillRound(g, cx - 3.5, 432, 7, 28, 3.5, '#4da156');
        fillRound(g, cx - 9, 440, 6, 10, 3, '#4da156');
        fillRound(g, cx + 3, 443, 6, 10, 3, '#3d8745');
        g.fillStyle = '#ff85a1';
        g.beginPath(); g.arc(cx, 431, 2.5, 0, Math.PI * 2); g.fill();
      });
      return;
    }

    if (chapter === 4) {
      // Chapter 4: Frostfire Peaks — Aurora Ribbons, Crisp Snow Peaks & Pine Slopes
      const sky = g.createLinearGradient(0, 0, 0, 410);
      sky.addColorStop(0, '#498fd4');
      sky.addColorStop(0.45, '#89c7f2');
      sky.addColorStop(0.85, '#dff3fc');
      sky.addColorStop(1, '#f2fbff');
      g.fillStyle = sky;
      g.fillRect(0, 0, 360, 506);

      // Silky aurora ribbons
      g.save();
      g.strokeStyle = 'rgba(138, 250, 214, 0.48)';
      g.lineWidth = 14;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(18, 108);
      g.bezierCurveTo(110, 74, 210, 136, 340, 92);
      g.stroke();
      g.strokeStyle = 'rgba(198, 176, 255, 0.38)';
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(34, 126);
      g.bezierCurveTo(128, 96, 224, 152, 332, 114);
      g.stroke();
      g.restore();

      // Layered papercraft snow peaks
      const snowPeak = (cx, by, hw, h, warmTip = false) => {
        g.fillStyle = '#a8cbe3';
        g.beginPath(); g.moveTo(cx - hw, by); g.lineTo(cx, by - h); g.lineTo(cx + hw, by); g.closePath(); g.fill();
        g.fillStyle = '#89b0cc';
        g.beginPath(); g.moveTo(cx, by - h); g.lineTo(cx + hw, by); g.lineTo(cx + 4, by); g.closePath(); g.fill();
        g.fillStyle = warmTip ? '#ffc299' : '#ffffff';
        g.beginPath();
        g.moveTo(cx - hw * 0.38, by - h * 0.62);
        g.lineTo(cx, by - h);
        g.lineTo(cx + hw * 0.38, by - h * 0.62);
        g.quadraticCurveTo(cx, by - h * 0.52, cx - hw * 0.38, by - h * 0.62);
        g.fill();
      };
      snowPeak(54, 412, 62, 86, false);
      snowPeak(182, 416, 54, 72, false);
      snowPeak(310, 410, 64, 90, true);

      paintCurveHill(g, 416, 120, 396, 240, 430, 412, '#eef8ff', '#cbe4f5', '#ffffff');
      paintCurveHill(g, 456, 140, 446, 250, 466, 454, '#dff0fc', '#b6d6eb', '#ffffff');
      return;
    }

    if (chapter === 5) {
      // Chapter 5: Night Citadel — Starlit Royal Velvet Sky, Glowing Moon & Castle Spires
      const sky = g.createLinearGradient(0, 0, 0, 430);
      sky.addColorStop(0, '#282f66');
      sky.addColorStop(0.45, '#464d94');
      sky.addColorStop(0.82, '#786eb8');
      sky.addColorStop(1, '#a692cf');
      g.fillStyle = sky;
      g.fillRect(0, 0, 360, 506);

      // Glowing crescent moon
      const moonHalo = g.createRadialGradient(46, 98, 6, 46, 98, 64);
      moonHalo.addColorStop(0, 'rgba(255, 246, 190, 0.55)');
      moonHalo.addColorStop(1, 'rgba(255, 246, 190, 0)');
      g.fillStyle = moonHalo;
      g.fillRect(0, 30, 120, 140);

      g.fillStyle = '#fff5bd';
      g.beginPath(); g.arc(46, 98, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3b4282';
      g.beginPath(); g.arc(53, 93, 14, 0, Math.PI * 2); g.fill();

      // Twinkling background stars
      for (let i = 0; i < 22; i++) {
        g.fillStyle = i % 2 === 0 ? '#fff7cc' : '#d9ecff';
        g.beginPath();
        g.arc((i * 53 + 19) % 340 + 10, 26 + (i * 29) % 210, i % 3 === 0 ? 1.8 : 1.2, 0, Math.PI * 2);
        g.fill();
      }

      // Royal citadel silhouettes with glowing warm windows
      const spire = (x, y, w, h, roofH) => {
        g.fillStyle = '#393266';
        g.fillRect(x, y, w, h);
        g.fillStyle = '#29234d';
        g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + w / 2, y - roofH); g.lineTo(x + w + 3, y); g.closePath(); g.fill();
        fillRound(g, x + w / 2 - 3, y + 12, 6, 11, 3, '#ffe38c');
      };
      spire(18, 344, 30, 90, 24);
      spire(300, 328, 38, 106, 30);
      spire(280, 358, 22, 76, 18);

      paintCurveHill(g, 418, 110, 398, 240, 432, 414, '#5e5d9c', '#45437a', '#8c86c7');
      paintCurveHill(g, 458, 150, 448, 250, 468, 456, '#4f528c', '#393b6b', '#7a7cc2');
      return;
    }

    // Default Chapter 1 & Prologue: Morning Woods — Sunbeams, Castle Spire & Layered Forest
    const sky = g.createLinearGradient(0, 0, 0, 430);
    sky.addColorStop(0, '#5eb5e8');
    sky.addColorStop(0.36, '#98dbf7');
    sky.addColorStop(0.74, '#dff6e8');
    sky.addColorStop(1, '#fff7d6');
    g.fillStyle = sky;
    g.fillRect(0, 0, 360, 506);

    const sunG = g.createRadialGradient(48, 92, 6, 48, 92, 105);
    sunG.addColorStop(0, 'rgba(255, 252, 224, 0.96)');
    sunG.addColorStop(0.3, 'rgba(255, 236, 162, 0.52)');
    sunG.addColorStop(1, 'rgba(255, 236, 162, 0)');
    g.fillStyle = sunG;
    g.fillRect(0, 0, 200, 220);

    paintPaperCloud(g, 298, 88, 0.92);
    paintPaperCloud(g, 32, 152, 0.76);

    // Distant sage ridge & ivory fairytale castle spire
    paintCurveHill(g, 366, 95, 326, 225, 320, 358, '#b9e0d4', '#96c7ba');
    g.fillStyle = '#f2f7f0';
    g.fillRect(292, 292, 24, 48);
    g.fillRect(281, 306, 11, 34);
    g.fillRect(316, 304, 11, 36);
    g.fillStyle = '#7bb0c2';
    [[290, 292, 28, 22], [279, 306, 15, 14], [314, 304, 15, 15]].forEach(([rx, ry, rw, rh]) => {
      g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + rw / 2, ry - rh); g.lineTo(rx + rw, ry); g.closePath(); g.fill();
    });

    // Layered papercraft forest hills
    paintCurveHill(g, 388, 105, 352, 235, 396, 372, '#95d69c', '#6bb578', '#b8ebb8');
    paintCurveHill(g, 422, 125, 400, 245, 434, 412, '#75c479', '#4fa15a', '#9ee39b');

    // Cute papercraft round trees on side ridges
    [[22, 408, 14], [46, 418, 10], [338, 402, 15], [314, 416, 10.5]].forEach(([tx, ty, tr]) => {
      g.fillStyle = '#6e472b';
      g.fillRect(tx - 2, ty, 4, tr + 6);
      g.fillStyle = '#489e55';
      g.beginPath(); g.arc(tx, ty - 2, tr, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#7be084';
      g.beginPath(); g.arc(tx - tr * 0.25, ty - tr * 0.26, tr * 0.65, 0, Math.PI * 2); g.fill();
    });

    // Sunlit foreground meadow + diagonal sunbeam
    paintCurveHill(g, 458, 180, 448, 260, 462, 458, '#7ad16f', '#52ab52', '#a6eb94');

    const beam = g.createLinearGradient(16, 0, 210, 450);
    beam.addColorStop(0, 'rgba(255, 250, 212, 0.22)');
    beam.addColorStop(1, 'rgba(255, 250, 212, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(116, 0); g.lineTo(270, 460); g.lineTo(120, 460);
    g.closePath();
    g.fill();

    const flCols = ['#fff9e6', '#ff9eb5', '#ffe066', '#b8f2ff'];
    for (let i = 0; i < 18; i++) {
      const fx = (i * 47 + 16) % 340 + 10;
      const fy = 466 + (i * 13) % 26;
      g.fillStyle = flCols[i % flCols.length];
      g.beginPath(); g.arc(fx, fy, 2.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffbe3b';
      g.beginPath(); g.arc(fx, fy, 0.9, 0, Math.PI * 2); g.fill();
    }
  }

  function drawChapterBackdrop(ctx, chapter, fallbackFn) {
    const key = String(chapter || 1);
    if (ctx && typeof ctx.drawImage === 'function') {
      if (backdropCache[key] === undefined) {
        const off = createOffscreen(720, 1012);
        if (off && typeof off.ctx.createLinearGradient === 'function' && typeof off.ctx.bezierCurveTo === 'function') {
          off.ctx.save();
          off.ctx.scale(2, 2);
          bakePaperBackdrop(off.ctx, Number(chapter) || 1);
          off.ctx.restore();
          backdropCache[key] = off.canvas;
        } else {
          backdropCache[key] = null;
        }
      }
      if (backdropCache[key]) {
        try {
          ctx.drawImage(backdropCache[key], 0, 0, 360, 506);
          return;
        } catch (_) {}
      }
    }
    if (typeof fallbackFn === 'function') fallbackFn();
  }

  // 章节动态光斑 / 雪花 / 星尘轻氛围粒子
  function drawAmbientMotes(ctx, chapter, now) {
    if (typeof ctx.arc !== 'function') return;
    ctx.save();
    const count = 9;
    const isSnow = chapter === 4;
    const col = chapter === 5 ? '#ffe885' : (chapter === 2 ? '#e8fbff' : '#fffbe0');
    for (let i = 0; i < count; i++) {
      const x = ((i * 53 + now * 0.011 * (i % 2 === 0 ? 1 : -0.8)) % 360 + 360) % 360;
      const y = isSnow
        ? ((i * 61 + now * 0.022) % 440) + 12
        : 48 + ((i * 43 + Math.sin(now * 0.0014 + i) * 18) % 390);
      const alpha = isSnow ? 0.55 : (0.24 + 0.3 * Math.sin(now * 0.0028 + i * 1.7));
      if (alpha <= 0.02) continue;
      ctx.globalAlpha = Math.max(0, Math.min(0.75, alpha));
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, isSnow ? (1.6 + (i % 2) * 0.8) : (1.8 + (i % 2) * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const themeApi = {
    roundRectPath,
    fillRound,
    strokeRound,
    drawStyledText,
    drawPaperCard,
    drawRibbonBanner,
    drawTactileButton,
    drawEnamelCell,
    drawMatteBgCell,
    drawStorybookCrown,
    drawStorybookPrincess,
    drawChapterBackdrop,
    drawAmbientMotes,
    clearThemeCaches
  };

  if (typeof module === 'object' && module.exports) module.exports = themeApi;
  else if (typeof window !== 'undefined') window.StorybookTheme = themeApi;
}());
