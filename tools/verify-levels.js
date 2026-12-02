#!/usr/bin/env node
'use strict';

const puzzle = require('../js/puzzle.js');

function cloneRun(run) {
  return {
    ...run,
    cells: run.cells.map((row) => row.map((c) => (c ? { ...c } : c))),
    queues: run.queues.map((q) => q.map((a) => ({ ...a }))),
    lockedTiles: [...run.lockedTiles],
    armorGroups: run.armorGroups.map((g) => ({ ...g })),
    timerGroups: run.timerGroups.map((g) => ({ ...g })),
    walls: run.walls.map((w) => (w ? { ...w } : null)),
    sealedSlots: [...run.sealedSlots],
    camps: [[], []],
    arrows: [],
    impacts: [],
    triggeredCounters: [...run.triggeredCounters]
  };
}

// Fast-forward battle until idle (all arrows landed, archers settled/descended, or won/lost)
function settleBattle(run, clock) {
  let guard = 0;
  while (guard++ < 4000 && !run.won && !run.lost) {
    // Auto-acknowledge any tutorial guide so solver tests pure gameplay solvability
    const g = puzzle.currentGuide(run);
    if (g) {
      if (g.action === 'ack') {
        puzzle.acknowledgeGuide(run);
        continue;
      }
      // Bypass guide locks during solver simulation
      run.guideIndex = (run.level.guides || []).length;
    }
    const prevRemoved = run.removed;
    const prevArrows = run.arrows.length;
    const anyMoving = run.walls.some((w) => w && w.phase !== 'wall');
    puzzle.advanceBattle(run, clock.now);
    if (run.won || run.lost) break;
    if (run.arrows.length === 0 && !anyMoving && run.removed === prevRemoved && prevArrows === 0) {
      // Advance once more by 100ms to ensure shotPause elapsed
      clock.now += 100;
      puzzle.advanceBattle(run, clock.now);
      if (run.arrows.length === 0 && !run.walls.some((w) => w && w.phase !== 'wall')) break;
    } else {
      clock.now += 85;
    }
  }
}

function getExposedColors(run) {
  const counts = {};
  const size = run.cells.length;
  for (let x = 0; x < size; x++) {
    for (let y = size - 1; y >= 0; y--) {
      const c = run.cells[y][x];
      if (!puzzle.isPixel(c)) continue;
      if (c.frozen || c.vine) break;
      if (c.shield && c.shield !== 'S') break;
      counts[c.color] = (counts[c.color] || 0) + 1;
      break;
    }
  }
  return counts;
}

function listValidRotations(run) {
  const side = run.cells.length / run.level.tileSize;
  const moves = [];
  if (side === 1) {
    moves.push({ whole: false, tile: 0, cw: true });
    moves.push({ whole: false, tile: 0, cw: false });
  } else {
    moves.push({ whole: true, tile: 0, cw: true });
    moves.push({ whole: true, tile: 0, cw: false });
    for (let t = 0; t < side * side; t++) {
      if (!puzzle.isTileLocked(run, t)) {
        moves.push({ whole: false, tile: t, cw: true });
        moves.push({ whole: false, tile: t, cw: false });
      }
    }
  }
  return moves;
}

function scoreExposureForWalls(run, exposed) {
  let score = 0;
  for (const w of run.walls) {
    if (!w) continue;
    if (w.color === 'W' || w.type === 'wild') {
      score += Object.values(exposed).reduce((a, b) => a + b, 0) * 2;
    } else if (exposed[w.color]) {
      score += exposed[w.color] * 5 + 15;
    }
  }
  // Bonus for exposing timerGroups cells
  for (const tg of run.timerGroups) {
    if (!puzzle.isGroupAlive(run.cells, tg)) continue;
    for (let x = tg.x; x < tg.x + tg.w; x++) {
      let clearBelow = true;
      for (let y = run.cells.length - 1; y >= tg.y + tg.h; y--) {
        if (puzzle.isPixel(run.cells[y][x])) { clearBelow = false; break; }
      }
      if (clearBelow) score += 20;
    }
  }
  return score;
}

