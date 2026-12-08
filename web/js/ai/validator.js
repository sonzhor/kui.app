// Проверка ответа соперника: язык, буын, рифма, смысловая связность, повторы.
// Возвращает подробный отчёт и замечания для повторной генерации.

import { analyzeLine } from '../lang/analyze.js';
import { compareLines, compareWords, RHYME_RANK } from '../lang/rhyme.js';
import { KAZAKH_SPECIFIC, CYRILLIC_LETTERS } from '../lang/alphabet.js';

const RU_STOP = new Set(['и', 'в', 'на', 'не', 'что', 'это', 'как', 'он', 'она', 'я', 'ты', 'мы', 'вы', 'они', 'с', 'по', 'но', 'за', 'от', 'для', 'все', 'так', 'его', 'был', 'была', 'будет', 'есть', 'только', 'или', 'уже', 'если', 'когда', 'очень', 'тоже', 'где', 'там', 'тут', 'вот', 'нет', 'меня', 'тебя', 'мой', 'твой', 'этот', 'то', 'бы', 'же', 'из', 'к', 'у', 'о']);

/** Порог рифмы: полная, богатая или гармоническая пара. */
export const RHYME_MIN_RANK = RHYME_RANK.harmonic;

const SECOND_PERSON = /^(сен|сенің|саған|сені|сенде|сенен|сенімен|сіз|сіздің|сізге|сізді|сіздер)$/;
const STEM_SUFFIXES = ['ларың', 'лерің', 'дарың', 'дерің', 'ымыз', 'іміз', 'ыңыз', 'іңіз', 'ның', 'нің', 'дың', 'дің', 'тың', 'тің', 'лар', 'лер', 'дар', 'дер', 'тар', 'тер', 'ға', 'ге', 'қа', 'ке', 'да', 'де', 'та', 'те', 'дан', 'ден', 'тан', 'тен', 'нан', 'нен', 'мен', 'бен', 'пен', 'ым', 'ім', 'ың', 'ің', 'ы', 'і', 'м', 'ң', 'н', 'ды', 'ді', 'ны', 'ні'];
const SORTED_SUFFIXES = [...STEM_SUFFIXES].sort((a, b) => b.length - a.length);

/** Грубая основа слова: отсекаем окончания, пока основа длиннее 3 букв. */
export function stem(word) {
  let w = word;
  for (let guard = 0; guard < 3; guard++) {
    const s = SORTED_SUFFIXES.find((x) => w.endsWith(x) && w.length - x.length >= 3);
    if (!s) break;
    w = w.slice(0, w.length - s.length);
  }
  return w;
}

const normLine = (t) => analyzeLine(t).words.map((w) => w.word).join(' ');

function languageCheck(lines, analyses) {
  const problems = [];
  let letters = '';
  analyses.forEach((a, i) => {
    const raw = [...lines[i].normalize('NFC')].filter((c) => /\p{L}/u.test(c));
    const cyr = raw.filter((c) => CYRILLIC_LETTERS.has(c.toLowerCase())).length;
    if (raw.length && cyr / raw.length < 0.95) problems.push({ line: i, kk: `${i + 1}-жолда кириллица емес әріптер бар`, en: `Line ${i + 1} contains non-Cyrillic letters; write only in Kazakh Cyrillic.` });
    const ru = a.words.filter((w) => RU_STOP.has(w.word)).length;
    if (ru >= 2 || (a.words.length && ru / a.words.length > 0.2)) problems.push({ line: i, kk: `${i + 1}-жол орыс тіліндегі мәтінге ұқсайды`, en: `Line ${i + 1} looks like Russian; write it in Kazakh.` });
    letters += a.words.map((w) => w.word).join('');
  });
  if (letters.length >= 40 && ![...letters].some((c) => KAZAKH_SPECIFIC.has(c))) {
    problems.push({ line: -1, kk: 'Қазақ тіліне тән әріптердің (ә, ғ, қ, ң, ө, ұ, ү, і) бірі де жоқ', en: 'The text has no Kazakh-specific letters (ә ғ қ ң ө ұ ү і); it is probably not Kazakh.' });
  }
  return { id: 'language', ok: problems.length === 0, score: problems.length ? 0 : 1, problems };
}

