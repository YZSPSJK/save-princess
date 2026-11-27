(function () {
  'use strict';

  const pixelScale = 2;
  const climbTime = 480;
  const descentTime = 440;
  const flightTime = 155;
  const shotPause = 70;
  const mealTime = 1200;
  const impactTime = 180;
  const rotateDuration = 420;
  const STORAGE_KEY = 'save_princess_completed_v2';
  const levels = [];
  const isModule = typeof module === 'object' && module.exports;

  const shieldCW = { N: 'E', E: 'S', S: 'W', W: 'N' };
  const shieldCCW = { N: 'W', W: 'S', S: 'E', E: 'N' };

  function loadLevels(config) {
    levels.length = 0;
    levels.push(...config.map((level) => ({
      ...level,
      turns: level.turns === null || level.turns === undefined ? Infinity : level.turns,
      recalls: level.recalls === undefined ? 1 : level.recalls,
      fogVisible: level.fogVisible || null,
      lockedTiles: level.lockedTiles || [],
      guides: level.guides || [],
      counter: level.counter || null,
      rawRows: level.rows,
      rawTileSize: level.tileSize,
      tileSize: level.tileSize * pixelScale
    })));
  }

  if (typeof wx !== 'undefined' && wx.getFileSystemManager) {
    const contents = wx.getFileSystemManager().readFileSync('levels.json', 'utf8');
    loadLevels(JSON.parse(contents));
  } else if (isModule) {
    loadLevels(require('../levels.json'));
  } else if (typeof window !== 'undefined' && window.levelsReady) {
    window.levelsReady = window.levelsReady.then(loadLevels);
  }

  const palette = {
    R: { name: '浅红弓手', light: '#ffba9a', main: '#ee826f', dark: '#5f2a3c', text: '#5f2a3c' },
    r: { name: '深红弓手', light: '#f4a3b5', main: '#8e354a', dark: '#3b121e', text: '#fff0f3' },
    G: { name: '浅绿弓手', light: '#c3f2b9', main: '#91d3a2', dark: '#263e3a', text: '#263e3a' },
    g: { name: '深绿弓手', light: '#98e2c4', main: '#315d4f', dark: '#142b24', text: '#e8fff5' },
    B: { name: '浅蓝弓手', light: '#c0dcff', main: '#8fb6ed', dark: '#344277', text: '#344277' },
    b: { name: '深蓝弓手', light: '#a8c4ff', main: '#3d518c', dark: '#1b2447', text: '#eef4ff' },
    Y: { name: '浅金弓手', light: '#fff0a8', main: '#eec672', dark: '#634730', text: '#634730' },
    y: { name: '深金弓手', light: '#f6d49c', main: '#8b6036', dark: '#3d2712', text: '#fff4e0' },
    V: { name: '浅紫弓手', light: '#ecd1fc', main: '#c294de', dark: '#513763', text: '#513763' },
    v: { name: '深紫弓手', light: '#d8b4f8', main: '#5f3d7a', dark: '#2c183d', text: '#f5ebff' },
    W: { name: '虹弓手', light: '#fff6d6', main: '#f3b972', dark: '#5b396c', text: '#5b396c' }
  };

  function archerBadge(archer) {
    if (!archer) return '';
    if (archer.type === 'bomb') return '爆';
    if (archer.type === 'pierce') return '穿';
    if (archer.type === 'wild' || archer.color === 'W') return '虹';
    return '';
  }

  function archerTypeLabel(archer) {
    if (!archer) return '';
    if (archer.type === 'bomb') return '爆破';
    if (archer.type === 'pierce') return '穿透';
    if (archer.type === 'wild' || archer.color === 'W') return '万能';
    return '';
  }

  function loadCompleted() {
    const result = new Set();
    try {
      let raw = null;
      if (typeof wx !== 'undefined' && wx.getStorageSync) {
        raw = wx.getStorageSync(STORAGE_KEY);
      } else if (typeof localStorage !== 'undefined') {
        raw = localStorage.getItem(STORAGE_KEY);
      }
      if (raw) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) parsed.forEach((n) => result.add(Number(n)));
      }
    } catch (_) {}
    return result;
  }

  function saveCompleted(set) {
    try {
      const data = JSON.stringify([...set]);
      if (typeof wx !== 'undefined' && wx.setStorageSync) {
        wx.setStorageSync(STORAGE_KEY, data);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, data);
      }
    } catch (_) {}
  }

  function buildCells(level) {
    const armorSet = new Set((level.armored || []).map(([x, y]) => `${x},${y}`));
    const frozenSet = new Set((level.frozen || []).map(([x, y]) => `${x},${y}`));
    const shieldMap = new Map((level.shields || []).map(([x, y, dir]) => [`${x},${y}`, dir]));
    const timerMap = new Map((level.timers || []).map(([x, y, steps]) => [`${x},${y}`, steps]));

    const rawRows = level.rawRows;
    const size = rawRows.length * pixelScale;
    const cells = Array.from({ length: size }, () => Array(size));

    for (let ry = 0; ry < rawRows.length; ry++) {
      for (let rx = 0; rx < rawRows[ry].length; rx++) {
        const ch = rawRows[ry][rx];
        const key = `${rx},${ry}`;
        const armored = armorSet.has(key);
        const frozen = frozenSet.has(key);
        const shield = shieldMap.get(key) || null;
        const timer = timerMap.has(key) ? timerMap.get(key) : null;

        for (let dy = 0; dy < pixelScale; dy++) {
          for (let dx = 0; dx < pixelScale; dx++) {
            const x = rx * pixelScale + dx;
            const y = ry * pixelScale + dy;
            if (ch === '.' || ch === '-') {
              cells[y][x] = {
                color: null, detail: false, gap: ch === '.',
                hp: 0, maxHp: 0, frozen: false, shield: null, timer: null
              };
            } else {
              const hp = armored ? 2 : 1;
              cells[y][x] = {
                color: ch,
                detail: false,
                gap: false,
                hp,
                maxHp: hp,
                frozen,
                shield,
                timer
              };
            }
          }
        }
      }
    }
    return cells;
  }

  function isPixel(value) {
    if (!value) return false;
    if (typeof value === 'string') return value !== '.' && value !== '-';
    return Boolean(value.color && value.hp > 0);
  }

  function isTileLocked(run, tileIndex) {
    return Boolean(run.lockedTiles && run.lockedTiles.includes(tileIndex));
  }

  function firstUnlockedTile(lockedTiles, side) {
    const total = side * side;
    for (let i = 0; i < total; i++) {
      if (!lockedTiles || !lockedTiles.includes(i)) return i;
    }
    return 0;
  }

  function createRun(index) {
    const level = levels[index];
    const cells = buildCells(level);
    const side = cells.length / level.tileSize;
    const queues = level.queues.map((queue) => queue.map((archer) => ({
      color: archer.color,
      count: archer.count,
      type: archer.type || (archer.color === 'W' ? 'wild' : 'normal')
    })));
    const count = cells.flat().filter(isPixel).length;
    const lockedTiles = [...(level.lockedTiles || [])];
    const selected = firstUnlockedTile(lockedTiles, side);
    const whole = side > 1 && lockedTiles.length >= side * side;

    return {
      index, level, cells, queues, lockedTiles,
      selected, whole,
      walls: Array(level.slots).fill(null),
      sealedSlots: Array(level.slots).fill(0),
      camps: [[], []],
      turns: level.turns,
      recalls: level.recalls,
      count,
      removed: 0,
      deployments: 0,
      arrows: [],
      impacts: [],
      busy: false,
      pendingRotate: null,
      won: false,
      wonAt: null,
      lost: false,
      lostAt: null,
      lostReason: '',
      guideIndex: 0,
      triggeredCounters: [],
      banner: null
    };
  }

  function currentGuide(run) {
    if (!run || run.won || run.lost) return null;
    if (!run.level.guides || run.guideIndex >= run.level.guides.length) return null;
    return run.level.guides[run.guideIndex];
  }

  function matchGuideAction(expected, actual) {
    if (!expected) return true;
    if (expected === actual) return true;
    if (expected === 'deploy:any' && actual.startsWith('deploy:')) return true;
    if (expected === 'recall:any' && actual.startsWith('recall:')) return true;
    if (expected === 'tile:any' && actual.startsWith('tile:')) return true;
    if (expected === 'turn:any' && (actual === 'turn:left' || actual === 'turn:right')) return true;
    if (expected === 'turn-whole:any' && (actual === 'turn-whole:left' || actual === 'turn-whole:right')) return true;
    return false;
  }

  function matchTurnGuide(expected, whole, selected, clockwise) {
    if (!expected) return true;
    if (expected === 'turn:any') return true;
    if (expected === 'turn:right') return clockwise === true;
    if (expected === 'turn:left') return clockwise === false;
    if (expected === 'turn-whole:any') return Boolean(whole);
    if (expected === 'turn-whole:right') return Boolean(whole) && clockwise === true;
    if (expected === 'turn-whole:left') return Boolean(whole) && clockwise === false;
    if (expected.startsWith('turn-tile:')) {
      const targetIdx = Number(expected.split(':')[1]);
      return !whole && selected === targetIdx;
    }
    return false;
  }

  function isActionAllowed(run, actionKey) {
    const guide = currentGuide(run);
    if (!guide) return true;
    return matchGuideAction(guide.action, actionKey);
  }

  function advanceGuide(run, actionKey) {
    const guide = currentGuide(run);
    if (!guide) return false;
    if (matchGuideAction(guide.action, actionKey)) {
      run.guideIndex++;
      return true;
    }
    return false;
  }

  function advanceTurnGuide(run, clockwise) {
    const guide = currentGuide(run);
    if (!guide) return false;
    if (matchTurnGuide(guide.action, run.whole, run.selected, clockwise)) {
      run.guideIndex++;
      return true;
    }
    return false;
  }

  function acknowledgeGuide(run) {
    return advanceGuide(run, 'ack');
  }

  function canHitCell(cell, archer, arrows, x, y) {
    if (!isPixel(cell)) return false;
    if (cell.frozen) return false;
    if (cell.shield && cell.shield !== 'S') return false;
    const isWild = archer.type === 'wild' || archer.color === 'W';
    if (!isWild && cell.color !== archer.color) return false;
    const pendingHits = arrows.filter((a) => a.x === x && a.y === y).length;
    return pendingHits < cell.hp;
  }

  function findTarget(cells, archer, arrows) {
    const isPierce = archer.type === 'pierce';
    let target = null;
    for (let x = 0; x < cells[0].length; x++) {
      for (let y = cells.length - 1; y >= 0; y--) {
        const cell = cells[y][x];
        if (!isPixel(cell)) continue;
        if (canHitCell(cell, archer, arrows, x, y)) {
          if (!target || y > target.y) target = { x, y };
          break;
        }
        if (!isPierce) break;
      }
    }
    return target;
  }

  function rotateTile(cells, origin, size, clockwise) {
    const previous = cells.slice(origin.y, origin.y + size).map((row) => row.slice(origin.x, origin.x + size));
    const map = clockwise ? shieldCW : shieldCCW;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nextX = clockwise ? size - 1 - y : y;
        const nextY = clockwise ? x : size - 1 - x;
        const cell = previous[y][x];
        if (cell.shield) cell.shield = map[cell.shield];
        cells[origin.y + nextY][origin.x + nextX] = cell;
      }
    }
  }

  function openSlotIndex(run) {
    for (let i = 0; i < run.walls.length; i++) {
      if (!run.walls[i] && !(run.sealedSlots[i] > 0)) return i;
    }
    return -1;
  }

  function canDeploy(run, column) {
    if (run.busy || run.won || run.lost || run.removed >= run.count) return false;
    if (!run.queues[column]?.length) return false;
    if (openSlotIndex(run) === -1) return false;
    return isActionAllowed(run, `deploy:${column}`);
  }

  function tickTimers(run, now, decrementSeals) {
    if (decrementSeals) {
      for (let i = 0; i < run.sealedSlots.length; i++) {
        if (run.sealedSlots[i] > 0) run.sealedSlots[i]--;
      }
    }
    let exploded = false;
    for (let y = 0; y < run.cells.length; y++) {
      for (let x = 0; x < run.cells[y].length; x++) {
        const cell = run.cells[y][x];
        if (isPixel(cell) && cell.timer !== null) {
          cell.timer--;
          if (cell.timer <= 0) exploded = true;
        }
      }
    }
    if (exploded && !run.won) {
      run.lost = true;
      run.lostAt = now;
      run.lostReason = '倒计时炸弹引爆！未能在归零前清除。';
      run.banner = { text: run.lostReason, until: now + 4000 };
    }
  }

  function deployArcher(run, column, now) {
    if (!canDeploy(run, column)) return false;
    const slot = openSlotIndex(run);
    const archer = run.queues[column].shift();
    const order = run.deployments++;
    run.walls[slot] = {
      ...archer,
      column,
      side: column === 1 ? order % 2 : column / 2,
      order,
      phase: 'up',
      since: now
    };
    advanceGuide(run, `deploy:${column}`);
    tickTimers(run, now, true);
    return true;
  }

  function canSelectTile(run, index) {
    if (!run.level.canRotate || run.busy || run.won || run.lost || run.turns <= 0) return false;
    if (isTileLocked(run, index)) return false;
    return isActionAllowed(run, `tile:${index}`);
  }

  function selectTile(run, index) {
    if (!canSelectTile(run, index)) return false;
    run.selected = index;
    run.whole = false;
    advanceGuide(run, `tile:${index}`);
    return true;
  }

  function canSetScope(run, whole) {
    if (!run.level.canRotate || run.busy || run.won || run.lost || run.turns <= 0) return false;
    return isActionAllowed(run, whole ? 'scope:whole' : 'scope:single');
  }

  function setRotateScope(run, whole) {
    if (!canSetScope(run, whole)) return false;
    if (!whole && isTileLocked(run, run.selected)) {
      const side = run.cells.length / run.level.tileSize;
      run.selected = firstUnlockedTile(run.lockedTiles, side);
    }
    run.whole = whole;
    advanceGuide(run, whole ? 'scope:whole' : 'scope:single');
    return true;
  }

  function canStartGestureRotate(run, whole, tileIndex = run.selected) {
    if (!run.level.canRotate || run.busy || run.won || run.lost || run.turns <= 0 || run.pendingRotate) return false;
    const side = run.cells.length / run.level.tileSize;
    const effectiveWhole = side > 1 && Boolean(whole);
    if (!effectiveWhole && side > 1 && isTileLocked(run, tileIndex)) return false;
    const guide = currentGuide(run);
    if (!guide) return true;
    return matchTurnGuide(guide.action, effectiveWhole, tileIndex, true)
      || matchTurnGuide(guide.action, effectiveWhole, tileIndex, false);
  }

  function beginGestureRotate(run, whole, tileIndex = run.selected) {
    if (!canStartGestureRotate(run, whole, tileIndex)) return false;
    const side = run.cells.length / run.level.tileSize;
    run.whole = side > 1 && Boolean(whole);
    if (!run.whole) run.selected = tileIndex;
    return true;
  }

  function canRotate(run, clockwise) {
    if (!run.level.canRotate || run.busy || run.won || run.lost || run.turns <= 0 || run.pendingRotate) return false;
    const side = run.cells.length / run.level.tileSize;
    if (!run.whole && side > 1 && isTileLocked(run, run.selected)) return false;
    const guide = currentGuide(run);
    if (!guide) return true;
    if (clockwise === true || clockwise === false) {
      return matchTurnGuide(guide.action, run.whole, run.selected, clockwise);
    }
    return matchTurnGuide(guide.action, run.whole, run.selected, true)
      || matchTurnGuide(guide.action, run.whole, run.selected, false);
  }

  function canRecall(run, slot) {
    const archer = run.walls[slot];
    if (!archer || archer.phase !== 'wall' || run.busy || run.won || run.lost || run.recalls <= 0) return false;
    if (run.arrows.some((arrow) => arrow.slot === slot)) return false;
    return isActionAllowed(run, `recall:${slot}`);
  }

  function recallArcher(run, slot, now) {
    if (!canRecall(run, slot)) return false;
    const archer = run.walls[slot];
    archer.phase = 'down';
    archer.since = now;
    archer.returnToQueue = true;
    run.recalls--;
    advanceGuide(run, `recall:${slot}`);
    return true;
  }

  function rotateBoard(run, clockwise, now = Date.now(), skipGuide = false) {
    const { whole, cells, level, selected } = run;
    const side = cells.length / level.tileSize;
    const x = selected % side;
    const y = Math.floor(selected / side);
    const origin = whole ? { x: 0, y: 0 } : { x: x * level.tileSize, y: y * level.tileSize };
    rotateTile(cells, origin, whole ? cells.length : level.tileSize, clockwise);
    if (whole && side > 1) {
      run.selected = clockwise ? x * side + side - 1 - y : (side - 1 - x) * side + y;
      if (run.lockedTiles && run.lockedTiles.length) {
        run.lockedTiles = run.lockedTiles.map((idx) => {
          const lx = idx % side;
          const ly = Math.floor(idx / side);
          return clockwise ? lx * side + side - 1 - ly : (side - 1 - lx) * side + ly;
        });
      }
    }
    if (!skipGuide) {
      advanceTurnGuide(run, clockwise);
      tickTimers(run, now, false);
    }
  }

  function unfreezeNeighbors(cells, x, y) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (ny >= 0 && ny < cells.length && nx >= 0 && nx < cells[0].length) {
        const neighbor = cells[ny][nx];
        if (neighbor && neighbor.frozen) neighbor.frozen = false;
      }
    }
  }

  function damageCell(run, x, y, impactColor, now, splash) {
    if (y < 0 || y >= run.cells.length || x < 0 || x >= run.cells[0].length) return;
    const cell = run.cells[y][x];
    if (!isPixel(cell)) return;
    if (splash && cell.frozen) cell.frozen = false;
    cell.hp--;
    if (cell.hp <= 0) {
      cell.color = null;
      cell.detail = false;
      cell.hp = 0;
      cell.maxHp = 0;
      cell.frozen = false;
      cell.shield = null;
      cell.timer = null;
      run.removed++;
      unfreezeNeighbors(run.cells, x, y);
      run.impacts.push({ x, y, color: impactColor, start: now, end: now + impactTime, splash: Boolean(splash) });
    } else {
      run.impacts.push({ x, y, color: impactColor, start: now, end: now + impactTime, crack: true });
    }
  }

  function triggerCounter(run, now) {
    const counter = run.level.counter;
    if (!counter || !counter.thresholds || run.removed >= run.count) return;
    const ratio = run.removed / run.count;
    counter.thresholds.forEach((threshold, idx) => {
      if (ratio >= threshold && !run.triggeredCounters.includes(idx)) {
        run.triggeredCounters.push(idx);
        const mode = counter.type === 'mixed' ? (idx % 2 === 0 ? 'autoRotate' : 'sealSlot') : counter.type;
        if (mode === 'autoRotate') {
          const side = run.cells.length / run.level.tileSize;
          if (side === 1) {
            rotateTile(run.cells, { x: 0, y: 0 }, run.cells.length, true);
          } else {
            const candidates = [];
            for (let t = 0; t < side * side; t++) {
              if (!isTileLocked(run, t)) candidates.push(t);
            }
            const pick = candidates.length ? candidates[idx % candidates.length] : 0;
            const tx = pick % side;
            const ty = Math.floor(pick / side);
            rotateTile(run.cells, { x: tx * run.level.tileSize, y: ty * run.level.tileSize }, run.level.tileSize, true);
          }
          run.banner = { text: '怪物反制：震动旋转了棋盘！', until: now + 2600 };
        } else if (mode === 'sealSlot') {
          let targetSlot = run.walls.findIndex((w, i) => !w && !(run.sealedSlots[i] > 0));
          if (targetSlot === -1) {
            targetSlot = run.sealedSlots.findIndex((s) => s === 0);
          }
          if (targetSlot !== -1 && run.walls.length > 1) {
            run.sealedSlots[targetSlot] = counter.sealDuration || 2;
            run.banner = { text: `怪物反制：${targetSlot + 1} 号箭楼被封印 2 回合！`, until: now + 2600 };
          }
        }
      }
    });
  }

  function landArrow(run, arrow, now) {
    const { x, y, slot, color, type } = arrow;
    if (run.walls[slot]) {
      run.walls[slot].count = Math.max(0, run.walls[slot].count - 1);
      run.walls[slot].nextShotAt = now + shotPause;
    }
    damageCell(run, x, y, color, now, false);
    if (type === 'bomb') {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          damageCell(run, x + dx, y + dy, color, now, true);
        }
      }
    }
    triggerCounter(run, now);
  }

  function hasRemainingTargetColor(run, archer) {
    if (archer.type === 'wild' || archer.color === 'W') return run.removed < run.count;
    return run.cells.some((row) => row.some((cell) => isPixel(cell) && cell.color === archer.color));
  }

  function checkDefeat(run, now) {
    if (run.won || run.lost || run.busy || run.pendingRotate || run.arrows.length > 0) return;
    if (run.walls.some((w) => w && w.phase !== 'wall')) return;
    const allQueuesEmpty = run.queues.every((q) => q.length === 0);
    const allWallsEmpty = run.walls.every((w) => !w);
    if (allQueuesEmpty && allWallsEmpty && run.removed < run.count) {
      run.lost = true;
      run.lostAt = now;
      run.lostReason = '弓手已全部用尽，未能清除所有方块！';
      run.banner = { text: run.lostReason, until: now + 4000 };
      return;
    }
    if (openSlotIndex(run) === -1 && run.walls.some(Boolean)) {
      const anyCanShoot = run.walls.some((archer) => archer && archer.phase === 'wall' && archer.count > 0 && findTarget(run.cells, archer, run.arrows));
      if (!anyCanShoot) {
        const canTurnNow = run.level.canRotate && run.turns > 0;
        const canRecallNow = run.recalls > 0 && run.walls.some((w) => w && w.phase === 'wall');
        if (!canTurnNow && !canRecallNow) {
          run.lost = true;
          run.lostAt = now;
          run.lostReason = '箭楼已满且无法射击，也没有剩余旋转或撤退令！';
          run.banner = { text: run.lostReason, until: now + 4000 };
        }
      }
    }
  }

  function advanceBattle(run, now) {
    let changed = false;
    for (const arrow of run.arrows.filter((item) => now >= item.end)) {
      landArrow(run, arrow, now);
      run.arrows.splice(run.arrows.indexOf(arrow), 1);
      changed = true;
    }
    run.impacts = run.impacts.filter((impact) => now < impact.end);
    if (run.banner && now >= run.banner.until) {
      run.banner = null;
      changed = true;
    }
    for (const [slot, archer] of run.walls.entries()) {
      if (!archer) continue;
      if (archer.phase === 'up' && now >= archer.since + climbTime) {
        archer.phase = 'wall';
        changed = true;
      }
      if (archer.phase === 'down' && now >= archer.since + descentTime) {
        if (archer.returnToQueue && archer.count > 0) {
          run.queues[archer.column].unshift({ color: archer.color, count: archer.count, type: archer.type });
        } else {
          const camp = run.camps[archer.side];
          const previous = camp[camp.length - 1];
          const eatAt = previous ? Math.max(now, previous.eatAt + mealTime) : now;
          camp.push({ color: archer.color, eatAt });
        }
        run.walls[slot] = null;
        changed = true;
      }
      if (archer.phase !== 'wall' || run.arrows.some((arrow) => arrow.slot === slot)) continue;
      const colorRemaining = hasRemainingTargetColor(run, archer);
      if (!archer.count || !colorRemaining) {
        archer.phase = 'down';
        archer.since = now;
        changed = true;
      } else if (!run.busy && !run.pendingRotate && !run.lost && now >= (archer.nextShotAt || 0)) {
        const target = findTarget(run.cells, archer, run.arrows);
        if (target) {
          run.arrows.push({
            ...target, slot, color: archer.color, type: archer.type,
            start: now, end: now + flightTime
          });
          changed = true;
        }
      }
    }
    if (!run.won && !run.lost && run.removed === run.count && run.walls.every((wall) => !wall)) {
      run.won = true;
      run.wonAt = now;
      changed = true;
    }
    checkDefeat(run, now);
    return changed;
  }

  function battleAnimating(run, now) {
    return run.walls.some(Boolean)
      || run.arrows.length > 0
      || run.impacts.length > 0
      || Boolean(run.pendingRotate)
      || (run.banner && now < run.banner.until)
      || (run.won && now < run.wonAt + 6000)
      || run.camps.some((camp) => camp.some(({ eatAt }) => now < eatAt + mealTime));
  }

  function battleStatus(run) {
    if (run.won) return `${run.level.princess}获救！`;
    if (run.lost) return run.lostReason || '挑战失败，请重开本关。';
    if (run.banner) return run.banner.text;
    const guide = currentGuide(run);
    if (guide) return guide.text;
    if (run.removed === run.count) return '方块已清除，弓手正下楼回营。';
    if (openSlotIndex(run) === -1) {
      return run.recalls > 0
        ? `箭楼已满，可旋转棋盘或用撤退令（余 ${run.recalls}）召回。`
        : '箭楼已满且无撤退令，请旋转棋盘创造射击机会。';
    }
    if (run.walls.some(Boolean)) return '弓手射击每列最前方的可击中同色方块。';
    return run.deployments ? '点选任意一列最前面的弓手。' : run.level.hint;
  }

  const princessHelpLines = [
    '勇士救救我！',
    '快打败这只怪物！',
    '这里好黑，我好害怕…',
    '拜托了，快放我出去！',
    '加油呀勇士，我相信你！',
    '怪物一直守在门口…',
    '小心它的机关和陷阱！',
    '一定要平安救出我呀！'
  ];

  const princessThanksLines = [
    '谢谢你，勇敢的骑士！',
    '我就知道你会来救我！',
    '太棒了，怪物逃跑了！',
    '你是最厉害的勇士！',
    '终于自由啦，多亏有你！',
    '这份恩情我永生难忘！'
  ];

  function paintMonsterSprite(rect, level) {
    if (!level || !level.rawRows) return;
    const rows = level.rawRows;
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const ch = rows[y][x];
        if (ch === '.' || ch === '-') continue;
        const tone = palette[ch] || palette.W;
        rect(tone.main, x, y, 1, 1);
      }
    }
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
    const tone = palette[color] || palette.W;
    const { light, main, dark } = tone;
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
    const [hair, shadow, trim] = designs[index % designs.length];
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
    if (index % 7 === 0) {
      rect('#df6875', 10, 3, 10, 2);
      rect('#ef8f91', 8, 5, 14, 3);
      rect('#fff1d2', 10, 5, 2, 2);
      rect('#fff1d2', 17, 4, 2, 2);
      rect('#fee3b1', 9, 8, 12, 1);
    } else {
      rect(trim, 9, 6, 12, 2);
      rect(trim, 9, 4, 2, 2);
      rect(trim, 19, 4, 2, 2);
      rect(trim, 14, index % 2 === 1 ? 2 : 1, 2, 5);
      rect(level.dress, 14, 6, 2, 1);
      const accent = index % 3 === 1 ? 22 : 7;
      rect(trim, accent, 8, 2, 4);
      if (index % 7 >= 5) {
        rect(shadow, 6, 23, 2, 5);
        rect(shadow, 22, 23, 2, 5);
      }
    }
  }

  const puzzle = {
    levels, palette, pixelScale, climbTime, descentTime, mealTime, rotateDuration,
    archerBadge, archerTypeLabel, loadCompleted, saveCompleted,
    createRun, isPixel, isTileLocked,
    currentGuide, isActionAllowed, advanceGuide, acknowledgeGuide,
    canDeploy, deployArcher, canRecall, recallArcher,
    canSelectTile, selectTile, canSetScope, setRotateScope,
    canStartGestureRotate, beginGestureRotate,
    canRotate, rotateBoard, advanceBattle, battleAnimating, battleStatus,
    paintCrown, paintLandscape, paintArcher, paintPrincess,
    paintMonsterSprite, princessHelpLines, princessThanksLines
  };
  if (typeof module === 'object' && module.exports) module.exports = puzzle;
  else window.PrincessPuzzle = puzzle;
}());