function tryBestRotation(run, clock) {
  if (!run.level.canRotate || run.turns <= 0) return false;
  const moves = listValidRotations(run);

  let best = null;
  let bestScore = -1;
  for (const m of moves) {
    const sim = cloneRun(run);
    sim.whole = m.whole;
    sim.selected = m.tile;
    puzzle.rotateBoard(sim, m.cw, clock.now, true);
    const exp = getExposedColors(sim);
    const wallScore = scoreExposureForWalls(sim, exp);
    let queueBonus = 0;
    for (let col = 0; col < 3; col++) {
      const head = sim.queues[col][0];
      if (!head) continue;
      if (head.color === 'W' || exp[head.color]) queueBonus += (exp[head.color] || 2) * 2;
    }
    const total = wallScore * 3 + queueBonus;
    if (total > bestScore) {
      bestScore = total;
      best = m;
    }
  }

  if (best && bestScore > 0) {
    run.whole = best.whole;
    run.selected = best.tile;
    run.turns--;
    puzzle.rotateBoard(run, best.cw, clock.now, false);
    clock.now += 450;
    settleBattle(run, clock);
    return true;
  }
  // 2-step 180° fallback (e.g. shield currently facing N needs two 90° turns to expose S)
  if (run.turns >= 2) {
    for (const m of moves) {
      if (!m.cw) continue;
      const sim = cloneRun(run);
      sim.whole = m.whole;
      sim.selected = m.tile;
      puzzle.rotateBoard(sim, true, clock.now, true);
      puzzle.rotateBoard(sim, true, clock.now, true);
      const exp = getExposedColors(sim);
      if (scoreExposureForWalls(sim, exp) > 0 || Object.keys(exp).length > 0) {
        run.whole = m.whole;
        run.selected = m.tile;
        run.turns--;
        puzzle.rotateBoard(run, true, clock.now, false);
        clock.now += 450;
        settleBattle(run, clock);
        if (!run.won && !run.lost && run.turns > 0) {
          run.whole = m.whole;
          run.selected = m.tile;
          run.turns--;
          puzzle.rotateBoard(run, true, clock.now, false);
          clock.now += 450;
          settleBattle(run, clock);
        }
        return true;
      }
    }
  }
  return false;
}

function minAliveTimer(run) {
  let minVal = Infinity;
  for (const tg of run.timerGroups) {
    if (puzzle.isGroupAlive(run.cells, tg) && tg.timer < minVal) minVal = tg.timer;
  }
  return minVal;
}

