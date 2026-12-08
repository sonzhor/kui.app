// Упражнения: генерация заданий и проверка ответов тем же анализатором языка.

import { analyzeLine } from '../lang/analyze.js';
import { compareWords, compareLines, RHYME_RANK } from '../lang/rhyme.js';
import { CORPUS } from '../ai/corpus.js';
import { validateReply } from '../ai/validator.js';
import { PATTERNS } from '../rhythm/patterns.js';

/** Параметры уровней. */
export const LEVEL_PARAMS = {
  beginner: { meters: [7, 8], improvSec: 90, rhymeMin: 'harmonic', patternLevel: 1, tol: 0.1, bpmIndex: 0 },
  intermediate: { meters: [8, 11], improvSec: 60, rhymeMin: 'full', patternLevel: 2, tol: 0.07, bpmIndex: 1 },
  advanced: { meters: [11], improvSec: 40, rhymeMin: 'full', patternLevel: 3, tol: 0.045, bpmIndex: 2 },
};

export const EXERCISES = {
  count: { name: 'Неше буын?', skill: 'meter', about: 'Жолдағы буындарды санаңыз.' },
  rhyme: { name: 'Ұйқас тап', skill: 'rhyme', about: 'Берілген сөзбен ұйқасатын сөз жазыңыз.' },
  meterFix: { name: 'Өлшемді түзет', skill: 'meter', about: 'Жолды қажетті буын саны шығатындай етіп қайта жазыңыз.' },
  couplet: { name: 'Қос жолды аяқта', skill: 'rhyme', about: 'Өлшемі мен ұйқасы сай екінші жолды қосыңыз.' },
  improv: { name: 'Уақытпен суырыпсалма', skill: 'improv', about: 'Таймер біткенше қарсыласқа өлшемі мен ұйқасы сай жолмен жауап беріңіз.' },
  rhythm: { name: 'Домбырамен ырғақ', skill: 'rhythm', about: 'Ырғақты метрономмен бірге ойнаңыз.' },
};

/** Слова для упражнения на рифму: у каждого в корпусе есть хотя бы одна рифма. */
export const RHYME_TARGETS = ['қандай', 'арман', 'жарық', 'бұлақ', 'сырым', 'айтыс', 'дала', 'жүрек', 'тау', 'сөз', 'бар', 'ел', 'көңіл', 'шырақ', 'заман', 'қанат'];
export const RHYME_EXAMPLES = {
  қандай: ['мұндай', 'ойланбай', 'тынбай'], арман: ['заман', 'тұман', 'дарқан'], жарық: ['анық', 'ашық', 'қанық'], бұлақ: ['шырақ', 'құлақ', 'тұяқ'],
  сырым: ['жырым', 'нұрым', 'қырым'], айтыс: ['сайыс', 'жарыс', 'тартыс'], дала: ['бала', 'ала', 'қала'], жүрек: ['тілек', 'керек', 'терек'],
  тау: ['сау', 'бау', 'жау'], сөз: ['көз', 'өз', 'төз'], бар: ['тар', 'жар', 'нар'], ел: ['жел', 'бел', 'кел'], көңіл: ['жеңіл', 'беріл', 'төгіл'],
  шырақ: ['бұлақ', 'құлақ', 'бірақ'], заман: ['арман', 'тұман', 'жаман'], қанат: ['санат', 'жарат', 'қарат'],
};

const pick = (arr, rand) => arr[Math.floor(rand() * arr.length) % arr.length];
const rankOf = (cat) => RHYME_RANK[cat] ?? 0;

/** Сгенерировать задание. */
export function makeExercise(kind, { level = 'beginner', rand = Math.random } = {}) {
  const P = LEVEL_PARAMS[level] || LEVEL_PARAMS.beginner;
  const meter = pick(P.meters, rand);
  const pool = CORPUS.map((t) => ({ t, a: analyzeLine(t) })).filter((x) => x.a.confidence === 1 && x.a.minCount === x.a.count);
  switch (kind) {
    case 'count': {
      const it = pick(pool, rand);
      return { kind, prompt: it.t, answer: it.a.count, syllables: it.a.words.map((w) => w.syllables.join('-')).join(' ') };
    }
    case 'rhyme': {
      const word = pick(RHYME_TARGETS, rand);
      return { kind, word, minCategory: P.rhymeMin };
    }
    case 'meterFix': {
      const wrong = pool.filter((x) => x.a.count !== meter && Math.abs(x.a.count - meter) <= 3);
      const it = pick(wrong.length ? wrong : pool, rand);
      return { kind, prompt: it.t, meter, from: it.a.count };
    }
    case 'couplet': {
      const lines = pool.filter((x) => x.a.count === meter);
      const it = pick(lines.length ? lines : pool, rand);
      return { kind, prompt: it.t, meter: it.a.count };
    }
    case 'improv':
      return { kind, meter, seconds: P.improvSec };
    case 'rhythm': {
      const ps = PATTERNS.filter((p) => p.level <= P.patternLevel);
      const p = pick(ps.filter((x) => x.level === P.patternLevel).length ? ps.filter((x) => x.level === P.patternLevel) : ps, rand);
      return { kind, pattern: p.id, bpm: p.bpm[P.bpmIndex], tol: P.tol };
    }
    default:
      throw new Error('Белгісіз жаттығу: ' + kind);
  }
}

