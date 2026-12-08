// Фасад анализатора: строка → слова, буын, размер, цезура, рифма, созвучия, уверенность.

import { normalizeLine } from './normalize.js';
import { syllabify, endsWithVowelSound, startsWithVowelSound } from './syllables.js';
import { analyzeMeter, METERS } from './meter.js';
import { rhymeWordIndex, rhymeKey, compareLines } from './rhyme.js';
import { soundPatterns, harmonyClass } from './sound.js';

const NOTE_TEXT = {
  loan_initial_cluster: 'кірме сөз, басында дауыссыздар қатар тұр: ауызша айтқанда қосымша буын пайда болуы мүмкін',
  loan_letters: 'кірме сөз: айтылуы жазылуынан өзгеше болуы мүмкін',
  vowel_before_i: 'дауыстыдан кейін «и» келетін сирек тіркес: буын саны өзгеше болуы мүмкін',
  no_vowel: 'дауысты дыбыс жоқ: сөзді буынға бөлу мүмкін болмады',
};

/**
 * @param {string} text
 * @param {{meter?: number}} [opts]
 */
export function analyzeLine(text, opts = {}) {
  const target = opts.meter ?? 0;
  const norm = normalizeLine(text);
  const issues = [...norm.issues];
  const words = norm.tokens.map((t) => {
    const s = syllabify(t.word);
    return {
      orig: t.orig, word: t.word, kind: t.kind, joinNext: !!t.joinNext,
      syllables: s.syllables, count: s.count, stress: s.stress,
      confidence: Math.min(t.confidence, s.confidence),
      notes: [...t.issues, ...s.notes],
      harmony: harmonyClass(t.word),
    };
  });
  // возможные слияния гласных на стыке слов (V#V)
  const elisionSlots = [];
  for (let i = 0; i < words.length - 1; i++) {
    if (words[i].count && words[i + 1].count && endsWithVowelSound(words[i].word) && startsWithVowelSound(words[i + 1].word)) elisionSlots.push(i);
  }
  const meter = analyzeMeter(words, elisionSlots, target);
  const ri = words.length ? rhymeWordIndex(words) : -1;
  const rhymeWord = ri >= 0 ? words[ri].word : '';

  const lowWords = words.filter((w) => w.confidence < 1 && w.notes.some((n) => NOTE_TEXT[n]));
  lowWords.slice(0, 3).forEach((w) => {
    const n = w.notes.find((x) => NOTE_TEXT[x]);
    issues.push({ code: n, text: `«${w.word}»: ${NOTE_TEXT[n]}.` });
  });
  if (meter.viaElision) issues.push({ code: 'elision', text: `Сөз аралығындағы дауыстыларды қосып айтсаңыз, өлшем сақталады (${meter.elisions.map((i) => `${words[i].word} ${words[i + 1].word}`).join('; ')}).` });
  if (target && meter.ok && meter.caesura && !meter.caesura.exact) issues.push({ code: 'caesura_in_word', text: `${meter.caesura.pattern.join('+')} цезурасы сөздің ішіне түседі: кідірістер сөз шекарасына сәйкес келетіндей жолды қайта құрыңыз.` });

  // Уверенность: худшее слово, штрафы за нормализацию
  let confidence = words.length ? Math.min(...words.map((w) => w.confidence)) : 0;
  if (meter.viaElision) confidence = Math.min(confidence, 0.85);
  if (norm.issues.some((i) => i.code === 'no_kazakh_letters')) confidence = Math.min(confidence, 0.7);
  if (norm.truncated) confidence = Math.min(confidence, 0.6);

  return {
    text: String(text ?? ''),
    words,
    count: meter.count,
    minCount: meter.minCount,
    meter,
    rhymeIndex: ri,
    rhymeWord,
    rhymeKey: rhymeKey(rhymeWord),
    sounds: soundPatterns(words.map((w) => w.word)),
    confidence: Math.round(confidence * 100) / 100,
    issues,
    empty: words.length === 0,
  };
}

/** Рифма между двумя проанализированными строками. */
export function rhymeBetween(a, b) {
  return compareLines(a.words, b.words);
}

/** Короткое текстовое резюме для подсказки. */
export function meterTip(a, target) {
  if (a.empty) return '';
  const d = a.meter.delta;
  if (d === 0) return a.meter.viaElision ? 'Өлшем дауыстыларды қосып айтқанда сақталады.' : 'Өлшем сақталған.';
  if (d > 0) return `${d} буынды алып тастаңыз: ${target} буын керек.`;
  return `${-d} буын қосыңыз: ${target} буын керек.`;
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export { METERS };