function solveLevel(index, strategy = 0, model = {}) {
  const run = puzzle.createRun(index);
  // Bypass interactive guide locks for pure mechanical solvability check
  run.guideIndex = (run.level.guides || []).length;
  const clock = { now: 1000 };

  let steps = 0;
  const blockedByPhase = [0, 0, 0];
  let noMatchSteps = 0;
  let wallFullSteps = 0;
  let minTimerSeen = Infinity;
  const stepLimit = model.stepLimit ?? 120;
  let stalled = false;
  while (steps < stepLimit && !run.won && !run.lost) {
    settleBattle(run, clock);
    if (run.won || run.lost) break;
    steps++;

    const curTimer = minAliveTimer(run);
    if (curTimer < minTimerSeen) minTimerSeen = curTimer;

    const exposed = getExposedColors(run);
    const openSlot = run.walls.findIndex((w, i) => !w && !(run.sealedSlots[i] > 0));
    if (openSlot === -1) wallFullSteps++;

    // Score each deployable column
    const colCandidates = [];
    if (openSlot !== -1) {
      for (let col = 0; col < 3; col++) {
        if (!puzzle.canDeploy(run, col)) continue;
        const head = run.queues[col][0];
        const isWild = head.color === 'W' || head.type === 'wild';
        const matchCount = isWild ? Object.values(exposed).reduce((a, b) => a + b, 0) : (exposed[head.color] || 0);
        // Check visible archers behind head (respects fogVisible=1 and fogVisible=2)
        const fogLimit = model.respectFog && run.level.fogVisible ? run.level.fogVisible : 3;
        let nextMatch = 0;
        for (let row = 1; row < Math.min(fogLimit, 3, run.queues[col].length); row++) {
          const behind = run.queues[col][row];
          const m = behind.color === 'W' ? 3 : (exposed[behind.color] || 0);
          nextMatch += m * (row === 1 ? 4 : 1);
        }
        let score = 0;
        if (matchCount > 0) {
          const wildBias = strategy === 4 ? -45 : (strategy === 1 ? 40 : 5);
          const hasBombMatch = run.timerGroups.some((g) => puzzle.isGroupAlive(run.cells, g) && (isWild || g.color === head.color));
          const bombBonus = hasBombMatch ? (strategy >= 4 ? 60 : 25) : 0;
          score = 100 + matchCount * 10 + (isWild ? wildBias : 0) + (strategy === 2 ? head.count : 0) + bombBonus;
        } else {
          const lenBonus = fogLimit >= 3 ? (run.queues[col].length * (strategy === 3 || strategy === 5 ? 4 : 1)) : 0;
          score = nextMatch + lenBonus;
        }
        colCandidates.push({ col, matchCount, score, isWild });
      }
    }

    colCandidates.sort((a, b) => b.score - a.score);
    const bestCol = colCandidates[0];
    // 仅在“有空位但队首全不匹配”或“箭楼已满必须转盘/召回”时计入卡点，并单独拆分统计。
    const hasMatchHead = colCandidates.some((c) => c.matchCount > 0);
    if (run.removed < run.count && !hasMatchHead) {
      if (openSlot !== -1 && colCandidates.length > 0) noMatchSteps++;
      const progress = run.removed / run.count;
      blockedByPhase[progress < 0.4 ? 0 : progress < 0.7 ? 1 : 2]++;
    }

    // 模拟偶尔凭直觉出兵，用同一随机种子可重放这一局。
    if (colCandidates.length > 1 && model.random && model.random() < model.randomDeployChance) {
      const pick = colCandidates[Math.floor(model.random() * colCandidates.length)];
      puzzle.deployArcher(run, pick.col, clock.now);
      clock.now += 600;
      settleBattle(run, clock);
      continue;
    }

    // Decision order:
    // 1) If we can deploy a column that immediately hits exposed targets, do it!
    if (bestCol && bestCol.matchCount > 0) {
      puzzle.deployArcher(run, bestCol.col, clock.now);
      clock.now += 600;
      settleBattle(run, clock);
      continue;
    }

    // 2) If walls have waiting archers (or no head matches), try rotating to expose their targets!
    if (run.turns > 0 && (run.walls.some(Boolean) || openSlot !== -1)) {
      if (tryBestRotation(run, clock)) continue;
    }

    // 3) If open slot exists and non-matching column can dig into queue, deploy only if we have room OR strategy allows
    const freeSlots = run.walls.filter((w, i) => !w && !(run.sealedSlots[i] > 0)).length;
    if (bestCol && (freeSlots >= 2 || (freeSlots === 1 && run.recalls > 0))) {
      puzzle.deployArcher(run, bestCol.col, clock.now);
      clock.now += 600;
      settleBattle(run, clock);
      continue;
    }

    // 4) Try recalling a stuck wall archer
    if (run.recalls > 0) {
      const stuckSlot = run.walls.findIndex((w) => w && w.phase === 'wall');
      if (stuckSlot !== -1 && puzzle.recallArcher(run, stuckSlot, clock.now)) {
        clock.now += 500;
        settleBattle(run, clock);
        continue;
      }
    }

    // 5) Fallback: deploy any remaining column if possible
    if (bestCol) {
      puzzle.deployArcher(run, bestCol.col, clock.now);
      clock.now += 600;
      settleBattle(run, clock);
      continue;
    }

    // 6) Fallback: force any valid rotation
    if (run.turns > 0 && tryBestRotation(run, clock)) continue;

    stalled = true;
    break;
  }

  return {
    id: run.level.id,
    title: run.level.title,
    chapter: run.level.chapter,
    won: run.won,
    lost: run.lost,
    blockedByPhase,
    noMatchSteps,
    wallFullSteps,
    status: run.won ? 'won' : run.lost ? 'lost' : stalled ? 'stalled' : 'stepLimit',
    reason: run.lostReason || (run.won ? '' : `stalled (${run.removed}/${run.count})`),
    removed: run.removed,
    count: run.count,
    steps,
    turnsTotal: run.level.turns,
    turnsLeft: run.turns,
    turnsUsed: run.level.turns - run.turns,
    recallsTotal: run.level.recalls,
    recallsLeft: run.recalls,
    recallsUsed: run.level.recalls - run.recalls,
    minTimerRemaining: minTimerSeen === Infinity ? null : minTimerSeen
  };
}

