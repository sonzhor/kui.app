// Темп речи по огибающей громкости: пики огибающей ≈ слоги, провалы ≈ паузы.
// Это ОЦЕНКА (как в прототипе): слитные слоги дают один пик, согласные шумы — лишние.

/**
 * @param {Array<{t:number, v:number}>} levels уровень (RMS) с шагом ~20 мс
 * @param {{window?:number, minGap?:number, pauseSec?:number}} [o]
 * @returns {{rate:number, pauses:number, span:number}|null} null — мало данных или тишина
 */
export function speechPace(levels, { window = 5, minGap = 0.11, pauseSec = 0.3 } = {}) {
  if (!levels.length) return null;
  const now = levels[levels.length - 1].t;
  const w = levels.filter((x) => now - x.t < window);
  if (w.length < 20) return null;
  const mx = Math.max(...w.map((x) => x.v));
  if (mx < 0.02) return null;
  let peaks = 0, last = -Infinity, pauses = 0, silentFrom = 0, voiced = false;
  w.forEach((x, i) => {
    if (i && i < w.length - 1 && x.v > w[i - 1].v && x.v >= w[i + 1].v && x.v > 0.45 * mx && x.t - last > minGap) { peaks++; last = x.t; }
    if (x.v < 0.15 * mx) { silentFrom = silentFrom || x.t; } else {
      if (silentFrom && voiced && x.t - silentFrom > pauseSec) pauses++;
      silentFrom = 0;
      voiced = true;
    }
  });
  const span = w[w.length - 1].t - w[0].t || 1;
  return { rate: Math.round((peaks / span) * 10) / 10, pauses, span };
}
