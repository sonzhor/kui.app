// Калибровка микрофона: шумовой пол и задержка (латентность) системы.
//
// Задержка, которую нужно вычесть из времени атаки, — это сумма задержки вывода
// (пока щелчок дойдёт до ушей) и задержки ввода (пока удар дойдёт до анализатора).
// Петля «динамик → микрофон» измеряет ровно эту сумму: играем щелчки, слушаем их же.
// Альтернатива — постукивание в такт: оно включает и привычку человека спешить/опаздывать.

/** Медиана и разброс задержки между запланированными щелчками и найденными атаками. */
export function estimateLatency(scheduled, onsets, { maxLatency = 0.5, minMatches = 4, maxSpread = 0.015 } = {}) {
  const deltas = [];
  const used = new Set();
  for (const t of scheduled) {
    let best = -1, bd = Infinity;
    onsets.forEach((o, i) => {
      const d = o.time - t;
      if (!used.has(i) && d >= -0.05 && d <= maxLatency && Math.abs(d) < Math.abs(bd)) { bd = d; best = i; }
    });
    if (best >= 0) { used.add(best); deltas.push(bd); }
  }
  if (deltas.length < minMatches) {
    return { ok: false, reason: `${scheduled.length} дыбыстың ${deltas.length}-і ғана табылды. Дыбысты қаттырақ қойыңыз немесе микрофонды жақындатыңыз.` };
  }
  const s = [...deltas].sort((a, b) => a - b);
  const med = s[s.length >> 1];
  const mad = [...deltas.map((d) => Math.abs(d - med))].sort((a, b) => a - b)[deltas.length >> 1];
  if (mad > maxSpread) {
    return { ok: false, latency: med, spread: mad, reason: `Шашырау тым үлкен (±${Math.round(mad * 1000)} мс): шу немесе жаңғырық кедергі келтіреді. Тыныш жерде қайталаңыз.` };
  }
  return { ok: true, latency: med, spread: mad, matched: deltas.length };
}

/** Профиль шума по записи тишины: уровень пола и порог срабатывания (+12 дБ). */
export function noiseProfile(samples, sampleRate, frame = 1024) {
  const dbs = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let e = 0;
    for (let j = 0; j < frame; j++) e += samples[i + j] * samples[i + j];
    dbs.push(20 * Math.log10(Math.sqrt(e / frame) + 1e-9));
  }
  dbs.sort((a, b) => a - b);
  const p90 = dbs[Math.floor(dbs.length * 0.9)] ?? -90;
  return { floorDb: p90, gateDb: Math.min(-20, Math.max(-70, p90 + 12)), seconds: samples.length / sampleRate };
}
