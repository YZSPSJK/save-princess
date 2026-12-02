(function () {
  'use strict';

  const isModule = typeof module === 'object' && module.exports;
  const { palette, getTone, climbTime, descentTime, mealTime, archerBadge, paintArcher, drawArcherFast } = isModule ? require('./puzzle.js') : window.PrincessPuzzle;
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

  function drawMasonry(ctx, count, sealedSlots) {
    // Seamless sunlit grass strip blending directly with landscape lawn (no hard dark bar)
    rect(ctx, '#6cc273', 0, 91, 360, 19);
    rect(ctx, '#81d484', 0, 91, 360, 2);

    // Draw each slot as its own standalone, clearly separated pixel-art Watchtower!
    const towerW = 46;
    const towerH = 74;
    for (let slot = 0; slot < count; slot++) {
      const cx = position(slot, count);
      const tx = Math.round(cx - towerW / 2);
      const ty = 22;
      const sealed = sealedSlots && sealedSlots[slot] > 0;

      // Soft ground shadow under tower
      ctx.save();
      ctx.fillStyle = 'rgba(42, 76, 46, 0.32)';
      ctx.fillRect(tx + 3, 93, towerW - 6, 4);
      ctx.restore();

      const img = getCampSprite('tower');
      if (img) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, tx, ty, towerW, towerH);
        ctx.restore();
      } else {
        // Fallback crisp standalone watchtower
        rect(ctx, '#b9a68d', tx + 4, ty + 24, towerW - 8, 50);
        rect(ctx, '#e3d5be', tx + 6, ty + 26, towerW - 12, 46);
        rect(ctx, '#c77c3b', tx, ty + 6, towerW, 20);
        rect(ctx, '#e39e5a', tx + 2, ty + 8, towerW - 4, 14);
        rect(ctx, '#6e523e', cx - 6, ty + 54, 12, 20);
      }

      // Subtle slot number tag on grass right under tower so each tower is unmistakable
      rect(ctx, '#3d2817', cx - 7, 94, 14, 11);
      rect(ctx, '#fff7e6', cx - 6, 95, 12, 9);
      label(ctx, String(slot + 1), cx, 99.5, '#6e4016', 8.5);

      if (sealed) {
        ctx.save();
        ctx.fillStyle = 'rgba(90, 26, 52, 0.65)';
        ctx.fillRect(tx + 2, ty + 4, towerW - 4, 24);
        ctx.strokeStyle = '#ff9eb5';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(tx + 6, ty + 7); ctx.lineTo(tx + towerW - 6, ty + 25);
        ctx.moveTo(tx + towerW - 6, ty + 7); ctx.lineTo(tx + 6, ty + 25);
        ctx.stroke();
        rect(ctx, '#5c1834', cx - 12, ty + 10, 24, 13);
        label(ctx, `封${sealedSlots[slot]}`, cx, ty + 16.5, '#fff2f5', 9);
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
      ctx.imageSmoothingEnabled = false;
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

    // 1. Pixel Camp Tent (from pixel-search)
    drawPixelSprite(ctx, 'tent', 298, 43, 48, () => {
      rect(ctx, '#61728b', 302, 54, 40, 36);
      rect(ctx, '#a9b9c9', 300, 52, 44, 4);
    });

    // 2. Pixel Campfire (with rising pixel embers)
    drawPixelSprite(ctx, 'campfire', 274, 68, 24, () => {
      rect(ctx, '#ff944d', 281, 74, 10, 14);
    });
    const emberPhase = (now % 900) / 900;
    rect(ctx, '#ffd275', 284 + Math.round(Math.sin(now / 180) * 2), 68 - Math.round(emberPhase * 12), 2, 2);
    const emberPhase2 = ((now + 450) % 900) / 900;
    rect(ctx, '#ff8e52', 287 - Math.round(Math.cos(now / 210) * 2), 70 - Math.round(emberPhase2 * 10), 2, 2);

    // 3. Pixel Camp Cot / Bed beside tent
    drawPixelSprite(ctx, 'bed', 328, 72, 22, () => {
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
    if (typeof drawArcherFast === 'function') {
      drawArcherFast(ctx, -8 * 1.45, 0, 16 * 1.45, soldier.color, stride, run);
    } else {
      paintArcher((color, dx, dy, w, h) => rect(ctx, color, (dx - 8) * 1.45, dy * 1.45, w * 1.45, h * 1.45), soldier.color, stride, run);
    }
    ctx.restore();
    if (soldier.phase === 'wall') {
      const badge = archerBadge(soldier);
      const tone = getTone(run, soldier.color);
      const pill = badge ? `${badge}${soldier.count}` : `${soldier.count}`;
      rect(ctx, '#3d2817', x - 12, y - 34, 24, 12);
      rect(ctx, tone.main, x - 11, y - 33, 22, 10);
      label(ctx, pill, x, y - 28, tone.text || '#fff8ec', 8.5);
    }
  }

  function paintGarrison(ctx, run, now) {
    drawMasonry(ctx, run.walls.length, run.sealedSlots);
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
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(to.y - from.y - 52 * (1 - 2 * t), to.x - from.x));
      if (arrow.type === 'bomb') {
        rect(ctx, '#ff944d', -16, -3, 14, 6);
        rect(ctx, '#fff0a8', -4, -3, 6, 6);
      } else if (arrow.type === 'pierce') {
        rect(ctx, '#c3f2ff', -22, -2, 24, 4);
        rect(ctx, '#ffffff', -6, -1, 8, 2);
      } else {
        rect(ctx, '#36263d', -20, -2, 19, 4);
        rect(ctx, '#d9b280', -20, -1, 16, 2);
        rect(ctx, tone.light, -7, -2, 5, 4);
        rect(ctx, '#fff7d7', -2, -1, 4, 2);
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
      const spread = impact.splash ? 14 : (impact.crack ? 6 : 9);
      const color = impact.splash ? '#ffb969' : (impact.crack ? '#e8eef5' : tone.light);
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        rect(ctx, color, x + dx * (3 + spread * t), y + dy * (3 + spread * t), impact.splash ? 4 : 3, impact.splash ? 4 : 3);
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
