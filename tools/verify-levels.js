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
    const anyCanShoot = run.walls.some((w) => w && w.phase === 'wall' && w.count > 0 && puzzle.findTarget?.(run, w));
    if (run.won || run.lost) break;
    if (run.arrows.length === 0 && !anyMoving && run.removed === prevRemoved && prevArrows === 0) {
      // Advance once more by 80ms to ensure shotPause elapsed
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

function solveLevel(index, strategy = 0) {
  const run = puzzle.createRun(index);
  // Bypass interactive guide locks for pure mechanical solvability check
  run.guideIndex = (run.level.guides || []).length;
  const clock = { now: 1000 };

  let steps = 0;
  while (steps++ < 120 && !run.won && !run.lost) {
    settleBattle(run, clock);
    if (run.won || run.lost) break;

    const exposed = getExposedColors(run);
    const openSlot = run.walls.findIndex((w, i) => !w && !(run.sealedSlots[i] > 0));

    // Score each deployable column
    const colCandidates = [];
    if (openSlot !== -1) {
      for (let col = 0; col < 3; col++) {
        if (!puzzle.canDeploy(run, col)) continue;
        const head = run.queues[col][0];
        const isWild = head.color === 'W' || head.type === 'wild';
        const matchCount = isWild ? Object.values(exposed).reduce((a, b) => a + b, 0) : (exposed[head.color] || 0);
        // Check if next archer behind head matches exposed colors
        const next = run.queues[col][1];
        const nextMatch = next ? ((next.color === 'W' ? 3 : (exposed[next.color] || 0))) : 0;
        let score = 0;
        if (matchCount > 0) {
          const wildBias = strategy === 4 ? -45 : (strategy === 1 ? 40 : 5);
          const bombBonus = (strategy >= 4 && run.timerGroups.some((g) => puzzle.isGroupAlive(run.cells, g) && (isWild || g.color === head.color))) ? 60 : 0;
          score = 100 + matchCount * 10 + (isWild ? wildBias : 0) + (strategy === 2 ? head.count : 0) + bombBonus;
        } else {
          score = nextMatch * 4 + (run.queues[col].length * (strategy === 3 || strategy === 5 ? 4 : 1));
        }
        colCandidates.push({ col, matchCount, score, isWild });
      }
    }

    colCandidates.sort((a, b) => b.score - a.score);
    const bestCol = colCandidates[0];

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

    break;
  }

  return {
    id: run.level.id,
    title: run.level.title,
    chapter: run.level.chapter,
    won: run.won,
    lost: run.lost,
    reason: run.lostReason || (run.won ? '' : `stalled (${run.removed}/${run.count})`),
    removed: run.removed,
    count: run.count,
    turnsLeft: run.turns,
    recallsLeft: run.recalls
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

main();