function meterCheck(lines, analyses, meter) {
  const problems = [];
  let score = 0;
  analyses.forEach((a, i) => {
    if (a.meter.ok && !a.meter.viaElision) score += 1;
    else if (a.meter.ok) {
      score += 0.7;
    } else {
      problems.push({ line: i, kk: `${i + 1}-жолда ${a.count} буын, ал ${meter} буын керек`, en: `Line ${i + 1} «${lines[i]}» has ${a.count} syllables; it needs exactly ${meter}.` });
    }
  });
  return { id: 'meter', ok: problems.length === 0, score: score / lines.length, problems };
}

/** Какие строки ответа должны рифмоваться с целевой строкой. */
export function rhymingIndexes(n) {
  return n === 4 ? [0, 1, 3] : [...Array(n).keys()];
}

function rhymeCheck(lines, analyses, target) {
  const problems = [];
  const idx = rhymingIndexes(lines.length);
  // Нет реплики соперника (соперник начинает): строки должны рифмоваться между собой.
  const anchor = target || analyses[idx[0]];
  const toCheck = target ? idx : idx.slice(1);
  let sum = 0;
  toCheck.forEach((i) => {
    const r = compareLines(anchor.words, analyses[i].words);
    const ok = RHYME_RANK[r.category] >= RHYME_MIN_RANK && r.category !== 'identical';
    sum += ok ? Math.min(1, r.score / 80) : r.score / 200;
    if (r.category === 'identical' && !r.redif.length) {
      problems.push({ line: i, kk: `${i + 1}-жол сол «${r.wordB}» сөзімен аяқталады`, en: `Line ${i + 1} ends with the same word «${r.wordB}» as the line it must rhyme with; use a different rhyming word.` });
    } else if (!ok) {
      problems.push({ line: i, kk: `${i + 1}-жол: «${r.wordB}» сөзі «${r.wordA}» сөзімен ұйқаспайды (${r.label})`, en: `Line ${i + 1} ends with «${r.wordB}», which does not rhyme with «${r.wordA}» (ending «-${anchor.rhymeKey}»). Same last vowel and final consonants are needed.` });
    }
  });
  return { id: 'rhyme', ok: problems.length === 0, score: toCheck.length ? sum / toCheck.length : 1, problems };
}

function coherenceCheck(analyses, context, judge) {
  if (!context || !context.length) return { id: 'coherence', ok: true, score: 1, status: 'n/a', problems: [] };
  const ctxStems = new Set(context.flatMap((a) => a.words.filter((w) => w.word.length > 2).map((w) => stem(w.word))));
  const replyWords = analyses.flatMap((a) => a.words);
  const overlap = new Set(replyWords.filter((w) => w.word.length > 2 && ctxStems.has(stem(w.word))).map((w) => stem(w.word)));
  const addressed = replyWords.some((w) => SECOND_PERSON.test(w.word) || /(ың|ің|ыңыз|іңіз)$/.test(w.word));
  const heuristic = Math.min(1, 0.35 * overlap.size + (addressed ? 0.25 : 0));
  if (judge && typeof judge.coherence === 'number') {
    const score = 0.75 * judge.coherence + 0.25 * heuristic;
    const ok = judge.coherence >= 0.5;
    return {
      id: 'coherence', ok, score, status: 'judged', heuristic, judge,
      problems: ok ? [] : [{ line: -1, kk: `Жауап репликамен әлсіз байланысқан: ${judge.reason || ''}`, en: `The reply does not respond to what the opponent said (${judge.reason || 'generic lines'}). Pick up their image, claim or question.` }],
    };
  }
  // Без ИИ-оценщика смысл не проверить: честно отмечаем «не проверено», но не браним ответ.
  return { id: 'coherence', ok: true, score: heuristic, status: heuristic >= 0.35 ? 'lexical' : 'unknown', heuristic, shared: [...overlap], addressed, problems: [] };
}

