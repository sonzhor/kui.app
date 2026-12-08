// Оценка игры: выравнивание ударов с эталоном, точность, акценты, темп, паузы, статистика.

/**
 * Оптимальное монотонное выравнивание (динамическое программирование).
 * Ожидаемые удары и найденные атаки идут по времени; каждая пара сопоставляется
 * не более одного раза. Стоимость: пропуск 1, лишний удар 0.8, совпадение (dt/window)²·0.9.
 * @param {number[]} exp времена ожидаемых ударов
 * @param {number[]} got времена атак
 * @returns {Array<[number, number]>} пары индексов [exp, got]
 */
export function alignOnsets(exp, got, window, { miss = 1, extra = 0.8 } = {}) {
  const n = exp.length, m = got.length;
  const INF = 1e18;
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF));
  const from = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const c = cost[i][j];
      if (c === INF) continue;
      if (i < n && c + miss < cost[i + 1][j]) { cost[i + 1][j] = c + miss; from[i + 1][j] = 1; }
      if (j < m && c + extra < cost[i][j + 1]) { cost[i][j + 1] = c + extra; from[i][j + 1] = 2; }
      if (i < n && j < m) {
        const d = Math.abs(got[j] - exp[i]);
        if (d <= window) {
          const v = c + 0.9 * (d / window) ** 2;
          if (v < cost[i + 1][j + 1]) { cost[i + 1][j + 1] = v; from[i + 1][j + 1] = 3; }
        }
      }
    }
  }
  const pairs = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const f = from[i][j];
    if (f === 3) { pairs.push([i - 1, j - 1]); i--; j--; } else if (f === 1) i--; else j--;
  }
  return pairs.reverse();
}

/** Разделить уровни громкости на «тихие» и «громкие» (k-средних, k = 2). */
export function splitAccents(levels) {
  if (levels.length < 4) return { distinct: false, reason: 'соққы аз' };
  let lo = Math.min(...levels), hi = Math.max(...levels);
  if (hi - lo < 3) return { distinct: false, reason: 'соққылардың қаттылығы бірдей дерлік', lo, hi };
  for (let it = 0; it < 20; it++) {
    const mid = (lo + hi) / 2;
    const L = levels.filter((x) => x < mid), H = levels.filter((x) => x >= mid);
    if (!L.length || !H.length) break;
    lo = L.reduce((a, b) => a + b, 0) / L.length;
    hi = H.reduce((a, b) => a + b, 0) / H.length;
  }
  const threshold = (lo + hi) / 2;
  const distinct = hi - lo >= 3;
  return { distinct, threshold, lo, hi, gap: hi - lo, reason: distinct ? '' : 'қатты және ақырын соққылардың айырмасы 3 дБ-ден аз' };
}

function linreg(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const std = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : 0; };

/**
 * @param {object} p
 * @param {Array<{t:number, kind:'A'|'n'|'rest', index:number, bar:number}>} p.events расписание
 * @param {Array<{time:number, level:number}>} p.onsets атаки (уже с вычтенной задержкой)
 * @param {number} p.tol допуск, с (например 0.07)
 * @param {number} p.stepDur длительность шага, с
 * @param {number} p.bpm
 * @param {number} [p.stopTime] момент остановки: доли после него не оцениваются
 * @param {number} p.stepsPerBar
 */
