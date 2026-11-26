(function () {
  'use strict';

  const pixelScale = 2;
  const climbTime = 1550;
  const descentTime = 1500;
  const flightTime = 320;
  const shotPause = 260;
  const mealTime = 1750;
  const impactTime = 220;
  const levels = [];
  const isModule = typeof module === 'object' && module.exports;

  function loadLevels(config) {
    levels.push(...config.map((level) => ({
      ...level,
      turns: level.turns === null ? Infinity : level.turns,
      rows: level.rows.flatMap((row) => {
        const expanded = [...row].map((pixel) => pixel.repeat(pixelScale)).join('');
        return Array(pixelScale).fill(expanded);
      }),
      tileSize: level.tileSize * pixelScale
    })));
  }

  if (typeof wx !== 'undefined' && wx.getFileSystemManager) {
    const contents = wx.getFileSystemManager().readFileSync('levels.json', 'utf8');
    loadLevels(JSON.parse(contents));
  } else if (isModule) {
    loadLevels(require('../levels.json'));
  } else {
    window.levelsReady = window.levelsReady.then(loadLevels);
  }

  const palette = {
    R: { name: '红弓手', light: '#ffb5a5', main: '#e98174', dark: '#793e50' },
    G: { name: '绿弓手', light: '#c3e5a3', main: '#84be92', dark: '#406b5b' },
    B: { name: '蓝弓手', light: '#b7d4ff', main: '#8faee2', dark: '#485884' },
    Y: { name: '金弓手', light: '#fff0a8', main: '#dfad61', dark: '#775533' },
    V: { name: '紫弓手', light: '#ead2ff', main: '#b57bd7', dark: '#68457f' }
  };

  function createRun(index) {
    const level = levels[index];
    const cells = level.rows.map((row) => [...row]);
    const queues = level.queues.map((queue) => queue.map((archer) => ({ ...archer })));
    return {
      index, level, cells, queues, selected: 0, whole: false, walls: Array(level.slots).fill(null), camps: [[], []],
      turns: level.turns, count: cells.flat().filter(isPixel).length,
      removed: 0, deployments: 0, arrows: [], impacts: [], busy: false, won: false, wonAt: null
    };
  }

  function isPixel(value) {
    return value !== '.' && value !== '-';
  }

  function findTarget(cells, color, arrows) {
    let target = null;
    for (let x = 0; x < cells[0].length; x++) {
      for (let y = cells.length - 1; y >= 0; y--) {
        const pixel = cells[y][x];
        if (!isPixel(pixel)) continue;
        if (pixel.toUpperCase() === color && !arrows.some((arrow) => arrow.x === x && arrow.y === y) && (!target || y > target.y)) {
          target = { x, y };
        }
        break;
      }
    }
    return target;
  }

  function rotateTile(cells, origin, size, clockwise) {
    const previous = cells.slice(origin.y, origin.y + size).map((row) => row.slice(origin.x, origin.x + size));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nextX = clockwise ? size - 1 - y : y;
        const nextY = clockwise ? x : size - 1 - x;
        cells[origin.y + nextY][origin.x + nextX] = previous[y][x];
      }
    }
  }

  function canDeploy(run, column) {
    return !run.busy && run.removed < run.count && Boolean(run.queues[column]?.length) && run.walls.includes(null);
  }

  function deployArcher(run, column, now) {
    if (!canDeploy(run, column)) return false;
    const slot = run.walls.indexOf(null);
    const archer = run.queues[column].shift();
    const order = run.deployments++;
    run.walls[slot] = { ...archer, column, side: column === 1 ? order % 2 : column / 2, order, phase: 'up', since: now };
    return true;
  }

  function canRotate(run) {
    return run.level.canRotate && !run.busy && !run.won && run.turns > 0 && !run.arrows.length;
  }

  function recallArcher(run, slot, now) {
    const archer = run.walls[slot];
    if (!archer || archer.phase !== 'wall' || run.busy || run.arrows.some((arrow) => arrow.slot === slot)) return false;
    archer.phase = 'down';
    archer.since = now;
    archer.returnToQueue = true;
    return true;
  }

  function rotateBoard(run, clockwise) {
    const { whole, cells, level, selected } = run;
    const side = cells.length / level.tileSize;
    const x = selected % side;
    const y = Math.floor(selected / side);
    const origin = whole ? { x: 0, y: 0 } : { x: x * level.tileSize, y: y * level.tileSize };
    rotateTile(cells, origin, whole ? cells.length : level.tileSize, clockwise);
    if (whole) run.selected = clockwise ? x * side + side - 1 - y : (side - 1 - x) * side + y;
  }

  function landArrow(run, arrow, now) {
    const { x, y, slot, color } = arrow;
    run.cells[y][x] = '-';
    run.removed++;
    run.walls[slot].count--;
    run.impacts.push({ x, y, color, start: now, end: now + impactTime });
    run.walls[slot].nextShotAt = now + shotPause;
  }

  function advanceBattle(run, now) {
    let changed = false;
    for (const arrow of run.arrows.filter((item) => now >= item.end)) {
      landArrow(run, arrow, now);
      run.arrows.splice(run.arrows.indexOf(arrow), 1);
      changed = true;
    }
    run.impacts = run.impacts.filter((impact) => now < impact.end);
    for (const [slot, archer] of run.walls.entries()) {
      if (!archer) continue;
      if (archer.phase === 'up' && now >= archer.since + climbTime) {
        archer.phase = 'wall';
        changed = true;
      }
      if (archer.phase === 'down' && now >= archer.since + descentTime) {
        const camp = run.camps[archer.side];
        const previous = camp[camp.length - 1];
        const eatAt = previous ? Math.max(now, previous.eatAt + mealTime) : now;
        camp.push({ color: archer.color, eatAt });
        if (archer.returnToQueue && archer.count > 0) run.queues[archer.column].unshift({ color: archer.color, count: archer.count });
        run.walls[slot] = null;
        changed = true;
      }
      if (archer.phase !== 'wall' || run.arrows.some((arrow) => arrow.slot === slot)) continue;
      const colorRemaining = run.cells.some((row) => row.some((pixel) => pixel.toUpperCase() === archer.color));
      if (!archer.count || !colorRemaining) {
        archer.phase = 'down';
        archer.since = now;
        changed = true;
      } else if (!run.busy && now >= (archer.nextShotAt || 0)) {
        const target = findTarget(run.cells, archer.color, run.arrows);
        if (target) {
          run.arrows.push({ ...target, slot, color: archer.color, start: now, end: now + flightTime });
          changed = true;
        }
      }
    }
    if (!run.won && run.removed === run.count && run.walls.every((wall) => !wall)) {
      run.won = true;
      run.wonAt = now;
      changed = true;
    }
    return changed;
  }

  function battleAnimating(run, now) {
    return run.walls.some(Boolean) || (run.won && now < run.wonAt + 6000) || run.camps.some((camp) => camp.some(({ eatAt }) => now < eatAt + mealTime));
  }

  function battleStatus(run) {
    if (run.won) return `${run.level.princess}获救！`;
    if (run.removed === run.count) return '方块已清除，弓手正下楼回营。';
    if (run.walls.every(Boolean)) return '箭楼已满，可旋转棋盘或点箭楼召回弓手。';
    if (run.walls.some(Boolean)) return '弓手射击每列最前方的同色方块。';
    return run.deployments ? '点选任意一列最前面的弓手。' : run.level.hint;
  }

  function paintCrown(rect) {
    rect('#f2bb78', 2, 4, 2, 7);
    rect('#f2bb78', 12, 4, 2, 7);
    rect('#ffda93', 7, 2, 2, 9);
    rect('#ffda93', 4, 6, 8, 5);
    rect('#ebb579', 3, 11, 10, 2);
    rect('#e37689', 7, 7, 2, 2);
    rect('#fff1be', 4, 10, 8, 1);
  }

  function paintLandscape(rect) {
    const bands = ['#241a38', '#2c2143', '#372849', '#4c3154', '#65405c', '#805067', '#9f6574', '#b37a84'];
    bands.forEach((color, i) => rect(color, 0, i * 20, 320, 20));
    let seed = 694;
    for (let i = 0; i < 39; i++) {
      seed = (seed * 16807) % 2147483647;
      const x = seed % 313;
      const y = Math.floor(seed / 313) % 107;
      rect(i % 6 === 0 ? '#ecd0ae' : '#b496b1', x, y, i % 6 === 0 ? 2 : 1, 1);
    }
    rect('#e9ac95', 245, 35, 20, 35);
    rect('#e9ac95', 238, 42, 34, 21);
    rect('#f3c5a2', 241, 42, 28, 13);
    rect('#f3c5a2', 246, 37, 18, 5);
    rect('#d6968e', 242, 60, 26, 5);
    rect('#855c77', 223, 53, 19, 2);
    rect('#855c77', 269, 57, 14, 2);

    const hills = [[0, 111, 35, 69], [19, 102, 32, 78], [38, 115, 61, 65], [78, 125, 67, 55], [214, 120, 55, 60], [258, 104, 62, 76]];
    hills.forEach(([x, y, w, h]) => rect('#5e4568', x, y, w, h));
    rect('#372d4d', 0, 143, 320, 37);
    rect('#27233e', 0, 154, 320, 26);

    const towers = [[9, 105, 30], [42, 120, 23], [259, 115, 24], [285, 99, 28]];
    towers.forEach(([x, y, w]) => {
      rect('#2a253f', x, y, w, 180 - y);
      rect('#413454', x + 3, y + 8, 4, 56);
      for (let top = x; top < x + w - 2; top += 8) rect('#2a253f', top, y - 5, 5, 6);
      rect('#775877', x + 10, y + 12, 4, 7);
      rect('#bc877d', x + 10, y + 14, 2, 4);
    });
    rect('#3c304f', 73, 153, 174, 7);
    for (let x = 77; x < 243; x += 13) rect('#3c304f', x, 150, 7, 3);
    rect('#241d39', 0, 164, 320, 16);
    for (let i = 0; i < 22; i++) rect('#3d2f50', (i * 89 + 10) % 319, 166 + (i % 4) * 3, 3, 1);
  }

  function paintArcher(rect, color, stride = 0) {
    const { light, main, dark } = palette[color];
    rect(dark, 3, 3, 7, 9);
    rect(main, 4, 2, 5, 3);
    rect(light, 5, 1, 3, 1);
    rect(light, 3, 4, 8, 1);
    rect('#ffcc9c', 5, 5, 5, 3);
    rect('#3d2944', 8, 5, 1, 1);
    rect(main, 4, 8, 7, 4);
    rect('#ffcc9c', 10, 8, 2, 2);
    rect('#2b233c', 4 - stride, 12, 2, 3);
    rect('#2b233c', 8 + stride, 12, 2, 3);
    rect('#946049', 12, 3, 1, 2);
    rect('#bd8252', 13, 5, 1, 6);
    rect('#946049', 12, 11, 1, 2);
    rect('#f1d2a5', 11, 5, 1, 7);
  }

  function paintPrincess(rect, level, index) {
    const designs = [
      ['#854052', '#ad516d', '#ffd7a4'],
      ['#423160', '#7359a4', '#e4d6ff'],
      ['#374a73', '#5474ad', '#ffebaa'],
      ['#613345', '#b4774e', '#ffe19c'],
      ['#523659', '#a74979', '#ffd3dd'],
      ['#8d424e', '#bc5d55', '#fff0a6'],
      ['#454d81', '#617eac', '#ccf2ff']
    ];
    const [hair, shadow, trim] = designs[index];
    [[3, 9], [25, 12], [5, 22], [26, 24]].forEach(([x, y]) => {
      rect(trim, x, y - 1, 1, 3);
      rect(trim, x - 1, y, 3, 1);
    });
    rect('#302238', 5, 31, 20, 2);
    rect('#ffefce55', 8, 31, 14, 1);
    rect(hair, 8, 7, 14, index % 2 === 0 ? 15 : 13);
    rect(hair, 7, 10, 2, index % 2 === 0 ? 11 : 7);
    rect(hair, 21, 10, 2, index % 2 === 0 ? 11 : 7);
    rect('#ffcf9e', 10, 9, 10, 8);
    rect('#f4b990', 12, 16, 6, 2);
    rect(hair, 10, 9, 4, 2);
    rect(hair, 17, 9, 3, 2);
    rect('#37233d', 12, 12, 1, 2);
    rect('#37233d', 17, 12, 1, 2);
    rect('#e68184', 11, 14, 2, 1);
    rect('#e68184', 17, 14, 2, 1);
    rect('#b86075', 14, 15, 2, 1);
    rect(level.dress, 10, 18, 10, 7);
    rect(level.dress, 8, 23, 14, 5);
    rect(shadow, 6, 27, 18, 4);
    rect(level.dress, 9, 26, 12, 3);
    rect(trim, 8, 29, 14, 1);
    rect(trim, 11, 22, 8, 1);
    rect('#f4bd99', 8, 20, 2, 4);
    rect('#f4bd99', 20, 19, 2, 5);
    rect(trim, 14, 18, 2, 2);
    if (index === 0) {
      rect('#df6875', 10, 3, 10, 2);
      rect('#ef8f91', 8, 5, 14, 3);
      rect('#fff1d2', 10, 5, 2, 2);
      rect('#fff1d2', 17, 4, 2, 2);
      rect('#fee3b1', 9, 8, 12, 1);
    } else {
      rect(trim, 9, 6, 12, 2);
      rect(trim, 9, 4, 2, 2);
      rect(trim, 19, 4, 2, 2);
      rect(trim, 14, index === 1 ? 2 : 1, 2, 5);
      rect(level.dress, 14, 6, 2, 1);
      const accent = index === 1 || index === 4 ? 22 : 7;
      rect(trim, accent, 8, 2, 4);
      if (index === 5 || index === 6) {
        rect(shadow, 6, 23, 2, 5);
        rect(shadow, 22, 23, 2, 5);
      }
    }
  }

  const puzzle = {
    levels, palette, pixelScale, climbTime, descentTime, mealTime,
    createRun, isPixel, canDeploy, deployArcher, recallArcher, canRotate, rotateBoard, advanceBattle, battleAnimating, battleStatus,
    paintCrown, paintLandscape, paintArcher, paintPrincess
  };
  if (typeof module === 'object' && module.exports) module.exports = puzzle;
  else window.PrincessPuzzle = puzzle;
}());