function repetitionCheck(lines, analyses, history) {
  const problems = [];
  const prev = history.map((h) => ({ ...h, norm: normLine(h.text), a: analyzeLine(h.text) }));
  const seen = new Set();
  analyses.forEach((a, i) => {
    const n = a.words.map((w) => w.word).join(' ');
    if (seen.has(n)) problems.push({ line: i, kk: `${i + 1}-жол жауаптағы басқа жолды қайталайды`, en: `Line ${i + 1} repeats another line of your reply.` });
    seen.add(n);
    const set = new Set(a.words.map((w) => w.word));
    for (const p of prev) {
      if (p.norm === n) { problems.push({ line: i, kk: `${i + 1}-жол айтыста бұрын айтылған`, en: `Line ${i + 1} was already said earlier in the aytys; write a new line.` }); break; }
      const ps = new Set(p.a.words.map((w) => w.word));
      const inter = [...set].filter((x) => ps.has(x)).length;
      const jac = inter / (set.size + ps.size - inter || 1);
      if (jac >= 0.6 && set.size >= 3) { problems.push({ line: i, kk: `${i + 1}-жол «${p.text}» жолын қайталай жаздайды`, en: `Line ${i + 1} nearly repeats an earlier line «${p.text}»; say something new.` }); break; }
    }
  });
  // Рифменные слова, уже использованные соперником
  const usedRhymes = new Set(prev.filter((p) => p.role === 'rival').slice(-8).map((p) => p.a.rhymeWord).filter(Boolean));
  analyses.forEach((a, i) => {
    if (a.rhymeWord && usedRhymes.has(a.rhymeWord)) problems.push({ line: i, kk: `«${a.rhymeWord}» ұйқасын қарсылас бұрын қолданған`, en: `The rhyme word «${a.rhymeWord}» was already used earlier; choose a fresh rhyme.` });
  });
  return { id: 'repetition', ok: problems.length === 0, score: problems.length ? Math.max(0, 1 - 0.5 * problems.length) : 1, problems };
}

const WEIGHTS = { language: 0.2, meter: 0.3, rhyme: 0.25, coherence: 0.15, repetition: 0.1 };

/**
 * @param {object} p
 * @param {string[]} p.lines строки ответа
 * @param {number} p.meter размер
 * @param {string|null} p.targetLine строка соперника, к которой подбирается рифма (или null)
 * @param {Array<{role:'user'|'rival', text:string}>} p.history предыдущие реплики
 * @param {{coherence:number, reason?:string}|null} [p.judge] оценка ИИ-судьи
 * @param {number} [p.expectLines]
 */
export function validateReply({ lines, meter, targetLine, history = [], judge = null, expectLines }) {
  const clean = (lines || []).map((l) => String(l ?? '').trim()).filter(Boolean);
  if (!clean.length || (expectLines && clean.length !== expectLines)) {
    const msg = `${expectLines || 'кемінде 1'} жол керек, ${clean.length} жол келді`;
    return { ok: false, score: 0, checks: [], analyses: [], problems: [{ kk: msg, en: `Return exactly ${expectLines} lines.` }], feedback: [`Return exactly ${expectLines} lines.`] };
  }
  const analyses = clean.map((l) => analyzeLine(l, { meter }));
  const target = targetLine ? analyzeLine(targetLine, { meter }) : null;
  const userCtx = history.filter((h) => h.role === 'user').slice(-2).map((h) => analyzeLine(h.text));
  const checks = [
    languageCheck(clean, analyses),
    meterCheck(clean, analyses, meter),
    rhymeCheck(clean, analyses, target),
    coherenceCheck(analyses, userCtx, judge),
    repetitionCheck(clean, analyses, history),
  ];
  const score = checks.reduce((s, c) => s + WEIGHTS[c.id] * c.score, 0);
  const problems = checks.flatMap((c) => c.problems);
  return {
    ok: checks.every((c) => c.ok),
    score: Math.round(score * 100) / 100,
    checks,
    analyses,
    target,
    problems,
    feedback: problems.map((p) => p.en),
  };
}

/** Проверка, связан ли ответ лексически с репликой — используется и в упражнениях. */
export { compareWords };
