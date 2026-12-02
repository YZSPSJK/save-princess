#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const puzzle = require('../js/puzzle.js');
const { solveLevel, simulatePlayer } = require('./verify-levels.js');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} 读取失败：${error.message}`);
  }
}

function integer(value, min, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function probability(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round2(v) {
  return Number(v.toFixed(2));
}

function validateModel(model) {
  const fields = [
    'seed', 'trialsPerProfile', 'strategies', 'stepLimit',
    'scoreWeights', 'profiles', 'checkWavePeaks', 'strictWavePeaks', 'scoreRanges'
  ];
  if (!model || Array.isArray(model) || typeof model !== 'object' || Object.keys(model).some((k) => !fields.includes(k))) {
    throw new Error('模型须为 JSON 对象，字段见 tools/difficulty-model.json');
  }
  if (!integer(model.seed, 0) || !integer(model.trialsPerProfile, 1) || !integer(model.stepLimit, 1)) {
    throw new Error('seed 须为非负整数，trialsPerProfile 和 stepLimit 须为正整数');
  }
  if (!Array.isArray(model.strategies) || !model.strategies.length ||
      !model.strategies.every((s) => integer(s, 0, 5))) {
    throw new Error('strategies 须包含 0～5 的策略编号');
  }
  if (!model.scoreWeights || !probability(model.scoreWeights.fail) || !probability(model.scoreWeights.tension) ||
      Math.abs(model.scoreWeights.fail + model.scoreWeights.tension - 1) > 1e-6) {
    throw new Error('scoreWeights.fail 与 scoreWeights.tension 须在 0～1 之间且之和为 1');
  }
  if (!Array.isArray(model.profiles) || !model.profiles.length) {
    throw new Error('profiles 须为非空数组');
  }
  let weightSum = 0;
  for (const p of model.profiles) {
    if (!p || typeof p.name !== 'string' || !p.name || !probability(p.weight) || p.weight <= 0) {
      throw new Error('每个 profile 须含有效 name 和正权重 weight');
    }
    const probFields = [
      'bombAwareness', 'mistakeDeployChance', 'suboptimalMatchChance',
      'digBeforeRotateChance', 'rotateInspectRatio', 'suboptimalRotateChance',
      'wastedRotateChance', 'blindRotateChance'
    ];
    if (!probFields.every((f) => probability(p[f])) || !Number.isFinite(p.wildBias)) {
      throw new Error(`profile ${p.name} 参数范围无效`);
    }
    weightSum += p.weight;
  }
  if (Math.abs(weightSum - 1) > 1e-6) {
    throw new Error('profiles 权重之和须为 1');
  }
  const ranges = model.scoreRanges;
  if (ranges === undefined) return;
  if (!ranges || typeof ranges !== 'object' || Array.isArray(ranges)) throw new Error('scoreRanges 须为对象');
  for (const [tier, range] of Object.entries(ranges)) {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite) ||
        range[0] < 0 || range[1] > 100 || range[0] > range[1]) {
      throw new Error(`难度区间无效：${tier}`);
    }
  }
}

function readLevels(file) {
  const data = readJson(file);
  const levels = Array.isArray(data) ? data : [data];
  if (!levels.length) throw new Error(`${file} 没有关卡`);
  const ids = new Set();
  for (const [i, level] of levels.entries()) {
    const where = `${file} 第 ${i + 1} 条`;
    if (!level || !integer(level.id, 0) || ids.has(level.id)) throw new Error(`${where} 需要唯一的非负整数 id`);
    ids.add(level.id);
    const { rows, tileSize, queues } = level;
    if (!Array.isArray(rows) || !rows.length || !rows.every((r) => typeof r === 'string' && r.length === rows.length) ||
        !integer(tileSize, 1) || rows.length % tileSize || !integer(level.pixelScale ?? 2, 1)) {
      throw new Error(`${where} 需要方形棋盘、可整除边长的 tileSize 和正整数 pixelScale`);
    }
    if (!integer(level.slots, 1) || !Array.isArray(queues) || queues.length !== 3 ||
        !queues.every((q) => Array.isArray(q) && q.every((a) => a && typeof a.color === 'string' && a.color && integer(a.count, 1)))) {
      throw new Error(`${where} 需要正整数 slots、三列弓手队列及有效的颜色和箭量`);
    }
  }
  return levels;
}

// 每局独立播种：同一关单测、整批运行、调整文件顺序时得到完全一致的随机序列。
function trialRandom(seed, id, profileName, trial) {
  let state = createHash('sha256').update([seed, id, profileName, trial].join('/')).digest().readUInt32LE(0);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function resolveTargetRange(ranges, level) {
  if (!ranges) return null;
  if (level.isFinaleBoss && Object.hasOwn(ranges, 'finale')) return ranges.finale;
  const chKey = `ch${level.chapter}:${level.waveTier}`;
  if (Object.hasOwn(ranges, chKey)) return ranges[chKey];
  if (level.isChapterBoss && Object.hasOwn(ranges, 'boss')) return ranges.boss;
  if (Object.hasOwn(ranges, level.waveTier)) return ranges[level.waveTier];
  return ranges['*'] ?? null;
}

function rateLevel(level, index, model) {
  // 1. 0% 随机确定性求解基线（分离算法盲区与玩家失误）
  let detWon = 0;
  const detAnomalies = new Set();
  for (const strategy of model.strategies) {
    const det = solveLevel(index, strategy, {
      stepLimit: model.stepLimit,
      respectFog: true,
      randomDeployChance: 0
    });
    if (det.won) detWon++;
    else if (det.reason && det.reason.includes('用尽')) detAnomalies.add('BUG:noArch');
  }
  if (detWon === 0) detAnomalies.add('UNSOLVABLE');

  // 2. 多梯度拟真玩家模拟
  const profileStats = {};
  const totalOutcomes = { won: 0, lost: 0, stalled: 0, stepLimit: 0 };
  const failureReasons = {};
  const blockedDecisions = [0, 0, 0];
  let totalSimTrials = 0;
  let failedProgress = 0;
  let weightedFailScore = 0;
  let turnsUsedSum = 0;
  let recallsUsedSum = 0;
  let wallFullSum = 0;
  let noMatchSum = 0;
  let minTimerSum = 0;
  let minTimerCount = 0;

  for (const profile of model.profiles) {
    let won = 0;
    const pReasons = {};
    for (let t = 0; t < model.trialsPerProfile; t++) {
      const res = simulatePlayer(
        index,
        profile,
        trialRandom(model.seed, level.id, profile.name, t),
        { stepLimit: model.stepLimit }
      );
      totalSimTrials++;
      totalOutcomes[res.status]++;
      res.blockedByPhase.forEach((cnt, phase) => { blockedDecisions[phase] += cnt; });
      turnsUsedSum += res.turnsUsed;
      recallsUsedSum += res.recallsUsed;
      wallFullSum += res.wallFullSteps;
      noMatchSum += res.noMatchSteps;
      if (res.minTimerRemaining !== null) {
        minTimerSum += res.minTimerRemaining;
        minTimerCount++;
      }
      if (res.won) {
        won++;
      } else {
        const reason = res.lost ? res.reason : res.status;
        failureReasons[reason] = (failureReasons[reason] || 0) + 1;
        pReasons[reason] = (pReasons[reason] || 0) + 1;
        failedProgress += res.count ? res.removed / res.count : 0;
        if (reason.includes('用尽')) detAnomalies.add('BUG:noArch');
      }
    }
    const failRate = round2(100 * (model.trialsPerProfile - won) / model.trialsPerProfile);
    weightedFailScore += failRate * profile.weight;
    profileStats[profile.name] = {
      won,
      trials: model.trialsPerProfile,
      failRate,
      failureReasons: pReasons
    };
  }

  // 3. 过程张力分（Tension Score, 0~100）：打破 0 分地板效应
  const avgTurnsUsed = turnsUsedSum / totalSimTrials;
  const avgRecallsUsed = recallsUsedSum / totalSimTrials;
  const avgBlocked = blockedDecisions.reduce((a, b) => a + b, 0) / totalSimTrials;
  const avgWallFull = wallFullSum / totalSimTrials;
  const avgNoMatch = noMatchSum / totalSimTrials;
  const avgMinTimer = minTimerCount ? minTimerSum / minTimerCount : null;

  const turnRatio = Number.isFinite(level.turns) && level.turns > 0 ? clamp(avgTurnsUsed / level.turns, 0, 1) : 0;
  const recallRatio = level.recalls > 0 ? clamp(avgRecallsUsed / level.recalls, 0, 1) : (avgWallFull > 0 ? 1 : 0.5);
  const frictionRatio = clamp(avgBlocked / 12, 0, 1);
  const wallPressure = clamp(avgWallFull / 8, 0, 1);
  const timerPressure = avgMinTimer !== null ? clamp((10 - avgMinTimer) / 10, 0, 1) : 0;
  const pressureRatio = Math.max(wallPressure, timerPressure);

  const tensionScore = round2(100 * (
    0.40 * turnRatio +
    0.20 * recallRatio +
    0.25 * frictionRatio +
    0.15 * pressureRatio
  ));
  const failScore = round2(weightedFailScore);
  const score = round2(model.scoreWeights.fail * failScore + model.scoreWeights.tension * tensionScore);

  const failures = totalSimTrials - totalOutcomes.won;
  const target = resolveTargetRange(model.scoreRanges, level);
  const verdict = target === null ? 'unrated' : score < target[0] ? 'tooEasy' : score > target[1] ? 'tooHard' : 'pass';

  return {
    id: level.id,
    chapter: level.chapter,
    title: level.title,
    tier: level.waveTier,
    isBoss: Boolean(level.isChapterBoss),
    score,
    failScore,
    tensionScore,
    detSolveRate: round2(100 * detWon / model.strategies.length),
    detWon,
    detTotal: model.strategies.length,
    profiles: profileStats,
    target,
    verdict,
    anomalies: [...detAnomalies],
    outcomes: totalOutcomes,
    failureReasons,
    metrics: {
      avgTurnsUsed: round2(avgTurnsUsed),
      turnsTotal: level.turns,
      turnUsagePct: Number.isFinite(level.turns) && level.turns > 0 ? Math.round(100 * avgTurnsUsed / level.turns) : 0,
      avgRecallsUsed: round2(avgRecallsUsed),
      recallsTotal: level.recalls,
      avgBlocked: round2(avgBlocked),
      avgNoMatch: round2(avgNoMatch),
      avgWallFull: round2(avgWallFull),
      avgMinTimer: avgMinTimer !== null ? round2(avgMinTimer) : null
    },
    meanBlockedDecisionsByPhase: blockedDecisions.map((n) => round2(n / totalSimTrials)),
    meanFailedClearPercent: failures ? Math.round(100 * failedProgress / failures) : null
  };
}

function summarizeCurve(results) {
  const formal = results.filter((r) => r.id > 0 && r.chapter >= 1);
  const chapterSummary = [];
  const chapters = [...new Set(formal.map((r) => r.chapter))].sort((a, b) => a - b);
  for (const ch of chapters) {
    const list = formal.filter((r) => r.chapter === ch);
    const peaks = list.filter((r) => r.id % 5 === 0);
    const nonPeaks = list.filter((r) => r.id % 5 !== 0);
    const avg = (arr, fn) => (arr.length ? round2(arr.reduce((s, x) => s + fn(x), 0) / arr.length) : 0);
    chapterSummary.push({
      chapter: ch,
      count: list.length,
      avgScore: avg(list, (x) => x.score),
      avgFailScore: avg(list, (x) => x.failScore),
      avgTensionScore: avg(list, (x) => x.tensionScore),
      avgNonPeakScore: avg(nonPeaks, (x) => x.score),
      avgPeakScore: avg(peaks, (x) => x.score),
      bossScore: list.find((x) => x.isBoss)?.score ?? null
    });
  }

  // 每 5 关波峰检验（5*N 须高于同波前 4 关均值，且理想上高于或持平前 4 关最大值）
  const waveChecks = [];
  const byId = new Map(formal.map((r) => [r.id, r]));
  const maxId = formal.reduce((m, r) => Math.max(m, r.id), 0);
  for (let peakId = 5; peakId <= maxId; peakId += 5) {
    const peak = byId.get(peakId);
    if (!peak) continue;
    const pre = [];
    for (let id = peakId - 4; id < peakId; id++) {
      if (byId.has(id)) pre.push(byId.get(id));
    }
    if (!pre.length) continue;
    const preAvg = round2(pre.reduce((s, x) => s + x.score, 0) / pre.length);
    const preHardest = pre.reduce((a, b) => (b.score > a.score ? b : a));
    const status = peak.score >= preHardest.score
      ? 'strongPeak'
      : (peak.score > preAvg ? 'mildPeak' : 'inverted');
    waveChecks.push({
      wave: peakId / 5,
      chapter: peak.chapter,
      peakId,
      peakTitle: peak.title,
      peakScore: peak.score,
      preAvgScore: preAvg,
      preMaxId: preHardest.id,
      preMaxTier: preHardest.tier,
      preMaxScore: preHardest.score,
      status
    });
  }

  return { chapterSummary, waveChecks };
}

function main(args) {
  if (args.includes('--help')) {
    console.log('node tools/rate-levels.js [--model 模型.json] [--json] [关卡.json ...]\n退出码：0 完成，1 评分越界或存在异常，2 输入或执行错误');
    return;
  }
  let modelFile = path.join(__dirname, 'difficulty-model.json');
  let json = false;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (args[i] === '--model') {
      modelFile = args[++i];
      if (!modelFile || modelFile.startsWith('--')) throw new Error('--model 后需要文件路径');
    } else if (args[i].startsWith('-')) throw new Error(`未知选项：${args[i]}`);
    else files.push(args[i]);
  }
  if (!files.length) files.push(path.join(__dirname, '../levels.json'));
  const model = readJson(modelFile);
  validateModel(model);

  const results = [];
  for (const file of files) {
    const levels = readLevels(file);
    puzzle.loadLevels(levels);
    levels.forEach((level, index) => results.push({ file, ...rateLevel(level, index, model) }));
  }

  const curve = summarizeCurve(results);
  const rangeViolations = results.filter((r) => r.verdict === 'tooEasy' || r.verdict === 'tooHard').length;
  const anomalyCount = results.filter((r) => r.anomalies.length > 0).length;
  const invertedWaves = curve.waveChecks.filter((w) => w.status === 'inverted');
  const violations = rangeViolations + anomalyCount + (model.strictWavePeaks ? invertedWaves.length : 0);

  if (json) {
    console.log(JSON.stringify({
      model,
      levelCount: results.length,
      violations,
      rangeViolations,
      anomalyCount,
      curve,
      results
    }, null, 2));
  } else {
    const labels = { unrated: '仅评分', pass: '通过', tooEasy: '偏易', tooHard: '偏难' };
    console.log('关卡\t章\t档位\t综合分\t败率分\t张力分\t专家/普通/休闲败率\t均转/总\t卡点\t判定\t异常\t名称');
    for (const r of results) {
      const id = files.length > 1 ? `${r.file}#${r.id}` : r.id;
      const pStr = model.profiles.map((p) => `${Math.round(r.profiles[p.name].failRate)}%`).join('/');
      const turnStr = `${r.metrics.avgTurnsUsed}/${r.metrics.turnsTotal}`;
      const anom = r.anomalies.length ? r.anomalies.join(',') : '-';
      console.log([
        id, `Ch${r.chapter}`, r.tier || '-', r.score, r.failScore, r.tensionScore,
        pStr, turnStr, r.metrics.avgBlocked, labels[r.verdict], anom, r.title
      ].join('\t'));
    }

    if (curve.chapterSummary.length) {
      console.log('\n=== 章节难度趋势 ===');
      console.log('章节\t均分\t非波峰均分\t5*N波峰均分\tBoss分\t均败率分\t均张力分');
      for (const c of curve.chapterSummary) {
        console.log([`Ch${c.chapter}`, c.avgScore, c.avgNonPeakScore, c.avgPeakScore, c.bossScore ?? '-', c.avgFailScore, c.avgTensionScore].join('\t'));
      }
    }

    if (model.checkWavePeaks && curve.waveChecks.length) {
      console.log('\n=== 5*N 波峰校验 ===');
      const statusLabels = { strongPeak: '✅强波峰', mildPeak: '⚠️弱波峰', inverted: '❌倒挂' };
      for (const w of curve.waveChecks) {
        console.log(`W${String(w.wave).padStart(2, '0')} [Ch${w.chapter}] L${String(w.peakId).padStart(3)} (${w.peakScore}) vs 前4关均值(${w.preAvgScore}) / 最难L${w.preMaxId}[${w.preMaxTier}](${w.preMaxScore}) -> ${statusLabels[w.status]}`);
      }
      const strong = curve.waveChecks.filter((w) => w.status === 'strongPeak').length;
      const mild = curve.waveChecks.filter((w) => w.status === 'mildPeak').length;
      console.log(`波峰统计：强波峰 ${strong}/${curve.waveChecks.length}，弱波峰 ${mild}/${curve.waveChecks.length}，倒挂 ${invertedWaves.length}/${curve.waveChecks.length}。`);
    }

    console.log(`\n共 ${results.length} 关，区间越界 ${rangeViolations} 关，机制异常 ${anomalyCount} 关。`);
  }
  if (violations) process.exitCode = 1;
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
