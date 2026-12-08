// Персональные рекомендации по результату ритмической сессии.

/**
 * @param {ReturnType<import('./evaluate.js').evaluateSession>} r
 * @param {{bpm:number, pattern:{steps:string, bpm:number[]}, tol:number}} ctx
 * @returns {Array<{id:string, text:string, priority:number}>}
 */
export function rhythmAdvice(r, { bpm, pattern, tol }) {
  const out = [];
  const ms = (s) => Math.round(Math.abs(s) * 1000);
  const c = r.counts;
  if (!c.total) return [{ id: 'empty', text: 'Бағалау үшін жаттығу тым қысқа болды.', priority: 1 }];
  if (c.miss / c.total > 0.4) out.push({ id: 'misses', text: `${c.total} соққының ${c.miss}-і өткізіліп кетті. Егер ойнаған болсаңыз, микрофон оларды естімеген: «Калибрлеуде» деңгейді тексеріп, домбыраны жақынырақ ұстаңыз.`, priority: 10 });
  if (Math.abs(r.timing.bias) > tol * 0.4 && r.results.some((x) => x.onset)) {
    out.push({ id: 'bias', text: r.timing.bias > 0 ? `Сіз орта есеппен ${ms(r.timing.bias)} мс кешігесіз. Метроном дыбысын тыңдап, одан кейін емес, бірге соғыңыз.` : `Сіз орта есеппен ${ms(r.timing.bias)} мс асығасыз. Метроном дыбысын күтіңіз, оны алдын ала «болжамаңыз».`, priority: 8 });
  }
  if (r.timing.jitter > tol * 0.6) out.push({ id: 'jitter', text: `Соққылардың шашырауы ±${ms(r.timing.jitter)} мс. Қарқынды ${Math.max(40, bpm - 12)} BPM-ге дейін түсіріп, шашырау ${ms(tol * 0.5)} мс-тан азайғанша тек ширек үлестерді ойнаңыз.`, priority: 7 });
  if (Math.abs(r.timing.driftMsPer10s) > 25) out.push({ id: 'drift', text: r.timing.driftMsPer10s > 0 ? 'Соңына қарай баяулайсыз: жаттығудың екінші жартысында метрономды қадағалаңыз.' : 'Соңына қарай жылдамдайсыз: қарқынды ұстаңыз, әсіресе қайталанатын тактілерде.', priority: 6 });
  if (c.restHit) out.push({ id: 'rests', text: `Үзіліске соғылған соққы: ${c.restHit}. Үзілісте ішекті алақанмен басып, оны дауыстап санаңыз.`, priority: 6 });
  if (c.extra) out.push({ id: 'extra', text: `Артық соққы: ${c.extra} (қос соққы немесе ішек байқаусыз тиген). Білекті азырақ қозғалтып ойнаңыз.`, priority: 5 });
  const weak = r.perStep.filter((s) => s.accuracy !== null && !s.rest).sort((a, b) => a.accuracy - b.accuracy)[0];
  if (weak && weak.accuracy < 0.7) out.push({ id: 'weak-step', text: `Ең әлсізі — тактінің ${weak.index + 1}-қадамы (${Math.round(weak.accuracy * 100)} %)${weak.meanDt ? `, орта есеппен ${ms(weak.meanDt)} мс ${weak.meanDt > 0 ? 'кеш' : 'ерте'}` : ''}. Тактіні баяу қайталап, осы қадамды дауыстап санаңыз.`, priority: 5 });
  if (!r.accent.distinct && r.accent.reason !== 'соққы аз' && /A/.test(pattern.steps) && /n/.test(pattern.steps)) {
    out.push({ id: 'accent-flat', text: 'Екпін естілмейді: қатты және ақырын соққылар бірдей дерлік. Екпінді үлестерді айқынырақ соғыңыз.', priority: 4 });
  } else if (r.accent.distinct && r.accent.checked && r.accent.ok / r.accent.checked < 0.75) {
    out.push({ id: 'accent', text: `Екпін соққылардың ${Math.round((r.accent.ok / r.accent.checked) * 100)} %-ында өз орнында. Тек белгіленген үлестерді бөліп көрсетіңіз.`, priority: 4 });
  }
  const [lo, , hi] = pattern.bpm;
  if (r.score >= 90) out.push({ id: 'up', text: bpm + 6 <= hi + 20 ? `Тамаша. Қарқынды ${bpm + 6} BPM-ге көтеріңіз.` : 'Тамаша. Келесі ырғаққа өтіңіз.', priority: 2 });
  else if (r.score < 50) out.push({ id: 'down', text: `Қарқынды ${Math.max(lo - 10, bpm - 12)} BPM-ге дейін түсіріп, қайталаңыз.`, priority: 3 });
  if (!out.length) out.push({ id: 'repeat', text: 'Жақсы. Тағы бір рет қайталап, нәтижені салыстырыңыз.', priority: 1 });
  return out.sort((a, b) => b.priority - a.priority);
}
