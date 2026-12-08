// Учебные ритмические рисунки для домбры.
// Шаги: A — акцент (громче), n — обычный удар, - — пауза.
// strokes — РЕКОМЕНДУЕМЫЙ штрих (↓ қағыс вниз, ↑ вверх) для подсказки. Микрофон
// направление штриха не измеряет: оценивается только время и громкость (акцент).

export const PATTERNS = [
  { id: 'quarters', name: 'Төрт соқпа · ширек үлес', level: 1, beats: 4, subdiv: 1, steps: 'A n n n', strokes: '↓ ↓ ↓ ↓', bpm: [50, 70, 100], about: 'Әр үлеске бір соққы, екпін біріншісінде. Бірқалыпты қарқынның негізі.' },
  { id: 'eighths', name: 'Сегіздік · сегізінші үлес', level: 1, beats: 4, subdiv: 2, steps: 'A n n n A n n n', strokes: '↓ ↑ ↓ ↑ ↓ ↑ ↓ ↑', bpm: [50, 66, 96], about: 'Әр үлеске екі бірдей соққы, екпін 1 мен 3-те.' },
  { id: 'konyr', name: 'Қоңыр · 6/8', level: 2, beats: 2, subdiv: 3, steps: 'A n n A n n', strokes: '↓ ↑ ↑ ↓ ↑ ↑', bpm: [40, 56, 80], about: 'Үш үлесті пульсация, лирикалық күйлерге тән.' },
  { id: 'rests', name: 'Тыныс · үзілістермен', level: 2, beats: 4, subdiv: 2, steps: 'A n - n A n - n', strokes: '↓ ↑ · ↑ ↓ ↑ · ↑', bpm: [50, 70, 100], about: 'Үзілісті сақтау керек: үзіліске соғу қате саналады.' },
  { id: 'shabys', name: 'Шабыс · 3+3+2', level: 2, beats: 4, subdiv: 2, steps: 'A n n A n n A n', strokes: '↓ ↑ ↑ ↓ ↑ ↑ ↓ ↑', bpm: [56, 76, 110], about: '3+3+2 тең емес топтастыру, «секіретін» ырғақ.' },
  { id: 'synco', name: 'Синкопа', level: 3, beats: 4, subdiv: 2, steps: 'A - n A - n A n', strokes: '↓ · ↑ ↓ · ↑ ↓ ↑', bpm: [56, 72, 104], about: 'Соққылар үлестердің арасында: санауды ұстаңыз, метрономға еріп кетпеңіз.' },
  { id: 'kuishi', name: 'Күйші · он алтыншы үлес', level: 3, beats: 4, subdiv: 4, steps: 'A n n n A - n n A n A n A n n n', strokes: '↓ ↑ ↓ ↑ ↓ · ↓ ↑ ↓ ↑ ↓ ↑ ↓ ↑ ↓ ↑', bpm: [40, 56, 76], about: 'Үзілісі мен ығысқан екпіні бар тығыз ырғақ.' },
];

export const byId = (id) => PATTERNS.find((p) => p.id === id) || PATTERNS[0];

export function parsePattern(p) {
  const steps = p.steps.trim().split(/\s+/);
  const strokes = (p.strokes || '').trim().split(/\s+/);
  return steps.map((s, i) => ({ kind: s === 'A' ? 'A' : s === '-' ? 'rest' : 'n', stroke: strokes[i] || '', index: i, onBeat: i % p.subdiv === 0 }));
}

/**
 * Расписание сессии.
 * @returns {{stepDur:number, barDur:number, events:Array<{t:number, kind:string, index:number, bar:number}>, clicks:Array<{t:number, accent:boolean}>, start:number, end:number}}
 */
export function schedule(p, { bpm, bars, t0, countInBars = 1 }) {
  const steps = parsePattern(p);
  const stepDur = 60 / bpm / p.subdiv;
  const barDur = stepDur * steps.length;
  const start = t0 + countInBars * barDur;
  const events = [];
  for (let b = 0; b < bars; b++) {
    steps.forEach((s) => events.push({ t: start + b * barDur + s.index * stepDur, kind: s.kind, index: s.index, bar: b, stroke: s.stroke }));
  }
  const clicks = [];
  const totalBeats = (countInBars + bars) * p.beats;
  for (let k = 0; k < totalBeats; k++) clicks.push({ t: t0 + k * (60 / bpm), accent: k % p.beats === 0, countIn: k < countInBars * p.beats });
  return { stepDur, barDur, events, clicks, start, end: start + bars * barDur };
}
