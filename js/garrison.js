(function () {
  'use strict';

  const isModule = typeof module === 'object' && module.exports;
  const { palette, getTone, climbTime, descentTime, mealTime, archerBadge, paintArcher, drawArcherFast } = isModule ? require('./puzzle.js') : window.PrincessPuzzle;
  const Theme = isModule ? require('./storybook-theme.js') : window.StorybookTheme;
  const UIAssets = isModule ? require('./ui-assets.js') : (typeof window !== 'undefined' ? window.UIAssets : null);
  const fortWidth = 360;
  const fortHeight = 116;
  const position = (slot, count) => {
    const leftEdge = 24;
    const rightEdge = 244;
    return leftEdge + (slot + 0.5) * (rightEdge - leftEdge) / count;
  };

  function rect(ctx, color, x, y, width, height) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }

  function label(ctx, value, x, y, color = '#fff2dc', size = 10) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  }

  const TURF_PALETTE = {
    1: ['#6bc768', '#98e88e'],
    2: ['#ebcb86', '#fff0c2'],
    3: ['#de9f4e', '#f7cf88'],
    4: ['#cde4f5', '#ffffff'],
    5: ['#4b4e87', '#7b7ec4']
  };

  function drawMasonry(ctx, count, sealedSlots, chapter = 1) {
    const [turfMain, turfRim] = TURF_PALETTE[chapter] || TURF_PALETTE[1];
    rect(ctx, turfMain, 0, 91, 360, 19);
    rect(ctx, turfRim, 0, 91, 360, 2);

    const towerW = 46;
    const towerH = 74;
    for (let slot = 0; slot < count; slot++) {
      const cx = position(slot, count);
      const tx = Math.round(cx - towerW / 2);
      const ty = 22;
      const sealed = sealedSlots && sealedSlots[slot] > 0;

      // Soft oval shadow under watchtower
      ctx.save();
      ctx.fillStyle = 'rgba(34, 24, 16, 0.24)';
      if (typeof ctx.ellipse === 'function') {
        ctx.beginPath();
        ctx.ellipse(cx, 94, towerW * 0.44, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(tx + 3, 93, towerW - 6, 4);
      }
      ctx.restore();

      const img = getCampSprite('tower');
      if (img) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, tx, ty, towerW, towerH);
        ctx.restore();
      } else if (Theme) {
        // Storybook stone & warm timber watchtower fallback
        Theme.fillRound(ctx, tx + 4, ty + 20, towerW - 8, 54, 5, '#efe3cc');
        Theme.strokeRound(ctx, tx + 4, ty + 20, towerW - 8, 54, 5, '#7a5838', 1.5);
        Theme.fillRound(ctx, tx, ty + 6, towerW, 17, 5, '#d98236');
        Theme.strokeRound(ctx, tx, ty + 6, towerW, 17, 5, '#703b10', 1.5);
        Theme.fillRound(ctx, cx - 6, ty + 54, 12, 20, 5, '#5c3d24');
      } else {
        rect(ctx, '#b9a68d', tx + 4, ty + 24, towerW - 8, 50);
        rect(ctx, '#e3d5be', tx + 6, ty + 26, towerW - 12, 46);
        rect(ctx, '#c77c3b', tx, ty + 6, towerW, 20);
        rect(ctx, '#e39e5a', tx + 2, ty + 8, towerW - 4, 14);
        rect(ctx, '#6e523e', cx - 6, ty + 54, 12, 20);
      }

      // Rounded wooden slot badge under tower
      if (Theme) {
        Theme.fillRound(ctx, cx - 8, 93.5, 16, 12, 5, '#fff8e8');
        Theme.strokeRound(ctx, cx - 8, 93.5, 16, 12, 5, '#9e6b36', 1.2);
        Theme.drawStyledText(ctx, String(slot + 1), cx, 99.8, 8.8, '#6e4016');
      } else {
        rect(ctx, '#3d2817', cx - 7, 94, 14, 11);
        rect(ctx, '#fff7e6', cx - 6, 95, 12, 9);
        label(ctx, String(slot + 1), cx, 99.5, '#6e4016', 8.5);
      }

      if (sealed) {
        ctx.save();
        const sealImg = UIAssets ? UIAssets.get('fxTowerSeal') : null;
        if (sealImg && typeof ctx.drawImage === 'function') {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(sealImg, cx - 22, ty + 2, 44, 44);
          if (Theme) {
            Theme.fillRound(ctx, cx - 13, ty + 32, 26, 13, 6, '#521436');
            Theme.strokeRound(ctx, cx - 13, ty + 32, 26, 13, 6, '#f6b3ff', 1.1);
            Theme.drawStyledText(ctx, `封${sealedSlots[slot]}`, cx, ty + 38.5, 8.8, '#fff2fa');
          }
        } else if (Theme) {
          Theme.fillRound(ctx, tx + 2, ty + 4, towerW - 4, 24, 6, 'rgba(84, 24, 52, 0.72)');
          Theme.strokeRound(ctx, tx + 2, ty + 4, towerW - 4, 24, 6, '#ffa6be', 1.6);
          Theme.fillRound(ctx, cx - 14, ty + 9, 28, 14, 6, '#5c1834');
          Theme.drawStyledText(ctx, `封${sealedSlots[slot]}`, cx, ty + 16, 9, '#fff2f5');
        } else {
          ctx.fillStyle = 'rgba(90, 26, 52, 0.65)';
          ctx.fillRect(tx + 2, ty + 4, towerW - 4, 24);
          rect(ctx, '#5c1834', cx - 12, ty + 10, 24, 13);
          label(ctx, `封${sealedSlots[slot]}`, cx, ty + 16.5, '#fff2f5', 9);
        }
        ctx.restore();
      }
    }
  }

  const campSprites = {};
  const campSpritePaths = {
    tower: 'assets/camp/tower.png',
    tent: 'assets/camp/tent.png',
    campfire: 'assets/camp/campfire.png',
    food: 'assets/camp/food.png',
    bed: 'assets/camp/bed.png',
    sleep: 'assets/camp/sleep.png'
  };

  function getCampSprite(key, onReady) {
    const src = campSpritePaths[key];
    if (!src || typeof wx === 'undefined' || !wx.createImage) return null;
    if (!campSprites[key]) {
      const img = wx.createImage();
      img._ready = false;
      img.onload = () => {
        img._ready = true;
        if (typeof onReady === 'function') onReady();
      };
      img.src = src;
      campSprites[key] = img;
    }
    return campSprites[key]._ready ? campSprites[key] : null;
  }

  function preloadCampSprites(onReady) {
    Object.keys(campSpritePaths).forEach((key) => getCampSprite(key, onReady));
  }

  function drawPixelSprite(ctx, key, x, y, size, fallback) {
    const img = getCampSprite(key);
    if (img) {
      ctx.save();
      ctx.imageSmoothingEnabled = key !== 'sleep';
      ctx.drawImage(img, x, y, size, size);
      ctx.restore();
    } else if (fallback) {
      fallback();
    }
  }

  function drawThoughtBubble(ctx, cx, cy, size, spriteKey, now) {
    const bob = Math.sin(now / 280) * 1.8;
    const bx = Math.round(cx - size / 2 - 4);
    const by = Math.round(cy - size / 2 - 4 + bob);
    const bw = size + 8;
    const bh = size + 8;
    // Pixel-art bubble frame (zero text!)
    rect(ctx, '#2b1d36', bx - 1, by, bw + 2, bh);
    rect(ctx, '#2b1d36', bx, by - 1, bw, bh + 2);
    rect(ctx, '#fff8ec', bx + 1, by + 1, bw - 2, bh - 2);
    // Tiny trailing pixel thought dots
    rect(ctx, '#2b1d36', cx - 2, by + bh + 2, 4, 3);
    rect(ctx, '#fff8ec', cx - 1, by + bh + 2, 2, 2);
    rect(ctx, '#2b1d36', cx - 1, by + bh + 6, 3, 2);
    drawPixelSprite(ctx, spriteKey, bx + 4, by + 4, size);
  }

  function drawCamp(ctx, occupants, now, run) {
    // Only keep the RIGHT-side pixel camp (x = 264..352) — zero text labels!
    const flicker = 0.72 + 0.28 * Math.sin(now / 140);
    // Warm campfire ambient glow on the ground
    ctx.save();
    ctx.globalAlpha = 0.22 * flicker;
    ctx.fillStyle = '#ffae52';
    ctx.beginPath();
    ctx.arc(286, 82, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 1. Upgraded HD Camp Tent
    drawPixelSprite(ctx, 'tent', 294, 36, 56, () => {
      rect(ctx, '#61728b', 302, 54, 40, 36);
      rect(ctx, '#a9b9c9', 300, 52, 44, 4);
    });

    // 2. Upgraded HD Campfire with hanging stew pot
    drawPixelSprite(ctx, 'campfire', 268, 62, 30, () => {
      rect(ctx, '#ff944d', 281, 74, 10, 14);
    });
    const emberPhase = (now % 900) / 900;
    rect(ctx, '#ffd275', 283 + Math.round(Math.sin(now / 180) * 2), 66 - Math.round(emberPhase * 12), 2, 2);
    const emberPhase2 = ((now + 450) % 900) / 900;
    rect(ctx, '#ff8e52', 286 - Math.round(Math.cos(now / 210) * 2), 68 - Math.round(emberPhase2 * 10), 2, 2);

    // 3. Upgraded HD Camp Bedroll
    drawPixelSprite(ctx, 'bed', 326, 68, 26, () => {
      rect(ctx, '#917079', 328, 82, 22, 8);
    });

    let eating;
    let sleeping;
    for (const soldier of occupants) {
      if (now < soldier.eatAt) break;
      if (now < soldier.eatAt + mealTime) eating = soldier;
      else sleeping = soldier;
    }

    // 4. Eating soldier by campfire + pixel stew bowl thought bubble (NO text)
    if (eating) {
      const color = getTone(run, eating.color);
      const chew = Math.floor((now - eating.eatAt) / 220) % 2;
      const sx = 264;
      const sy = 72;
      rect(ctx, color.main, sx + 1, sy + 6, 9, 11);
      rect(ctx, '#ffd2a4', sx + 1, sy + 1, 8, 6);
      rect(ctx, color.dark, sx, sy - 1, 10, 3);
      rect(ctx, '#ffd2a4', sx + 10, sy + 8 - chew * 3, 4, 2);
      rect(ctx, '#f0cf87', sx + 13, sy + 10, 5, 3);
      drawThoughtBubble(ctx, sx + 6, sy - 16, 16, 'food', now);
    }

    // 5. Sleeping / resting soldier on camp cot + floating pixel Zzz icon (NO text)
    if (sleeping) {
      const color = getTone(run, sleeping.color);
      const breathe = Math.sin(now / 420) > 0 ? 1 : 0;
      const bx = 327;
      const by = 77;
      rect(ctx, '#ffd2a4', bx + 2, by + 2, 6, 5);
      rect(ctx, color.main, bx + 8, by + 3 - breathe, 13, 5 + breathe);
      rect(ctx, color.dark, bx + 1, by + 1, 5, 2);

      // Animated rising pixel Zzz sprite
      const zPhase = (now % 1600) / 1600;
      const zAlpha = zPhase < 0.2 ? zPhase / 0.2 : (zPhase > 0.75 ? (1 - zPhase) / 0.25 : 1);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, zAlpha));
      drawPixelSprite(ctx, 'sleep', bx + 6 + Math.round(zPhase * 6), by - 20 - Math.round(zPhase * 12), 18);
      ctx.restore();
    }
  }

  function walk(path, progress) {
    const last = path.length - 1;
    const segment = progress < .27 ? progress / .27
      : progress < .82 ? 1 + (last - 2) * (progress - .27) / .55
        : last - 1 + (progress - .82) / .18;
    const step = Math.min(last - 1, Math.floor(segment));
    const fraction = segment - step;
    const [from, to] = [path[step], path[step + 1]];
    const x = from[0] + (to[0] - from[0]) * fraction;
    const y = from[1] + (to[1] - from[1]) * fraction - 2.8 * Math.sin(Math.PI * fraction);
    return { x, y, facing: Math.sign(to[0] - from[0]) || 1, stride: fraction < .5 ? 1 : -1 };
  }

  function paintSoldier(ctx, soldier, slot, count, now, run) {
    const postX = position(slot, count);
    const post = [postX, 34];
    const door = [postX, 86];
    let pose;
    if (soldier.phase === 'wall') {
      pose = { x: post[0], y: post[1], facing: 1, stride: 0 };
    } else {
      const up = soldier.phase === 'up';
      const queueX = 68 + soldier.column * 112;
      const returnEnd = soldier.returnToQueue ? [queueX, 112] : [270, 86];
      const path = up
        ? [[queueX, 112], door, post]
        : [post, door, returnEnd];
      pose = walk(path, Math.max(0, Math.min(1, (now - soldier.since) / (up ? climbTime : descentTime))));
    }
    const { x, y, facing, stride } = pose;
    ctx.save();
    ctx.translate(x, y - 22);
    ctx.scale(facing, 1);
    const isHeavy = Boolean(soldier.heavy || (soldier.initialCount || soldier.count) >= 30);
    if (typeof drawArcherFast === 'function') {
      drawArcherFast(ctx, -8 * 1.45, 0, 16 * 1.45, soldier.color, stride, run, isHeavy);
    } else {
      paintArcher((color, dx, dy, w, h) => rect(ctx, color, (dx - 8) * 1.45, dy * 1.45, w * 1.45, h * 1.45), soldier.color, stride, run);
    }
    ctx.restore();
    if (soldier.phase === 'wall') {
      const badge = archerBadge(soldier);
      const tone = getTone(run, soldier.color);
      const pill = badge ? `${badge}${soldier.count}` : `${soldier.count}`;
      const pillW = pill.length >= 3 ? 32 : 26;
      if (Theme) {
        Theme.fillRound(ctx, x - pillW / 2, y - 35, pillW, 13, 6.5, tone.main);
        Theme.strokeRound(ctx, x - pillW / 2, y - 35, pillW, 13, 6.5, '#3d2510', 1.3);
        Theme.drawStyledText(ctx, pill, x, y - 28.2, pill.length >= 3 ? 8.2 : 9, '#fffdf7', {
          stroke: '#361e0c',
          strokeWidth: 2.2
        });
      } else {
        rect(ctx, '#3d2817', x - 12, y - 34, 24, 12);
        rect(ctx, tone.main, x - 11, y - 33, 22, 10);
        label(ctx, pill, x, y - 28, tone.text || '#fff8ec', 8.5);
      }
    }
  }

  function paintGarrison(ctx, run, now) {
    drawMasonry(ctx, run.walls.length, run.sealedSlots, run.level?.chapter || 1);
    drawCamp(ctx, run.camps[1] || [], now, run);
    run.walls.forEach((soldier, slot) => {
      if (soldier) paintSoldier(ctx, soldier, slot, run.walls.length, now, run);
    });
  }

  function shotOrigin(run, slot) {
    return { x: position(slot, run.walls.length), y: 22 };
  }

  function paintShot(ctx, run, now, origin, target) {
    for (const arrow of run.arrows) {
      const from = origin(arrow.slot);
      const to = target(arrow);
      const t = Math.max(0, Math.min(1, (now - arrow.start) / (arrow.end - arrow.start)));
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t - 52 * t * (1 - t);
      const tone = getTone(run, arrow.color);

      // Luminous fairy-tale comet trail behind flying arrow
      if (typeof ctx.arc === 'function') {
        ctx.save();
        for (let k = 1; k <= 4; k++) {
          const pt = Math.max(0, t - k * 0.055);
          const tx = from.x + (to.x - from.x) * pt;
          const ty = from.y + (to.y - from.y) * pt - 52 * pt * (1 - pt);
          ctx.globalAlpha = (1 - k / 5) * 0.58;
          ctx.fillStyle = arrow.type === 'bomb'
            ? '#ffb366'
            : (arrow.type === 'pierce' ? '#b8f2ff' : (k % 2 === 0 ? tone.light : '#fffbe0'));
          ctx.beginPath();
          ctx.arc(tx, ty, (5 - k) * 0.95, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(to.y - from.y - 52 * (1 - 2 * t), to.x - from.x));
      if (arrow.type === 'bomb') {
        if (Theme) {
          Theme.fillRound(ctx, -16, -3.5, 15, 7, 3.5, '#ff883b');
          Theme.fillRound(ctx, -5, -4, 8, 8, 4, '#fff4a8');
        } else {
          rect(ctx, '#ff944d', -16, -3, 14, 6);
          rect(ctx, '#fff0a8', -4, -3, 6, 6);
        }
      } else if (arrow.type === 'pierce') {
        if (Theme) {
          Theme.fillRound(ctx, -22, -2.2, 25, 4.4, 2.2, '#b0eeff');
          Theme.fillRound(ctx, -6, -1.3, 9, 2.6, 1.3, '#ffffff');
        } else {
          rect(ctx, '#c3f2ff', -22, -2, 24, 4);
          rect(ctx, '#ffffff', -6, -1, 8, 2);
        }
      } else {
        rect(ctx, '#5c3a1e', -19, -1.6, 16, 3.2);
        rect(ctx, '#f0c98d', -18, -0.9, 14, 1.8);
        rect(ctx, tone.light, -19, -3.2, 5, 6.4);
        if (typeof ctx.beginPath === 'function') {
          ctx.fillStyle = tone.main;
          ctx.strokeStyle = '#fff9e6';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(-3, -3.8);
          ctx.lineTo(4.5, 0);
          ctx.lineTo(-3, 3.8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          rect(ctx, '#fff7d7', -2, -1, 4, 2);
        }
      }
      ctx.restore();
    }
    for (const impact of run.impacts) {
      if (now >= impact.end) continue;
      const { x, y } = target(impact);
      const t = (now - impact.start) / (impact.end - impact.start);
      const tone = getTone(run, impact.color);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      const spread = impact.splash ? 16 : (impact.crack ? 7 : 10);
      const color = impact.splash ? '#ffb969' : (impact.crack ? '#eef5fc' : tone.light);
      if (typeof ctx.arc === 'function') {
        ctx.strokeStyle = '#fffbe6';
        ctx.lineWidth = 1.6 * (1 - t);
        ctx.beginPath();
        ctx.arc(x, y, 3 + spread * t * 0.9, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI * i) / 3 + 0.3;
          const dist = 2 + spread * t;
          ctx.fillStyle = i % 2 === 0 ? color : '#fffdf0';
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, (impact.splash ? 2.6 : 2) * (1 - t * 0.4), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          rect(ctx, color, x + dx * (3 + spread * t), y + dy * (3 + spread * t), 3, 3);
        }
      }
      ctx.restore();
    }
  }

  function paintConfetti(ctx, width, height, elapsed) {
    if (elapsed < 0 || elapsed > 6000) return;
    const colors = ['#ffda93', '#f184a7', '#a3dbb2', '#a7c7ed', '#e9b6ff'];
    const fade = Math.min(1, (6000 - elapsed) / 1000);
    ctx.save();
    ctx.globalAlpha = fade;
    for (let i = 0; i < 76; i++) {
      const t = elapsed / 1000;
      const x = ((i * 83 + 17) % width + Math.sin(t * 2 + i) * 14 + width) % width;
      const y = (i * 97 + t * (42 + i % 4 * 14)) % (height + 30) - 20;
      rect(ctx, colors[i % colors.length], x, y, 4 + i % 3, 5 + (i * 3) % 5);
    }
    ctx.restore();
  }

  const garrison = { fortWidth, fortHeight, paintGarrison, paintShot, shotOrigin, paintConfetti, preloadCampSprites };
  if (isModule) module.exports = garrison;
  else window.PrincessGarrison = garrison;
}());