export function evaluateSession({ events, onsets, tol, stepDur, bpm, stopTime = Infinity, stepsPerBar }) {
  const window = Math.min(0.45 * stepDur, Math.max(tol * 2.2, 0.08));
  const played = events.filter((e) => e.t <= stopTime - window * 0.5);
  const expect = played.filter((e) => e.kind !== 'rest');
  const rests = played.filter((e) => e.kind === 'rest');
  const ons = onsets.filter((o) => o.time <= stopTime).slice().sort((a, b) => a.time - b.time);
  const firstT = played.length ? played[0].t - window : -Infinity;
  const relevant = ons.filter((o) => o.time >= firstT);
  const pairs = alignOnsets(expect.map((e) => e.t), relevant.map((o) => o.time), window);

  const results = expect.map((e) => ({ ...e, status: 'miss', dt: null, onset: null }));
  const matchedOnsets = new Set();
  for (const [i, j] of pairs) {
    const dt = relevant[j].time - expect[i].t;
    results[i].dt = dt;
    results[i].onset = relevant[j];
    results[i].status = Math.abs(dt) <= tol ? 'hit' : dt < 0 ? 'early' : 'late';
    matchedOnsets.add(j);
  }
  // Лишние удары: в паузу или просто лишние (двойной удар, шум)
  const extras = relevant.filter((_, j) => !matchedOnsets.has(j)).map((o) => {
    const rest = rests.find((r) => Math.abs(r.t - o.time) <= window);
    return { time: o.time, type: rest ? 'rest' : 'extra', rest };
  });

  // Акценты: только относительная громкость своих же ударов
  const hits = results.filter((r) => r.onset);
  const acc = splitAccents(hits.map((r) => r.onset.level));
  let accentChecked = 0, accentOk = 0;
  if (acc.distinct) {
    hits.forEach((r) => {
      r.loud = r.onset.level >= acc.threshold;
      r.accentOk = (r.kind === 'A') === r.loud;
      accentChecked++;
      if (r.accentOk) accentOk++;
    });
  }

  // Время
  const dts = hits.map((r) => r.dt);
  const bias = mean(dts), jitter = std(dts), meanAbs = mean(dts.map(Math.abs));
  // Темп: регрессия времени ударов на ожидаемое время
  const reg = linreg(hits.map((r) => r.t), hits.map((r) => r.onset.time));
  const playedBpm = reg && reg.slope > 0.5 && reg.slope < 2 ? bpm / reg.slope : null;
  const drift = linreg(hits.map((r) => r.t), dts); // с/с: + замедляетесь, − ускоряетесь
  const driftMsPer10s = drift ? drift.slope * 10000 : 0;
  // Стабильность: разброс межударных интервалов относительно эталона
  const ioiErr = [];
  for (let k = 1; k < hits.length; k++) {
    const e = hits[k].t - hits[k - 1].t;
    if (e > 0 && e <= stepDur * 2.01) ioiErr.push((hits[k].onset.time - hits[k - 1].onset.time) / e - 1);
  }
  const stability = ioiErr.length ? 1 - Math.min(1, std(ioiErr) * 4) : null;

  // По шагам такта и по тактам
  const perStep = Array.from({ length: stepsPerBar }, (_, i) => {
    const rs = results.filter((r) => r.index === i);
    const rst = rests.filter((r) => r.index === i);
    if (!rs.length) return { index: i, rest: rst.length > 0, accuracy: rst.length ? 1 - Math.min(1, extras.filter((x) => x.rest && x.rest.index === i).length / rst.length) : null, n: rst.length };
    const good = rs.filter((r) => r.status === 'hit').length;
    return { index: i, rest: false, accuracy: good / rs.length, n: rs.length, meanDt: mean(rs.filter((r) => r.dt !== null).map((r) => r.dt)) };
  });
  const bars = [...new Set(played.map((e) => e.bar))].map((b) => {
    const rs = results.filter((r) => r.bar === b);
    return { bar: b, accuracy: rs.length ? rs.filter((r) => r.status === 'hit').length / rs.length : 1 };
  });

  const counts = {
    total: results.length,
    hit: results.filter((r) => r.status === 'hit').length,
    early: results.filter((r) => r.status === 'early').length,
    late: results.filter((r) => r.status === 'late').length,
    miss: results.filter((r) => r.status === 'miss').length,
    extra: extras.filter((x) => x.type === 'extra').length,
    restHit: extras.filter((x) => x.type === 'rest').length,
    accentWrong: accentChecked - accentOk,
  };
  const timing = results.length ? mean(results.map((r) => (r.status === 'miss' ? 0 : Math.abs(r.dt) <= tol ? 1 : Math.max(0, 1 - (Math.abs(r.dt) - tol) / tol)))) : 0;
  const extraPenalty = results.length ? Math.min(0.5, (counts.extra + counts.restHit) / results.length) : 0;
  const accentFactor = acc.distinct && accentChecked ? 0.85 + 0.15 * (accentOk / accentChecked) : 1;
  const score = Math.round(Math.max(0, Math.min(1, (timing - extraPenalty) * accentFactor)) * 100);

  return {
    score, counts, results, extras, window,
    timing: { bias, jitter, meanAbs, playedBpm, driftMsPer10s, stability },
    accent: { ...acc, checked: accentChecked, ok: accentOk },
    perStep, bars,
    completed: stopTime === Infinity || (events.length && stopTime >= events[events.length - 1].t),
  };
}
