(function () {
  'use strict';

  const isModule = typeof module === 'object' && module.exports;
  const { palette, climbTime, descentTime, mealTime, archerBadge, paintArcher } = isModule ? require('./puzzle.js') : window.PrincessPuzzle;
  const fortWidth = 360;
  const fortHeight = 116;
  const steps = [[65, 91], [73, 82], [81, 73], [89, 64], [97, 55], [105, 46], [113, 37]];
  const mirror = (x, side) => side ? fortWidth - x : x;
  const position = (slot, count) => 113 + (slot + .5) * 134 / count;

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
    rect(ctx, '#272037', 9, 91, 342, 17);
    rect(ctx, '#574364', 9, 91, 342, 2);
    rect(ctx, '#4b415f', 113, 30, 134, 62);
    for (let row = 0; row < 4; row++) {
      for (let x = 114 - row % 2 * 12; x < 247; x += 24) {
        const left = Math.max(114, x);
        const right = Math.min(246, x + 22);
        if (right <= left) continue;
        const y = 37 + row * 13;
        rect(ctx, (row + x) % 5 < 2 ? '#776982' : '#675b77', left, y, right - left, 11);
        rect(ctx, '#8c7d94', left, y, right - left, 1);
      }
    }
    rect(ctx, '#30283e', 171, 65, 18, 27);
    rect(ctx, '#8c7d94', 172, 65, 16, 2);
    rect(ctx, '#30283e', 175, 62, 10, 5);
    rect(ctx, '#a792a5', 111, 30, 138, 6);
    for (let x = 113; x < 245; x += 22) {
      rect(ctx, '#83728e', x, 22, 13, 9);
      rect(ctx, '#b09eb0', x, 22, 13, 2);
    }
    for (let slot = 0; slot < count; slot++) {
      const x = position(slot, count);
      const sealed = sealedSlots && sealedSlots[slot] > 0;
      rect(ctx, '#382d43', x - 19, 4, 38, 27);
      rect(ctx, sealed ? '#5a3a4f' : '#917e91', x - 17, 6, 34, 23);
      rect(ctx, sealed ? '#291a2d' : '#392d43', x - 10, 10, 20, 18);
      rect(ctx, sealed ? '#a66b85' : '#b6a0a3', x - 21, 2, 42, 5);
      rect(ctx, '#65536c', x - 18, -1, 8, 5);
      rect(ctx, '#65536c', x + 10, -1, 8, 5);
      if (sealed) {
        rect(ctx, '#d48aa5', x - 14, 15, 28, 2);
        rect(ctx, '#d48aa5', x - 1, 7, 2, 20);
        label(ctx, `封${sealedSlots[slot]}`, x, 19, '#ffd7e5', 9);
      }
    }
    for (let side = 0; side < 2; side++) {
      steps.slice(0, -1).forEach(([x], index) => {
        const riser = steps[index + 1][1];
        const left = side ? mirror(x + 4, side) - 8 : x + 4;
        rect(ctx, '#655773', left, riser, 8, 93 - riser);
        rect(ctx, '#af9ab0', left, riser, 8, 2);
        rect(ctx, '#41374f', left + (side ? 0 : 7), riser + 2, 1, 91 - riser);
      });
    }
  }

  function drawCamp(ctx, side, occupants, now) {
    const x = side ? 278 : 10;
    const colors = side ? ['#61728b', '#a9b9c9'] : ['#895665', '#de9c8a'];
    const [roof, trim] = colors;
    rect(ctx, '#b99a83', x + 4, 58, 64, 34);
    rect(ctx, '#ddc0a0', x + 7, 61, 58, 28);
    rect(ctx, '#987e75', x + 5, 88, 62, 4);
    rect(ctx, '#be9479', x + 4, 59, 2, 33);
    rect(ctx, '#be9479', x + 66, 59, 2, 33);
    for (let row = 0; row < 6; row++) rect(ctx, roof, x + 29 - row * 5, 35 + row * 4, 14 + row * 10, 5);
    rect(ctx, trim, x + 3, 57, 66, 2);
    label(ctx, side ? '右军营' : '左军营', x + 36, 50, '#fff3db', 9);
    rect(ctx, '#554052', x + 9, 64, 54, 22);
    rect(ctx, '#917079', x + 39, 81, 22, 10);
    rect(ctx, '#d6afb1', x + 38, 79, 25, 4);
    rect(ctx, '#e8d5cb', x + 40, 77, 8, 4);
    rect(ctx, '#c88d64', x + 21, 81, 14, 3);
    rect(ctx, '#917079', x + 23, 84, 2, 6);
    rect(ctx, '#917079', x + 31, 84, 2, 6);

    let eating;
    let sleeping;
    for (const soldier of occupants) {
      if (now < soldier.eatAt) break;
      if (now < soldier.eatAt + mealTime) eating = soldier;
      else sleeping = soldier;
    }
    if (eating) {
      const color = palette[eating.color] || palette.W;
      const hand = Math.floor((now - eating.eatAt) / 250) % 2;
      rect(ctx, color.main, x + 12, 74, 9, 11);
      rect(ctx, '#ffd2a4', x + 12, 69, 8, 6);
      rect(ctx, color.dark, x + 11, 67, 10, 3);
      rect(ctx, '#ffd2a4', x + 21, 76 - hand * 3, 5, 2);
      rect(ctx, '#f0cf87', x + 26, 78, 6, 3);
      label(ctx, '吃饭', x + 23, 103, '#f0bf90', 10);
    }
    if (sleeping) {
      const color = palette[sleeping.color] || palette.W;
      rect(ctx, '#ffd2a4', x + 40, 76, 8, 5);
      rect(ctx, color.main, x + 48, 78, 13, 5);
      label(ctx, 'Z z', x + 54, 70, '#ead8ff', 9);
      label(ctx, '睡觉', x + 52, 103, '#ded1f4', 10);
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

  function paintSoldier(ctx, soldier, slot, count, now) {
    const post = [position(slot, count), 34];
    const stairs = steps.map(([x, y]) => [mirror(x, soldier.side), y]);
    let pose;
    if (soldier.phase === 'wall') {
      pose = { x: post[0], y: post[1], facing: post[0] <= fortWidth / 2 ? 1 : -1, stride: 0 };
    } else {
      const up = soldier.phase === 'up';
      const returnEnd = soldier.returnToQueue ? [80 + soldier.column * 100, 112] : [mirror(45, soldier.side), 89];
      const path = up ? [[80 + soldier.column * 100, 112], ...stairs, post]
        : [post, ...stairs.reverse(), returnEnd];
      pose = walk(path, Math.max(0, Math.min(1, (now - soldier.since) / (up ? climbTime : descentTime))));
    }
    const { x, y, facing, stride } = pose;
    ctx.save();
    ctx.translate(x, y - 20);
    ctx.scale(facing, 1);
    paintArcher((color, dx, dy, w, h) => rect(ctx, color, (dx - 8) * 1.35, dy * 1.35, w * 1.35, h * 1.35), soldier.color, stride);
    ctx.restore();
    if (soldier.phase === 'wall') {
      const badge = archerBadge(soldier);
      const tone = palette[soldier.color] || palette.W;
      label(ctx, badge ? `${badge}${soldier.count}` : `${soldier.count}`, x, y - 24, tone.light, 9);
    }
  }

  function paintGarrison(ctx, run, now) {
    drawMasonry(ctx, run.walls.length, run.sealedSlots);
    run.camps.forEach((camp, side) => drawCamp(ctx, side, camp, now));
    run.walls.forEach((soldier, slot) => {
      if (soldier) paintSoldier(ctx, soldier, slot, run.walls.length, now);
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
      const tone = palette[arrow.color] || palette.W;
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
      const tone = palette[impact.color] || palette.W;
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

  const garrison = { fortWidth, fortHeight, paintGarrison, paintShot, shotOrigin, paintConfetti };
  if (isModule) module.exports = garrison;
  else window.PrincessGarrison = garrison;
}());
