// Размер строки: число буын, слияние гласных на стыке слов, цезура.
// Схемы цезур — docs/PROSODY.md, §2.

export const METERS = {
  7: { size: 7, label: '7 буын · жыр', patterns: [[4, 3], [3, 4]] },
  8: { size: 8, label: '8 буын · жыр', patterns: [[4, 4], [3, 5], [5, 3]] },
  11: { size: 11, label: '11 буын · қара өлең', patterns: [[3, 4, 4], [4, 3, 4], [4, 4, 3]] },
};
export const METER_SIZES = Object.keys(METERS).map(Number);

function* combinations(arr, k, start = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = start; i < arr.length; i++) { acc.push(arr[i]); yield* combinations(arr, k, i + 1, acc); acc.pop(); }
}

/** Позиции границ слов (в слогах) с учётом применённых слияний. */
function boundaries(words, elided) {
  const out = [];
  let cum = 0;
  words.forEach((w, i) => {
    cum += w.count;
    if (elided.has(i)) cum -= 1; // слияние между словом i и i+1 съедает один слог
    if (i < words.length - 1 && !w.joinNext) out.push(cum);
  });
  return { list: out, total: cum };
}

function fitCaesura(bounds, total, size) {
  const meter = METERS[size];
  if (!meter || total !== size) return null;
  let best = null;
  meter.patterns.forEach((pattern, rank) => {
    const cuts = [];
    let c = 0;
    for (let k = 0; k < pattern.length - 1; k++) { c += pattern[k]; cuts.push(c); }
    const hits = cuts.filter((x) => bounds.includes(x)).length;
    const score = hits / cuts.length - rank * 0.01; // при равенстве — более типичная схема
    if (!best || score > best.score) best = { pattern, cuts, hits, exact: hits === cuts.length, score, primary: rank === 0 };
  });
  return best;
}

/**
 * @param {Array<{count:number, word:string, joinNext?:boolean}>} words
 * @param {number[]} elisionSlots индексы слов i, после которых возможно слияние с i+1
 * @param {number} target размер (7, 8, 11) или 0 — без проверки
 */
export function analyzeMeter(words, elisionSlots, target) {
  const plain = words.reduce((a, w) => a + w.count, 0);
  const min = plain - elisionSlots.length;
  const res = { count: plain, minCount: min, target, ok: null, delta: null, elisions: [], caesura: null };
  if (!target) return res;
  const need = plain - target;
  let chosen = new Set();
  if (need > 0 && need <= elisionSlots.length) {
    // перебираем, какие слияния применить, чтобы цезура легла на границы слов
    let best = null;
    for (const combo of combinations(elisionSlots, need)) {
      const set = new Set(combo);
      const b = boundaries(words, set);
      const fit = fitCaesura(b.list, b.total, target);
      const sc = fit ? fit.score : -1;
      if (!best || sc > best.sc) best = { set, sc };
      if (sc >= 1) break;
    }
    chosen = best.set;
  }
  const b = boundaries(words, chosen);
  res.elisions = [...chosen];
  res.delta = b.total - target;
  res.ok = res.delta === 0;
  res.viaElision = res.ok && chosen.size > 0;
  res.caesura = fitCaesura(b.list, b.total, target);
  res.boundaries = b.list;
  return res;
}