// 拟真玩家模拟器：对齐游戏真实 UI 规则（previewRotateHits 单步预览 + 迷雾盲区 + 有限试探 + 次优决策）
function simulatePlayer(index, profile, random, opts = {}) {
  const run = puzzle.createRun(index);
  run.guideIndex = (run.level.guides || []).length;
  const clock = { now: 1000 };
  const stepLimit = opts.stepLimit ?? 120;
  const blockedByPhase = [0, 0, 0];
  let noMatchSteps = 0;
  let wallFullSteps = 0;
  let minTimerSeen = Infinity;
  let steps = 0;
  let stalled = false;

  while (steps < stepLimit && !run.won && !run.lost) {
    settleBattle(run, clock);
    if (run.won || run.lost) break;
    steps++;

    const curTimer = minAliveTimer(run);
    if (curTimer < minTimerSeen) minTimerSeen = curTimer;

    const exposed = getExposedColors(run);
    const openSlot = run.walls.findIndex((w, i) => !w && !(run.sealedSlots[i] > 0));
    const freeSlots = run.walls.filter((w, i) => !w && !(run.sealedSlots[i] > 0)).length;
    if (openSlot === -1) wallFullSteps++;

    const fogLimit = run.level.fogVisible || 3;
    const cands = [];
    if (openSlot !== -1) {
      for (let col = 0; col < 3; col++) {
        if (!puzzle.canDeploy(run, col)) continue;
        const head = run.queues[col][0];
        const isWild = head.color === 'W' || head.type === 'wild';
        const matchCount = isWild ? Object.values(exposed).reduce((a, b) => a + b, 0) : (exposed[head.color] || 0);
        // 严格遵守队列迷雾：只观察未被迷雾遮挡的前 fogLimit 层（最多 3 层）
        let visibleLookahead = 0;
        for (let r = 1; r < Math.min(fogLimit, 3, run.queues[col].length); r++) {
          const behind = run.queues[col][r];
          const m = behind.color === 'W' ? 3 : (exposed[behind.color] || 0);
          visibleLookahead += m * (r === 1 ? 3.5 : 1.2);
        }
        const bombAlive = run.timerGroups.some((g) => puzzle.isGroupAlive(run.cells, g) && (isWild || g.color === head.color));
        let score = 0;
        if (matchCount > 0) {
          const bombBonus = bombAlive && random() < profile.bombAwareness ? 45 : 0;
          score = 100 + matchCount * 8 + bombBonus + (isWild ? profile.wildBias : 0);
        } else {
          // 迷雾遮挡下无法偷看隐藏队列长度，改用不确定性扰动
          const lenHint = fogLimit >= 3 ? run.queues[col].length * 1.2 : random() * 3.5;
          score = visibleLookahead + lenHint;
        }
        cands.push({ col, matchCount, score, isWild });
      }
    }

    const matching = cands.filter((c) => c.matchCount > 0);
    if (run.removed < run.count && matching.length === 0) {
      if (openSlot !== -1 && cands.length > 0) noMatchSteps++;
      const progress = run.removed / run.count;
      blockedByPhase[progress < 0.4 ? 0 : progress < 0.7 ? 1 : 2]++;
    }

    // 1) 有匹配队首时出兵（模拟偶尔次优匹配或误点其他列）
    if (matching.length > 0) {
      if (cands.length > 1 && (freeSlots >= 2 || random() < 0.35) && random() < profile.mistakeDeployChance) {
        const pick = cands[Math.floor(random() * cands.length)];
        puzzle.deployArcher(run, pick.col, clock.now);
        clock.now += 600;
        continue;
      }
      matching.sort((a, b) => b.score - a.score);
      const pick = (matching.length > 1 && random() < profile.suboptimalMatchChance)
        ? matching[Math.floor(random() * matching.length)]
        : matching[0];
      puzzle.deployArcher(run, pick.col, clock.now);
      clock.now += 600;
      continue;
    }

    // 2) 无直接匹配时：有 2+ 空位时，普通/休闲玩家常倾向先挖队列（尤其在迷雾下）再考虑转盘
    const fogDigBoost = fogLimit <= 1 ? 0.25 : (fogLimit === 2 ? 0.12 : 0);
    if (cands.length > 0 && freeSlots >= 2 && random() < Math.min(0.85, profile.digBeforeRotateChance + fogDigBoost)) {
      cands.sort((a, b) => b.score - a.score);
      const blindPickChance = fogLimit <= 1 ? 0.65 : (fogLimit === 2 ? 0.35 : 0.2);
      const pick = (cands.length > 1 && random() < blindPickChance)
        ? cands[Math.floor(random() * cands.length)]
        : cands[0];
      puzzle.deployArcher(run, pick.col, clock.now);
      clock.now += 600;
      continue;
    }

    // 3) 尝试旋转：使用游戏真实单步预览 previewRotateHits + 有限试探
    if (run.level.canRotate && run.turns > 0) {
      const allMoves = listValidRotations(run);
      // 模拟玩家在四宫格时不会每次把全部 10 种旋转都试一遍
      const inspected = [];
      for (const m of allMoves) {
        if (allMoves.length <= 2 || random() < profile.rotateInspectRatio) inspected.push(m);
      }
      if (!inspected.length && allMoves.length) inspected.push(allMoves[Math.floor(random() * allMoves.length)]);

      const scored = inspected.map((m) => ({
        ...m,
        hits: puzzle.previewRotateHits(run, m.whole, m.tile, m.cw)
      }));
      const positive = scored.filter((m) => m.hits > 0);
      let chosen = null;
      if (positive.length > 0) {
        if (allMoves.length > 2 && random() < profile.wastedRotateChance) {
          chosen = allMoves[Math.floor(random() * allMoves.length)];
        } else {
          positive.sort((a, b) => b.hits - a.hits);
          chosen = (positive.length > 1 && random() < profile.suboptimalRotateChance)
            ? positive[Math.floor(random() * positive.length)]
            : positive[0];
        }
      } else if (allMoves.length > 0 && random() < profile.blindRotateChance) {
        // 单步预览为 0（如方向盾需转 180°）时，玩家试探性旋转一次
        chosen = allMoves[Math.floor(random() * allMoves.length)];
      }
      if (chosen) {
        run.whole = chosen.whole;
        run.selected = chosen.tile;
        run.turns--;
        puzzle.rotateBoard(run, chosen.cw, clock.now, false);
        clock.now += 450;
        continue;
      }
    }

    // 4) 旋转无解或已用尽时：有缓冲槽位则继续挖队列
    if (cands.length > 0 && (freeSlots >= 2 || (freeSlots === 1 && run.recalls > 0))) {
      cands.sort((a, b) => b.score - a.score);
      const pick = (cands.length > 1 && fogLimit <= 1) ? cands[Math.floor(random() * cands.length)] : cands[0];
      puzzle.deployArcher(run, pick.col, clock.now);
      clock.now += 600;
      continue;
    }

    // 5) 使用撤退令召回卡在箭楼的弓手
    if (run.recalls > 0) {
      const stuck = run.walls.map((w, i) => (w && w.phase === 'wall' ? i : -1)).filter((i) => i >= 0);
      if (stuck.length) {
        const slot = stuck[Math.floor(random() * stuck.length)];
        if (puzzle.recallArcher(run, slot, clock.now)) {
          clock.now += 500;
          continue;
        }
      }
    }

    // 6) 兜底出兵
    if (cands.length > 0) {
      puzzle.deployArcher(run, cands[0].col, clock.now);
      clock.now += 600;
      continue;
    }

    // 7) 兜底旋转
    if (run.level.canRotate && run.turns > 0) {
      const allMoves = listValidRotations(run);
      const m = allMoves[Math.floor(random() * allMoves.length)];
      run.whole = m.whole;
      run.selected = m.tile;
      run.turns--;
      puzzle.rotateBoard(run, m.cw, clock.now, false);
      clock.now += 450;
      continue;
    }

    stalled = true;
    break;
  }

  return {
    id: run.level.id,
    title: run.level.title,
    chapter: run.level.chapter,
    won: run.won,
    lost: run.lost,
    blockedByPhase,
    noMatchSteps,
    wallFullSteps,
    status: run.won ? 'won' : run.lost ? 'lost' : stalled ? 'stalled' : 'stepLimit',
    reason: run.lostReason || (run.won ? '' : `stalled (${run.removed}/${run.count})`),
    removed: run.removed,
    count: run.count,
    steps,
    turnsTotal: run.level.turns,
    turnsLeft: run.turns,
    turnsUsed: run.level.turns - run.turns,
    recallsTotal: run.level.recalls,
    recallsLeft: run.recalls,
    recallsUsed: run.level.recalls - run.recalls,
    minTimerRemaining: minTimerSeen === Infinity ? null : minTimerSeen
  };
}

function main() {
  const failures = [];
  let passed = 0;
  for (let i = 0; i < puzzle.levels.length; i++) {
    let bestRes = null;
    for (let strat = 0; strat < 6; strat++) {
      const res = solveLevel(i, strat);
      bestRes = res;
      if (res.won) break;
    }
    if (bestRes.won) {
      passed++;
    } else {
      failures.push(bestRes);
    }
  }
  console.log(`Solver result: ${passed} / ${puzzle.levels.length} levels solved!`);
  if (failures.length) {
    console.log('\nFailed / hard levels:');
    failures.forEach((f) => {
      console.log(`  L${String(f.id).padStart(3, '0')} [Ch${f.chapter}] ${f.title}: ${f.reason} (removed ${f.removed}/${f.count}, turnsLeft=${f.turnsLeft}, recallsLeft=${f.recallsLeft})`);
    });
    process.exit(1);
  }
}

if (require.main === module) main();
module.exports = { solveLevel, simulatePlayer };
