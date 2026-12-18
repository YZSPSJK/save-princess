(function () {
  'use strict';

  const defaultPixelScale = 2;
  const climbTime = 480;
  const descentTime = 440;
  const flightTime = 155;
  const shotPause = 70;
  const mealTime = 1200;
  const impactTime = 180;
  const rotateDuration = 420;
  const comboIdleStepMs = 4500; // 纯静止思考时每 4.5s 缓慢降 1 档（动画/长按/拖拽期间完全冻结）
  const COMBO_TIER_FLOORS = [0, 3, 8, 15, 25, 40];
  const STORAGE_KEY = 'save_princess_completed_v3';
  const levels = [];
  const isModule = typeof module === 'object' && module.exports;
  const archerTemplate = isModule ? require('./archer-sprite.js') : null;
  const UIAssets = isModule ? require('./ui-assets.js') : (typeof window !== 'undefined' ? window.UIAssets : null);

  const collectionCategories = [
    { key: 'all', label: '全部', short: '全部' },
    { key: 'scenery', label: '沿途风景', short: '风景' },
    { key: 'food', label: '旅途美食', short: '美食' },
    { key: 'companion', label: '结识伙伴', short: '伙伴' },
    { key: 'pet', label: '随行萌宠', short: '萌宠' },
    { key: 'weapon', label: '神兵锻造', short: '武器' },
    { key: 'technique', label: '箭术功法', short: '功法' },
    { key: 'encounter', label: '神秘奇遇', short: '奇遇' },
    { key: 'monster', label: '魔物志', short: '魔物' }
  ];

  const shieldCW = { N: 'E', E: 'S', S: 'W', W: 'N' };
  const shieldCCW = { N: 'W', W: 'S', S: 'E', E: 'N' };

  function loadLevels(config) {
    levels.length = 0;
    levels.push(...config.map((level) => {
      const scale = level.pixelScale || defaultPixelScale;
      return {
        ...level,
        pixelScale: scale,
        turns: level.turns === null || level.turns === undefined ? Infinity : level.turns,
        recalls: level.recalls === undefined ? 1 : level.recalls,
        fogVisible: level.fogVisible || null,
        lockedTiles: level.lockedTiles || [],
        armorGroups: level.armorGroups || [],
        timerGroups: level.timerGroups || [],
        guides: level.guides || [],
        counter: level.counter || null,
        rawRows: level.rows,
        rawTileSize: level.tileSize,
        tileSize: level.tileSize * scale
      };
    }));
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

  function getTone(runOrLevel, color) {
    const level = runOrLevel?.level || runOrLevel;
    if (level && level.palette && level.palette[color]) return level.palette[color];
    return palette[color] || palette.W;
  }

  // 双层色彩模型：优先返回该格的精细原画视觉色（visualPalette），否则回退到逻辑大色系主色
  function getVisualTone(runOrLevel, cellOrColor) {
    const level = runOrLevel?.level || runOrLevel;
    if (cellOrColor && typeof cellOrColor === 'object') {
      const vc = cellOrColor.visualColor;
      if (vc && level && level.visualPalette && level.visualPalette[vc]) {
        return level.visualPalette[vc];
      }
      return getTone(level, cellOrColor.color);
    }
    if (level && level.visualPalette && level.visualPalette[cellOrColor]) {
      return level.visualPalette[cellOrColor];
    }
    return getTone(level, cellOrColor);
  }

  function archerBadge(archer) {
    if (!archer) return '';
    if (archer.type === 'bomb') return '爆';
    if (archer.type === 'pierce') return '穿';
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
    const scale = level.pixelScale || defaultPixelScale;
    const armorSet = new Set((level.armored || []).map(([x, y]) => `${x},${y}`));
    const frozenSet = new Set((level.frozen || []).map(([x, y]) => `${x},${y}`));
    const vineSet = new Set((level.vines || []).map(([x, y]) => `${x},${y}`));
    const shieldMap = new Map((level.shields || []).map(([x, y, dir]) => [`${x},${y}`, dir]));
    const timerMap = new Map((level.timers || []).map(([x, y, steps]) => [`${x},${y}`, steps]));

    const rawRows = level.rawRows;
    const visualRows = level.visualRows || null;
    const size = rawRows.length * scale;
    const cells = Array.from({ length: size }, () => Array(size));

    for (let ry = 0; ry < rawRows.length; ry++) {
      for (let rx = 0; rx < rawRows[ry].length; rx++) {
        const ch = rawRows[ry][rx];
        const vch = visualRows && visualRows[ry] ? visualRows[ry][rx] : ch;
        const key = `${rx},${ry}`;
        const armored = armorSet.has(key);
        const frozen = frozenSet.has(key);
        const vine = vineSet.has(key);
        const shield = shieldMap.get(key) || null;
        const timer = timerMap.has(key) ? timerMap.get(key) : null;

        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const x = rx * scale + dx;
            const y = ry * scale + dy;
            if (ch === '.' || ch === '-') {
              cells[y][x] = {
                color: null, visualColor: null, detail: false, gap: ch === '.',
                hp: 0, maxHp: 0, frozen: false, vine: false, shield: null, timer: null, armorGroupId: null
              };
            } else {
              const hp = armored ? 2 : 1;
              cells[y][x] = {
                color: ch,
                visualColor: vch,
                detail: false,
                gap: false,
                hp,
                maxHp: hp,
                frozen,
                vine,
                shield,
                timer,
                armorGroupId: null
              };
            }
          }
        }
      }
    }

    // Link merged armor group cells
    (level.armorGroups || []).forEach((g) => {
      for (let dy = 0; dy < g.h; dy++) {
        for (let dx = 0; dx < g.w; dx++) {
          const cell = cells[g.y + dy]?.[g.x + dx];
          if (cell && isPixel(cell)) cell.armorGroupId = g.id;
        }
      }
    });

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
    const armorGroups = (level.armorGroups || []).map((g) => ({ ...g, maxHp: g.hp }));
    const timerGroups = (level.timerGroups || []).map((g) => ({ ...g }));
    const selected = firstUnlockedTile(lockedTiles, side);
    const whole = side > 1 && lockedTiles.length >= side * side;

    return {
      index, level, cells, queues, lockedTiles, armorGroups, timerGroups,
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
      banner: null,
      combo: 0,
      lastHitAt: 0,
      totalHits: 0,
      comboIdleMs: 0,
      comboLastTickAt: 0,
      pendingRotateCheck: null,
      comboDrop: null,
      lastArmorBreakAt: 0,
      clearedColorSet: new Set(),
      lastColorClear: null
    };
  }

  function comboTierOf(combo) {
    const c = Number(combo) || 0;
    if (c >= 40) return 5;
    if (c >= 25) return 4;
    if (c >= 15) return 3;
    if (c >= 8) return 2;
    if (c >= 3) return 1;
    return 0;
  }

  function dropComboTier(run, now, reason = 'idle') {
    const fromTier = comboTierOf(run.combo);
    if (fromTier <= 0) {
      run.combo = 0;
      run.comboIdleMs = 0;
      return false;
    }
    const toTier = fromTier - 1;
    run.combo = COMBO_TIER_FLOORS[toTier];
    run.comboIdleMs = 0;
    run.comboDrop = { at: now, reason, fromTier, toTier };
    return true;
  }

  function anyQueueHeadCanShoot(run) {
    for (let col = 0; col < run.queues.length; col++) {
      const head = run.queues[col]?.[0];
      if (!head) continue;
      if (findTarget(run, head)) return true;
    }
    return false;
  }

  function anyWallCanShoot(run) {
    return run.walls.some((archer) => archer && archer.phase === 'wall' && archer.count > 0 && Boolean(findTarget(run, archer)));
  }

  function cloneCellsForSim(cells) {
    return cells.map((row) => row.map((c) => (c ? { ...c } : c)));
  }

  function canWallShootAfterRotations(run) {
    const activeArchers = run.walls.filter((a) => a && a.phase === 'wall' && a.count > 0);
    if (!activeArchers.length || !run.level.canRotate) return false;
    const size = run.cells.length;
    const tSize = run.level.tileSize;
    const side = size / tSize;

    // Helper: check if any active archer can hit a cell in simulated grid
    const canHitInSim = (simCells) => {
      const simRun = { ...run, cells: simCells, arrows: [] };
      return activeArchers.some((a) => Boolean(findTarget(simRun, a)));
    };

    // 1. Test whole-board 90°, 180°, 270° rotations
    let sim = cloneCellsForSim(run.cells);
    for (let k = 0; k < 3; k++) {
      rotateTile(sim, { x: 0, y: 0 }, size, true);
      if (canHitInSim(sim)) return true;
    }

    // 2. If multi-grid, also test rotating each unlocked sub-tile 90°/180°/270°
    if (side > 1) {
      for (let t = 0; t < side * side; t++) {
        if (isTileLocked(run, t)) continue;
        const ox = (t % side) * tSize;
        const oy = Math.floor(t / side) * tSize;
        let tileSim = cloneCellsForSim(run.cells);
        for (let k = 0; k < 3; k++) {
          rotateTile(tileSim, { x: ox, y: oy }, tSize, true);
          if (canHitInSim(tileSim)) return true;
        }
      }
    }
    return false;
  }

  function isGuideConditionMet(run, when) {
    if (!when) return true;
    if (run.busy || run.pendingRotate || run.arrows.length > 0) return false;
    const hasWallArcher = run.walls.some((a) => a && a.phase === 'wall' && a.count > 0);
    const anyMoving = run.walls.some((a) => a && a.phase !== 'wall');
    if (when === 'no-target-can-rotate') {
      if (!hasWallArcher || anyMoving) return false;
      if (anyWallCanShoot(run)) return false;
      return run.turns > 0 && canWallShootAfterRotations(run);
    }
    if (when === 'stuck-even-after-rotate') {
      if (!hasWallArcher || anyMoving || run.recalls <= 0) return false;
      if (anyWallCanShoot(run)) return false;
      return run.turns <= 0 || !canWallShootAfterRotations(run);
    }
    return true;
  }

  function currentGuide(run) {
    if (!run || run.won || run.lost) return null;
    if (!run.level.guides || run.guideIndex >= run.level.guides.length) return null;
    const guide = run.level.guides[run.guideIndex];
    if (!isGuideConditionMet(run, guide.when)) return null;
    return guide;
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

  function findArmorGroup(run, id) {
    if (!id || !run || !run.armorGroups) return null;
    return run.armorGroups.find((g) => g.id === id) || null;
  }

  function isGroupAlive(cells, g) {
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) {
        if (isPixel(cells[g.y + dy]?.[g.x + dx])) return true;
      }
    }
    return false;
  }

  function canHitCell(run, cell, archer, arrows, x, y) {
    if (!isPixel(cell)) return false;
    if (cell.frozen || cell.vine) return false;
    if (cell.shield && cell.shield !== 'S') return false;
    const isWild = archer.type === 'wild' || archer.color === 'W';
    if (!isWild && cell.color !== archer.color) return false;
    if (cell.armorGroupId) {
      const group = findArmorGroup(run, cell.armorGroupId);
      if (!group || group.hp <= 0) return false;
      const pendingGroupHits = arrows.filter((a) => run.cells[a.y]?.[a.x]?.armorGroupId === group.id).length;
      return pendingGroupHits < group.hp;
    }
    const pendingHits = arrows.filter((a) => a.x === x && a.y === y).length;
    return pendingHits < cell.hp;
  }

  function findTarget(run, archer) {
    const { cells, arrows } = run;
    const isPierce = archer.type === 'pierce';
    let target = null;
    for (let x = 0; x < cells[0].length; x++) {
      for (let y = cells.length - 1; y >= 0; y--) {
        const cell = cells[y][x];
        if (!isPixel(cell)) continue;
        if (canHitCell(run, cell, archer, arrows, x, y)) {
          if (!target || y > target.y) target = { x, y };
          break;
        }
        if (!isPierce) break;
      }
    }
    return target;
  }

  function rotateGroupRects(groups, origin, size, clockwise) {
    if (!groups || !groups.length) return;
    groups.forEach((g) => {
      if (g.x >= origin.x && g.x + g.w <= origin.x + size && g.y >= origin.y && g.y + g.h <= origin.y + size) {
        const lx = g.x - origin.x;
        const ly = g.y - origin.y;
        const nextLx = clockwise ? size - (ly + g.h) : ly;
        const nextLy = clockwise ? lx : size - (lx + g.w);
        const nextW = g.h;
        const nextH = g.w;
        g.x = origin.x + nextLx;
        g.y = origin.y + nextLy;
        g.w = nextW;
        g.h = nextH;
      }
    });
  }

  function rotateTile(cells, origin, size, clockwise, armorGroups, timerGroups) {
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
    rotateGroupRects(armorGroups, origin, size, clockwise);
    rotateGroupRects(timerGroups, origin, size, clockwise);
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
    if (run.removed >= run.count || run.won) return;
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
    (run.timerGroups || []).forEach((g) => {
      if (isGroupAlive(run.cells, g)) {
        g.timer--;
        if (g.timer <= 0) exploded = true;
      }
    });
    if (exploded && !run.won) {
      run.lost = true;
      run.lostAt = now;
      run.lostReason = '定时魔球已触发！未能在归零前清除。';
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
      initialCount: archer.count,
      heavy: archer.count >= 30,
      streak: 0,
      shotsFired: 0,
      checkEmptyDeploy: run.combo >= 3,
      column,
      side: column === 1 ? order % 2 : column / 2,
      order,
      phase: 'up',
      since: now
    };
    run.comboIdleMs = 0;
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
    if (run.combo >= 3) {
      dropComboTier(run, now, 'recall');
    } else {
      run.combo = 0;
      run.comboIdleMs = 0;
    }
    advanceGuide(run, `recall:${slot}`);
    return true;
  }

  function rotateBoard(run, clockwise, now = Date.now(), skipGuide = false) {
    const { whole, cells, level, selected } = run;
    const side = cells.length / level.tileSize;
    const x = selected % side;
    const y = Math.floor(selected / side);
    const origin = whole ? { x: 0, y: 0 } : { x: x * level.tileSize, y: y * level.tileSize };
    rotateTile(cells, origin, whole ? cells.length : level.tileSize, clockwise, run.armorGroups, run.timerGroups);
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
      run.comboIdleMs = 0;
      if (run.combo >= 3) {
        run.pendingRotateCheck = {
          at: now,
          hitsBefore: run.totalHits || 0,
          hadWalls: run.walls.some(Boolean)
        };
      }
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
        if (neighbor && neighbor.vine) neighbor.vine = false;
      }
    }
  }

  function clearCell(run, x, y, impactColor, now, splash) {
    const cell = run.cells[y]?.[x];
    if (!cell || !cell.color) return;
    cell.color = null;
    cell.detail = false;
    cell.hp = 0;
    cell.maxHp = 0;
    cell.frozen = false;
    cell.vine = false;
    cell.shield = null;
    cell.timer = null;
    cell.armorGroupId = null;
    run.removed++;
    unfreezeNeighbors(run.cells, x, y);
    run.impacts.push({ x, y, color: impactColor, start: now, end: now + impactTime, splash: Boolean(splash) });
  }

  function damageCell(run, x, y, impactColor, now, splash) {
    if (y < 0 || y >= run.cells.length || x < 0 || x >= run.cells[0].length) return;
    const cell = run.cells[y][x];
    if (!isPixel(cell)) return;
    if (splash && cell.frozen) cell.frozen = false;
    if (cell.armorGroupId) {
      const group = findArmorGroup(run, cell.armorGroupId);
      if (group && group.hp > 0) {
        group.hp--;
        if (group.hp <= 0) {
          run.lastArmorBreakAt = now;
          for (let dy = 0; dy < group.h; dy++) {
            for (let dx = 0; dx < group.w; dx++) {
              clearCell(run, group.x + dx, group.y + dy, impactColor, now, true);
            }
          }
        } else {
          run.impacts.push({ x, y, color: impactColor, start: now, end: now + impactTime, crack: true });
        }
        return;
      }
    }
    cell.hp--;
    if (cell.hp <= 0) {
      clearCell(run, x, y, impactColor, now, splash);
    } else {
      run.impacts.push({ x, y, color: impactColor, start: now, end: now + impactTime, crack: true });
    }
  }

  function hasPendingAutoRotate(run) {
    const counter = run.level.counter;
    if (!counter || !counter.thresholds || run.removed >= run.count) return false;
    const ratio = run.removed / run.count;
    return counter.thresholds.some((threshold, idx) => {
      if (ratio < threshold || run.triggeredCounters.includes(idx)) return false;
      const mode = counter.type === 'mixed' ? (idx % 2 === 0 ? 'autoRotate' : 'sealSlot') : counter.type;
      return mode === 'autoRotate';
    });
  }

  function triggerCounter(run, now) {
    const counter = run.level.counter;
    if (!counter || !counter.thresholds || run.removed >= run.count) return false;
    const ratio = run.removed / run.count;
    let triggered = false;
    counter.thresholds.forEach((threshold, idx) => {
      if (ratio >= threshold && !run.triggeredCounters.includes(idx)) {
        const mode = counter.type === 'mixed' ? (idx % 2 === 0 ? 'autoRotate' : 'sealSlot') : counter.type;
        if (mode === 'autoRotate' && (run.arrows.length > 0 || run.busy)) return;
        run.triggeredCounters.push(idx);
        triggered = true;
        if (mode === 'autoRotate') {
          const side = run.cells.length / run.level.tileSize;
          if (side === 1) {
            rotateTile(run.cells, { x: 0, y: 0 }, run.cells.length, true, run.armorGroups, run.timerGroups);
          } else {
            const candidates = [];
            for (let t = 0; t < side * side; t++) {
              if (!isTileLocked(run, t)) candidates.push(t);
            }
            const pick = candidates.length ? candidates[idx % candidates.length] : 0;
            const tx = pick % side;
            const ty = Math.floor(pick / side);
            rotateTile(run.cells, { x: tx * run.level.tileSize, y: ty * run.level.tileSize }, run.level.tileSize, true, run.armorGroups, run.timerGroups);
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
    return triggered;
  }

  function landArrow(run, arrow, now) {
    const { x, y, slot, color, type } = arrow;
    const hitCell = run.cells[y]?.[x];
    const targetColor = hitCell && hitCell.color ? hitCell.color : color;
    let pauseMs = shotPause;
    if (run.walls[slot]) {
      const w = run.walls[slot];
      w.count = Math.max(0, w.count - 1);
      w.streak = (w.streak || 0) + 1;
      w.shotsFired = (w.shotsFired || 0) + 1;
      w.checkEmptyDeploy = false;
      // 疾风连射提速：第 4 箭起加快节奏，8 箭以上高速连发清屏！
      if (w.streak >= 8) pauseMs = 28;
      else if (w.streak >= 4) pauseMs = 46;
      w.nextShotAt = now + pauseMs;
    }
    // 行动连击累计：思考与动画期间冻结，命中持续递增（仅空闲超时缓慢降档或无命中操作直接降档）
    run.totalHits = (run.totalHits || 0) + 1;
    run.combo = (run.combo || 0) + 1;
    run.lastHitAt = now;
    run.comboIdleMs = 0;
    if (run.pendingRotateCheck && run.totalHits > run.pendingRotateCheck.hitsBefore) {
      run.pendingRotateCheck = null;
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
    // 检测该大色系是否已全部清空，触发阶段性清色正反馈
    if (targetColor && targetColor !== 'W' && run.clearedColorSet && !run.clearedColorSet.has(targetColor)) {
      const stillLeft = run.cells.some((row) => row.some((c) => isPixel(c) && c.color === targetColor));
      if (!stillLeft) {
        run.clearedColorSet.add(targetColor);
        run.lastColorClear = { color: targetColor, at: now };
      }
    }
  }

  function hasRemainingTargetColor(run, archer) {
    if (archer.type === 'wild' || archer.color === 'W') return run.removed < run.count;
    return run.cells.some((row) => row.some((cell) => isPixel(cell) && cell.color === archer.color));
  }

  function checkDefeat(run, now) {
    if (run.won || run.lost || run.busy || run.pendingRotate || run.arrows.length > 0 || run.removed >= run.count) return;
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
      const anyCanShoot = run.walls.some((archer) => archer && archer.phase === 'wall' && archer.count > 0 && findTarget(run, archer));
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

  function updateComboLifecycle(run, now, interacting = false) {
    const prevTick = run.comboLastTickAt || now;
    run.comboLastTickAt = now;
    const dt = Math.max(0, Math.min(120, now - prevTick));

    if (run.won || run.lost || currentGuide(run)) return;

    const anyMoving = run.walls.some((w) => w && w.phase !== 'wall');
    const battleBusy = Boolean(
      run.busy
      || run.pendingRotate
      || run.arrows.length > 0
      || anyMoving
      || anyWallCanShoot(run)
    );

    // 1. 结算「操作完无命中直接降档」：等待本轮全部在途箭矢与上下楼动画完全落定后再判定，避免误伤预判连携派兵
    if (!battleBusy) {
      // 检查空转：旋转后 0 命中（若箭楼原本为空但成功转出了队头可射颜色，视为有效铺垫不惩罚）
      if (run.pendingRotateCheck) {
        const chk = run.pendingRotateCheck;
        run.pendingRotateCheck = null;
        if ((run.totalHits || 0) === chk.hitsBefore) {
          const validEmptySetup = !chk.hadWalls && anyQueueHeadCanShoot(run);
          if (!validEmptySetup && run.combo >= 3) {
            dropComboTier(run, now, 'miss-rotate');
          }
        }
      }
      // 检查空派：刚派上楼待命的弓手 0 命中且当前无目标可射
      let emptyDeployMissed = false;
      for (const archer of run.walls) {
        if (!archer || !archer.checkEmptyDeploy) continue;
        archer.checkEmptyDeploy = false;
        if ((archer.shotsFired || 0) === 0 && !findTarget(run, archer)) {
          emptyDeployMissed = true;
        }
      }
      if (emptyDeployMissed && run.combo >= 3) {
        dropComboTier(run, now, 'miss-deploy');
      }
    }

    // 2. 结算「不操作慢慢降档」：动画、连射、长按/拖拽旋转、暂停期间完全冻结，仅在纯静止等待操作时计时
    if (run.combo <= 0) {
      run.comboIdleMs = 0;
      return;
    }
    if (battleBusy || interacting) return;

    run.comboIdleMs = (run.comboIdleMs || 0) + dt;
    if (run.combo >= 3) {
      if (run.comboIdleMs >= comboIdleStepMs) {
        dropComboTier(run, now, 'idle');
      }
    } else if (run.comboIdleMs >= comboIdleStepMs) {
      // 1~2 连击未成档，超时静默归零
      run.combo = 0;
      run.comboIdleMs = 0;
    }
  }

  function advanceBattle(run, now, opts = {}) {
    let changed = false;
    const guidePaused = Boolean(currentGuide(run));
    for (const arrow of run.arrows.filter((item) => now >= item.end)) {
      landArrow(run, arrow, now);
      run.arrows.splice(run.arrows.indexOf(arrow), 1);
      changed = true;
    }
    if (!guidePaused && triggerCounter(run, now)) {
      changed = true;
    }
    const waitingAutoRotate = hasPendingAutoRotate(run);
    run.impacts = run.impacts.filter((impact) => now < impact.end);
    if (!guidePaused && run.banner && now >= run.banner.until) {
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
          const camp = run.camps[1];
          const previous = camp[camp.length - 1];
          const eatAt = previous ? Math.max(now, previous.eatAt + mealTime) : now;
          camp.push({ color: archer.color, eatAt });
        }
        run.walls[slot] = null;
        changed = true;
      }
      if (guidePaused || archer.phase !== 'wall' || run.arrows.some((arrow) => arrow.slot === slot)) continue;
      const colorRemaining = hasRemainingTargetColor(run, archer);
      if (!archer.count || !colorRemaining) {
        archer.side = 1;
        archer.phase = 'down';
        archer.since = now;
        changed = true;
      } else if (!run.busy && !run.pendingRotate && !waitingAutoRotate && !run.lost && now >= (archer.nextShotAt || 0)) {
        const target = findTarget(run, archer);
        if (target) {
          const fastFlight = (archer.streak || 0) >= 8 ? 105 : ((archer.streak || 0) >= 4 ? 128 : flightTime);
          run.arrows.push({
            ...target, slot, color: archer.color, type: archer.type,
            fast: (archer.streak || 0) >= 8,
            start: now, end: now + fastFlight
          });
          changed = true;
        }
      }
    }
    if (!guidePaused && !run.won && !run.lost && run.removed === run.count && run.walls.every((wall) => !wall)) {
      run.won = true;
      run.wonAt = now;
      changed = true;
    }
    if (!guidePaused) {
      checkDefeat(run, now);
      updateComboLifecycle(run, now, Boolean(opts && opts.interacting));
    }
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
    if (run.won) {
      return run.level.princess
        ? `${run.level.princess}获救！`
        : `收集成功 · ${run.level.collection?.name || run.level.title}！`;
    }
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
        const tone = getTone(level, ch);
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

  function paintLandscape(rect, chapter = 1) {
    // 5-Chapter themed 1:1 sunlit fairy-tale backdrops (360x506 logical space)
    if (chapter === 2) {
      // Chapter 2: Mist Islands — bright ocean sky, distant lighthouse, turquoise waves & golden beach
      const bands = [
        [0, 68, '#66bef2'], [68, 72, '#88d2fa'], [140, 74, '#b5e5fd'],
        [214, 78, '#dcf4ff'], [292, 82, '#eef9ff'], [374, 132, '#84d6e8']
      ];
      bands.forEach(([y, h, c]) => rect(c, 0, y, 360, h));
      rect('#fff7cc', 14, 110, 28, 28);
      rect('#ffe27a', 18, 114, 20, 20);
      // Soft sea mist clouds
      [[8, 166, 52, 12], [296, 134, 52, 12], [286, 250, 62, 14]].forEach(([cx, cy, cw, ch]) => {
        rect('#ffffff', cx, cy + 3, cw, ch - 3);
        rect('#ffffff', cx + 8, cy, cw - 16, ch - 2);
      });
      // Distant island & tiny red-white lighthouse
      rect('#7fc4a8', 274, 344, 76, 40);
      rect('#ffffff', 308, 306, 12, 38);
      rect('#e86868', 308, 314, 12, 8);
      rect('#e86868', 308, 330, 12, 8);
      rect('#ffe784', 310, 300, 8, 6);
      // Ocean waves
      rect('#49b6d6', 0, 380, 360, 82);
      rect('#67cae3', 0, 396, 360, 14);
      for (let i = 0; i < 12; i++) {
        rect('#e6fbff', (i * 33 + 6) % 344, 392 + (i % 3) * 18, 16, 3);
      }
      // Warm sandy beach & shells meeting watchtowers
      rect('#f0d08e', 0, 456, 360, 50);
      rect('#e3be76', 0, 482, 360, 24);
      for (let i = 0; i < 14; i++) {
        rect(i % 2 === 0 ? '#fff6e0' : '#ffab91', (i * 51 + 12) % 344 + 6, 466 + (i * 9) % 24, 3, 3);
      }
      return;
    }

    if (chapter === 3) {
      // Chapter 3: Amber Desert — warm golden sky, pyramids, amber dunes & desert cacti
      const bands = [
        [0, 66, '#f7b267'], [66, 70, '#f9c784'], [136, 74, '#fcd9a4'],
        [210, 78, '#fee9c3'], [288, 92, '#fff3d6'], [380, 126, '#f2cc8f']
      ];
      bands.forEach(([y, h, c]) => rect(c, 0, y, 360, h));
      // Radiant desert sun
      rect('#fff4ba', 12, 108, 32, 32);
      rect('#ffd859', 16, 112, 24, 24);
      rect('#fffce3', 21, 117, 14, 14);
      // Distant stepped pyramids
      const drawPy = (px, py, size) => {
        for (let r = 0; r < size; r += 4) {
          rect('#deb066', px - r, py + r, r * 2 + 4, 4);
          rect('#c9974c', px + 2, py + r, r + 2, 4);
        }
      };
      drawPy(62, 338, 48);
      drawPy(304, 348, 42);
      // Rolling amber sand dunes
      [[0, 396, 150, 90], [116, 384, 156, 102], [238, 392, 122, 94]].forEach(([x, y, w, h]) => {
        rect('#e8b86d', x, y + 6, w, h);
        rect('#f5cf8b', x + 12, y, w - 24, 10);
      });
      // Warm desert floor & tiny cacti
      rect('#dfa85c', 0, 458, 360, 48);
      rect('#cf9548', 0, 484, 360, 22);
      [24, 324].forEach((cx) => {
        rect('#58a85c', cx, 434, 6, 26);
        rect('#58a85c', cx - 5, 442, 5, 4);
        rect('#58a85c', cx + 6, 446, 5, 4);
        rect('#ff8fa3', cx + 1, 431, 4, 3);
      });
      return;
    }

    if (chapter === 4) {
      // Chapter 4: Frostfire Peaks — crisp aurora sky, snow peaks, subtle volcano glow & snowy meadow
      const bands = [
        [0, 64, '#5fa8e6'], [64, 68, '#82c2f2'], [132, 74, '#b0dcf7'],
        [206, 80, '#d8f0fc'], [286, 94, '#ecf8ff'], [380, 126, '#d9eef7']
      ];
      bands.forEach(([y, h, c]) => rect(c, 0, y, 360, h));
      // Soft emerald-pink aurora ribbons
      rect('#9cf5d6', 24, 114, 96, 8);
      rect('#c6b8ff', 228, 126, 110, 8);
      rect('#b4f7e4', 250, 134, 86, 6);
      // Distant snowy mountain peaks & warm ember glow on far right
      const drawPeak = (px, py, size, col, cap) => {
        for (let r = 0; r < size; r += 4) {
          rect(r < 16 ? cap : col, px - r, py + r, r * 2 + 4, 4);
        }
      };
      drawPeak(52, 336, 56, '#9ec3de', '#ffffff');
      drawPeak(180, 344, 48, '#b2d2e8', '#ffffff');
      drawPeak(312, 332, 56, '#9e8da8', '#ffb380');
      // Snow hills & crisp snow ground
      rect('#e6f4fc', 0, 412, 360, 50);
      rect('#d2e9f7', 0, 458, 360, 48);
      rect('#bedcf0', 0, 484, 360, 22);
      // Sparkling snowflakes & tiny pine trees
      for (let i = 0; i < 16; i++) {
        rect('#ffffff', (i * 49 + 15) % 344 + 8, 146 + (i * 37) % 310, 3, 3);
      }
      return;
    }

    if (chapter === 5) {
      // Chapter 5: Night Citadel — luminous starlit royal twilight, crescent moon & castle spires (never muddy!)
      const bands = [
        [0, 68, '#323a78'], [68, 74, '#444c94'], [142, 78, '#5a60ad'],
        [220, 82, '#7673bd'], [302, 86, '#9486cc'], [388, 118, '#665b9c']
      ];
      bands.forEach(([y, h, c]) => rect(c, 0, y, 360, h));
      // Glowing crescent moon & twinkling stars
      rect('#fff5c0', 18, 112, 22, 22);
      rect('#444c94', 26, 110, 16, 16);
      for (let i = 0; i < 20; i++) {
        rect(i % 2 === 0 ? '#fff9d6' : '#c9e8ff', (i * 53 + 11) % 344 + 8, 108 + (i * 29) % 210, 2, 2);
      }
      // Royal castle spire silhouettes in background
      [[18, 344, 34, 82], [296, 334, 44, 92], [312, 314, 14, 24]].forEach(([x, y, w, h]) => {
        rect('#453d73', x, y, w, h);
        rect('#ffe49c', x + 10, y + 14, 6, 10);
      });
      // Starlight courtyard meadow
      rect('#555b94', 0, 458, 360, 48);
      rect('#464a7d', 0, 484, 360, 22);
      for (let i = 0; i < 16; i++) {
        rect(i % 2 === 0 ? '#ffe794' : '#d2c2ff', (i * 47 + 16) % 344 + 8, 464 + (i * 11) % 24, 3, 3);
      }
      return;
    }

    // Default (Prologue & Chapter 1: Morning Woods) — bright sunlit sky & meadow
    const skyBands = [
      [0, 64, '#7ac7f6'],
      [64, 66, '#96d6fa'],
      [130, 70, '#b7e5fd'],
      [200, 74, '#d6f1ff'],
      [274, 78, '#eef9ff'],
      [352, 74, '#f5fae6'],
      [426, 80, '#d8f0c8']
    ];
    skyBands.forEach(([y, h, color]) => rect(color, 0, y, 360, h));

    rect('#fff5c2', 12, 108, 30, 30);
    rect('#ffe484', 16, 112, 22, 22);
    rect('#fffce3', 20, 116, 14, 14);

    const clouds = [
      [8, 168, 42, 12],
      [308, 136, 44, 12],
      [304, 248, 48, 14]
    ];
    clouds.forEach(([cx, cy, cw, ch]) => {
      rect('#ffffff', cx, cy + 4, cw, ch - 4);
      rect('#ffffff', cx + 7, cy, cw - 14, ch - 2);
      rect('#e6f5ff', cx + 4, cy + ch - 3, cw - 8, 3);
    });

    const farHills = [
      [0, 390, 110, 116], [82, 376, 130, 130], [186, 384, 120, 122], [270, 370, 90, 136]
    ];
    farHills.forEach(([x, y, w, h]) => {
      rect('#a6de9f', x, y + 6, w, h);
      rect('#b9e8b0', x + 10, y, w - 20, 10);
    });

    const nearHills = [
      [0, 420, 128, 86], [108, 410, 144, 96], [234, 416, 126, 90]
    ];
    nearHills.forEach(([x, y, w, h]) => {
      rect('#84cf86', x, y + 5, w, h);
      rect('#99dc98', x + 8, y, w - 16, 8);
    });

    rect('#6cc273', 0, 460, 360, 46);
    rect('#5cb565', 0, 484, 360, 22);

    const flowers = ['#ff90ad', '#ffe066', '#ffffff', '#ffb076', '#9ce3ff'];
    for (let i = 0; i < 18; i++) {
      const fx = (i * 47 + 14) % 344 + 8;
      const fy = 464 + (i * 11) % 24;
      rect(flowers[i % flowers.length], fx, fy, 3, 3);
      rect('#fff8d6', fx + 1, fy + 1, 1, 1);
    }
  }

  const archerSpriteCache = {};
  const landscapeCache = {};

  function createOffscreen2D(w, h) {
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
    return null;
  }

  function clearRenderCaches() {
    Object.keys(archerSpriteCache).forEach((k) => delete archerSpriteCache[k]);
    Object.keys(landscapeCache).forEach((k) => delete landscapeCache[k]);
  }

  function getCachedArcherCanvas(tone, heavy = false) {
    if (!archerTemplate || !archerTemplate.runs) return null;
    const runs = (heavy && archerTemplate.heavyRuns) ? archerTemplate.heavyRuns : archerTemplate.runs;
    const key = `${heavy ? 'H' : 'N'}|${tone.light}|${tone.main}|${tone.dark}`;
    if (archerSpriteCache[key] !== undefined) return archerSpriteCache[key];
    const size = archerTemplate.size; // 48
    const off = createOffscreen2D(size, size);
    if (!off) {
      archerSpriteCache[key] = null;
      return null;
    }
    const { light, main, dark } = tone;
    for (let i = 0; i < runs.length; i++) {
      const [x, y, w, tok] = runs[i];
      off.ctx.fillStyle = tok === '$L' ? light : (tok === '$M' ? main : (tok === '$D' ? dark : tok));
      off.ctx.fillRect(x, y, w, 1);
    }
    archerSpriteCache[key] = off.canvas;
    return off.canvas;
  }

  function drawArcherFast(ctx, x, y, size, color, stride = 0, runOrLevel = null, heavy = false) {
    const bobY = stride ? (-0.8 * (size / 16)) : 0;
    // 彩虹弓手直接绘制 Nano Banana 3 高清专属立绘
    if (color === 'W' && UIAssets && ctx && typeof ctx.drawImage === 'function') {
      const rainbowImg = UIAssets.get('archerRainbow');
      if (rainbowImg) {
        const prevSmooth = ctx.imageSmoothingEnabled;
        try {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(rainbowImg, x - size * 0.08, y + bobY - size * 0.06, size * 1.16, size * 1.12);
          ctx.imageSmoothingEnabled = prevSmooth;
          return;
        } catch (_) {
          ctx.imageSmoothingEnabled = prevSmooth;
        }
      }
    }
    const tone = getTone(runOrLevel, color);
    const cached = ctx && typeof ctx.drawImage === 'function' ? getCachedArcherCanvas(tone, heavy) : null;
    if (cached) {
      const prevSmooth = ctx.imageSmoothingEnabled;
      try {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(cached, x, y + bobY, size, size);
        ctx.imageSmoothingEnabled = prevSmooth;
        return;
      } catch (_) {
        ctx.imageSmoothingEnabled = prevSmooth;
      }
    }
    const scale = size / 16;
    paintArcher((fill, dx, dy, w, h) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x + dx * scale, y + dy * scale, w * scale, h * scale);
    }, color, stride, runOrLevel);
  }

  function drawLandscapeFast(ctx, chapter = 1) {
    const key = String(chapter || 1);
    if (ctx && typeof ctx.drawImage === 'function') {
      if (landscapeCache[key] === undefined) {
        const off = createOffscreen2D(360, 506);
        if (off) {
          paintLandscape((fill, dx, dy, w, h) => {
            off.ctx.fillStyle = fill;
            off.ctx.fillRect(dx, dy, w, h);
          }, chapter);
          landscapeCache[key] = off.canvas;
        } else {
          landscapeCache[key] = null;
        }
      }
      const cached = landscapeCache[key];
      if (cached) {
        const prevSmooth = ctx.imageSmoothingEnabled;
        try {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(cached, 0, 0, 360, 506);
          ctx.imageSmoothingEnabled = prevSmooth;
          return;
        } catch (_) {
          ctx.imageSmoothingEnabled = prevSmooth;
        }
      }
    }
    paintLandscape((fill, dx, dy, w, h) => {
      ctx.fillStyle = fill;
      ctx.fillRect(dx, dy, w, h);
    }, chapter);
  }

  function paintArcher(rect, color, stride = 0, runOrLevel = null) {
    const tone = getTone(runOrLevel, color);
    const { light, main, dark } = tone;
    if (archerTemplate && archerTemplate.runs) {
      const s = 16 / archerTemplate.size;
      const bobY = stride ? -0.8 : 0;
      const runs = archerTemplate.runs;
      for (let i = 0; i < runs.length; i++) {
        const [x, y, w, tok] = runs[i];
        const fill = tok === '$L' ? light : (tok === '$M' ? main : (tok === '$D' ? dark : tok));
        rect(fill, x * s, y * s + bobY, w * s + 0.04, s + 0.04);
      }
      return;
    }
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

  function previewRotateHits(run, whole, tileIndex, clockwise) {
    const activeWalls = run.walls.filter((w) => w && w.phase === 'wall' && w.count > 0);
    const size = run.cells.length;
    const tSize = run.level.tileSize;
    const side = size / tSize;
    const sim = cloneCellsForSim(run.cells);
    const maxTile = Math.max(0, side * side - 1);
    const rawIdx = Number.isInteger(tileIndex) ? tileIndex : (Number.isInteger(run.selected) ? run.selected : 0);
    const safeIdx = Math.max(0, Math.min(maxTile, rawIdx));
    const tx = safeIdx % side;
    const ty = Math.floor(safeIdx / side);
    const origin = (whole || side === 1) ? { x: 0, y: 0 } : { x: tx * tSize, y: ty * tSize };
    rotateTile(sim, origin, (whole || side === 1) ? size : tSize, Boolean(clockwise));

    // Count exposed bottom cells that match either current wall archers or ready queue heads
    const matchColors = new Set();
    let hasWild = false;
    const candidates = activeWalls.length
      ? activeWalls
      : run.queues.map((q) => q[0]).filter(Boolean);
    candidates.forEach((a) => {
      if (a.type === 'wild' || a.color === 'W') hasWild = true;
      else matchColors.add(a.color);
    });

    let hits = 0;
    for (let x = 0; x < size; x++) {
      for (let y = size - 1; y >= 0; y--) {
        const c = sim[y][x];
        if (!isPixel(c)) continue;
        if (c.frozen || c.vine) break;
        if (c.shield && c.shield !== 'S') break;
        if (hasWild || matchColors.has(c.color)) hits++;
        break;
      }
    }
    return hits;
  }

  const puzzle = {
    levels, palette, getTone, getVisualTone, collectionCategories, pixelScale: defaultPixelScale, climbTime, descentTime, mealTime, rotateDuration, comboIdleStepMs,
    archerBadge, archerTypeLabel, loadCompleted, saveCompleted,
    loadLevels, createRun, isPixel, isTileLocked, isGroupAlive,
    currentGuide, isActionAllowed, advanceGuide, acknowledgeGuide,
    canDeploy, deployArcher, canRecall, recallArcher, findTarget,
    canSelectTile, selectTile, canSetScope, setRotateScope,
    canStartGestureRotate, beginGestureRotate,
    canRotate, rotateBoard, previewRotateHits, advanceBattle, battleAnimating, battleStatus,
    paintCrown, paintLandscape, drawLandscapeFast, paintArcher, drawArcherFast, clearRenderCaches, paintPrincess,
    paintMonsterSprite, princessHelpLines, princessThanksLines
  };
  if (typeof module === 'object' && module.exports) module.exports = puzzle;
  else window.PrincessPuzzle = puzzle;
}());
