// Созвучия внутри строки: аллитерация (ұйқас басы — повтор начального звука),
// ассонанс (преобладание гласной) и проверка сингармонизма слов.

import { BACK_VOWELS, FRONT_VOWELS, ENCLITICS, VOWELS } from './alphabet.js';

/** Начальный звук слова для аллитерации: я/ю/ё/е начинаются с [й]. */
function initialSound(word) {
  const c = [...word][0];
  if (!c) return '';
  if ('яюё'.includes(c)) return 'й';
  return c;
}

/**
 * @param {string[]} words слова строки (нормализованные)
 */
export function soundPatterns(words) {
  const content = words.map((w, i) => ({ w, i })).filter((x) => !ENCLITICS.has(x.w) && x.w.length > 1);
  const byInitial = new Map();
  content.forEach(({ w, i }) => {
    const s = initialSound(w);
    if (!byInitial.has(s)) byInitial.set(s, []);
    byInitial.get(s).push(i);
  });
  const alliteration = [...byInitial.entries()]
    .filter(([, idx]) => idx.length >= 2)
    .map(([sound, idx]) => ({ sound, words: idx }))
    .sort((a, b) => b.words.length - a.words.length);

  const vowelCounts = {};
  let total = 0;
  words.join('').split('').forEach((c) => { if (VOWELS.has(c)) { vowelCounts[c] = (vowelCounts[c] || 0) + 1; total++; } });
  const [domV, domN] = Object.entries(vowelCounts).sort((a, b) => b[1] - a[1])[0] || ['', 0];
  const assonance = total >= 5 && domN / total >= 0.4 ? { vowel: domV, share: domN / total } : null;

  return { alliteration, assonance };
}

/**
 * Сингармонизм: в исконно казахском слове гласные либо все заднего ряда, либо все переднего.
 * Нарушение — признак заимствования, опечатки или русского слова.
 * @returns {'back'|'front'|'neutral'|'mixed'}
 */
export function harmonyClass(word) {
  let back = 0, front = 0;
  for (const c of word) {
    if (BACK_VOWELS.has(c)) back++;
    else if (FRONT_VOWELS.has(c)) front++;
  }
  if (back && front) return 'mixed';
  if (back) return 'back';
  if (front) return 'front';
  return 'neutral';
}
