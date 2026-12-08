// Холст «ожидалось / сыграно»: по горизонтали время, сверху эталон, снизу удары.

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';

/**
 * @param {HTMLCanvasElement} cv
 * @param {{sched:object, onsets:Array<{time:number, level:number}>, result?:object, now?:number, tol:number}} d
 */
export function drawTimeline(cv, { sched, onsets, result = null, now = null, tol }) {
  const dpr = globalThis.devicePixelRatio || 1;
  const W = cv.clientWidth || 600, H = cv.clientHeight || 200;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!sched) return;
  const C = { fg: css('--fg'), mut: css('--mut'), soft: css('--soft'), acc: css('--beat'), gold: css('--gold'), err: css('--err'), ok: css('--ok') };
  const pad = 14, t0 = sched.start - sched.stepDur, t1 = sched.end + sched.stepDur;
  const x = (t) => pad + ((t - t0) / (t1 - t0)) * (W - pad * 2);
  const midY = H * 0.5;

  // такты
  g.fillStyle = C.soft;
  for (let t = sched.start; t <= sched.end + 1e-6; t += sched.barDur) g.fillRect(x(t), 6, 1, H - 12);
  g.font = '11px system-ui, sans-serif';
  g.fillStyle = C.mut;
  g.fillText('үлгі', pad, 14);
  g.fillText('ойналды', pad, H - 6);
  g.fillStyle = C.soft;
  g.fillRect(pad, midY, W - pad * 2, 1);

  // допуск и эталонные доли
  for (const e of sched.events) {
    const X = x(e.t);
    if (e.kind === 'rest') {
      g.strokeStyle = C.mut; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X, midY - 22); g.lineTo(X, midY - 4); g.stroke(); g.setLineDash([]);
      continue;
    }
    g.fillStyle = C.soft;
    g.fillRect(x(e.t - tol), midY - 2, x(e.t + tol) - x(e.t - tol), 4);
    g.fillStyle = e.kind === 'A' ? C.gold : C.acc;
    const hgt = e.kind === 'A' ? 30 : 18;
    g.fillRect(X - 1.5, midY - 4 - hgt, 3, hgt);
  }

  // удары
  const status = new Map();
  if (result) {
    for (const r of result.results) if (r.onset) status.set(r.onset.time, r.status);
    for (const ex of result.extras) status.set(ex.time, ex.type === 'rest' ? 'rest' : 'extra');
  }
  const lv = onsets.map((o) => o.level).filter(Number.isFinite);
  const lo = lv.length ? Math.min(...lv) : -40, hi = lv.length ? Math.max(...lv) : -10;
  for (const o of onsets) {
    if (o.time < t0 || o.time > t1) continue;
    const st = status.get(o.time);
    g.fillStyle = !st ? C.fg : st === 'hit' ? C.ok : st === 'early' || st === 'late' ? C.gold : C.err;
    const norm = Number.isFinite(o.level) && hi > lo ? (o.level - lo) / (hi - lo) : 0.5;
    const hgt = 12 + norm * 26;
    g.fillRect(x(o.time) - 1.5, midY + 4, 3, hgt);
  }
  // пропуски
  if (result) {
    g.strokeStyle = C.err; g.lineWidth = 2;
    for (const r of result.results) {
      if (r.status !== 'miss') continue;
      const X = x(r.t), Y = midY + 16;
      g.beginPath(); g.moveTo(X - 4, Y - 4); g.lineTo(X + 4, Y + 4); g.moveTo(X + 4, Y - 4); g.lineTo(X - 4, Y + 4); g.stroke();
    }
    g.lineWidth = 1;
  }
  if (now !== null && now >= t0 && now <= t1) { g.fillStyle = C.err; g.fillRect(x(now), 4, 2, H - 8); }
}