/** Проверить ответ. Возвращает {score 0..1, ok, message, details}. */
export function checkExercise(ex, answer) {
  switch (ex.kind) {
    case 'count': {
      const n = parseInt(String(answer).trim(), 10);
      if (Number.isNaN(n)) return { score: 0, ok: false, message: 'Сан енгізіңіз.' };
      const ok = n === ex.answer;
      return { score: ok ? 1 : Math.abs(n - ex.answer) === 1 ? 0.3 : 0, ok, message: ok ? `Дұрыс: ${ex.answer} буын (${ex.syllables}).` : `Жоқ: ${ex.answer} буын (${ex.syllables}).` };
    }
    case 'rhyme': {
      const a = analyzeLine(answer);
      if (a.empty) return { score: 0, ok: false, message: 'Сөз жазыңыз.' };
      if (a.words.length > 3) return { score: 0, ok: false, message: 'Бір сөз (немесе қысқа тіркес) керек.' };
      if (a.issues.some((i) => i.code === 'latin')) return { score: 0, ok: false, message: 'Кириллицамен жазыңыз.' };
      const r = compareWords(ex.word, a.rhymeWord);
      if (r.category === 'identical') return { score: 0, ok: false, message: 'Бұл сол сөздің өзі. Басқа сөз табыңыз.', details: r };
      const ok = rankOf(r.category) >= rankOf(ex.minCategory);
      const score = { rich: 1, full: 0.9, harmonic: 0.6, assonance: 0.3, consonance: 0.2, none: 0 }[r.category] * (r.grammatical ? 0.8 : 1);
      const examples = (RHYME_EXAMPLES[ex.word] || []).filter((w) => w !== a.rhymeWord).slice(0, 3).join(', ');
      return { score, ok, details: r, message: `${a.rhymeWord}: ${r.label}.${ok ? '' : ` Кемінде «${ex.minCategory === 'full' ? 'толық ұйқас' : 'жуық ұйқас'}» керек.`}${examples ? ` Мысалдар: ${examples}.` : ''}` };
    }
    case 'meterFix': {
      const a = analyzeLine(answer, { meter: ex.meter });
      if (a.empty) return { score: 0, ok: false, message: 'Жол жазыңыз.' };
      if (analyzeLine(ex.prompt).words.map((w) => w.word).join(' ') === a.words.map((w) => w.word).join(' ')) return { score: 0, ok: false, message: 'Жол өзгермеді.' };
      const v = validateReply({ lines: [answer], meter: ex.meter, targetLine: null, history: [], expectLines: 1 });
      const lang = v.checks.find((c) => c.id === 'language');
      const ok = a.meter.ok && lang.ok;
      const score = (a.meter.ok ? (a.meter.viaElision ? 0.8 : 1) : Math.max(0, 1 - Math.abs(a.meter.delta) * 0.3)) * (lang.ok ? 1 : 0.3);
      return { score, ok, details: a, message: ok ? `Иә: ${a.meter.viaElision ? `${a.minCount}–${a.count}` : a.count} буын.` : `${a.count} буын, ал ${ex.meter} керек.${lang.ok ? '' : ' ' + lang.problems[0].kk + '.'}` };
    }
    case 'couplet': {
      const v = validateReply({ lines: [answer], meter: ex.meter, targetLine: ex.prompt, history: [{ role: 'rival', text: ex.prompt }], expectLines: 1 });
      if (!v.checks.length) return { score: 0, ok: false, message: 'Жол жазыңыз.' };
      const failed = v.checks.filter((c) => !c.ok && c.id !== 'coherence');
      const r = compareLines(analyzeLine(ex.prompt).words, v.analyses[0].words);
      const score = (v.checks.find((c) => c.id === 'meter').score * 0.45 + v.checks.find((c) => c.id === 'rhyme').score * 0.45 + (v.checks.find((c) => c.id === 'language').ok ? 0.1 : 0));
      return { score, ok: failed.length === 0, details: v, message: failed.length ? failed.flatMap((c) => c.problems.map((p) => p.kk)).join('. ') + '.' : `Өлшемі сай (${v.analyses[0].count}), ұйқасы: ${r.label}.` };
    }
    default:
      throw new Error('Бұл жаттығу бөлек тексеріледі: ' + ex.kind);
  }
}

/** Импровизация: проверка как ответа сопернику + бонус за скорость. */
export function checkImprov({ line, meter, rivalLine, history, secondsLeft, seconds, judge = null }) {
  const v = validateReply({ lines: [line], meter, targetLine: rivalLine, history, judge, expectLines: 1 });
  if (!v.checks.length) return { score: 0, ok: false, message: 'Жол жоқ.', details: v };
  const speed = seconds ? Math.max(0, secondsLeft) / seconds : 0;
  const score = Math.min(1, v.score * 0.85 + speed * 0.15);
  return { score, ok: v.ok, details: v, message: v.ok ? `Қабылданды! ${Math.round(secondsLeft)} с қалды.` : v.problems.map((p) => p.kk).join('. ') + '.' };
}
