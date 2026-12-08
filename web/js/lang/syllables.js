// Деление казахского слова на буын (слоги).
//
// Правила (docs/PROSODY.md, §1):
//  1. Слог образует гласная: а ә е ё и о ө ұ ү ы і э ю я (и, ю, я — дифтонгоиды, одна вершина).
//  2. `у`: после гласной это согласный [w] (тау, ауыл, кеуде); в начале слова и после
//     согласной — слогообразующий [ұу/үу] (у-а-қыт, су-ық, қу-а-ныш, о-қу).
//  3. Между гласными: 0 согласных — граница перед второй гласной (ұ-я);
//     1 согласная уходит в следующий слог (а-та); 2 делятся (ай-тыс);
//     3 — две остаются в первом слоге (айт-ты); больше — в следующий слог уходит одна.
//  4. ь и ъ не образуют слога и прилипают к предыдущей согласной.
// Число слогов определяется числом вершин и от места разреза не зависит;
// место разреза важно только для показа и для глубины рифмы.

import { VOWELS, RUSSIAN_ONLY, ENCLITICS } from './alphabet.js';

const SILENT = new Set(['ь', 'ъ']);

/** Индексы букв-вершин слога. */
export function nucleusIndices(word) {
  const w = [...word];
  const out = [];
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    if (VOWELS.has(c)) out.push(i);
    else if (c === 'у') {
      const prev = w[i - 1];
      if (!(prev && VOWELS.has(prev))) out.push(i);
    }
  }
  return out;
}

/** Является ли буква с индексом i согласной в этом слове (для `у` зависит от позиции). */
export function isConsonantAt(word, i, nuclei = nucleusIndices(word)) {
  const c = [...word][i];
  if (SILENT.has(c)) return false;
  return !nuclei.includes(i);
}

/**
 * @param {string} word слово в нижнем регистре, только кириллица
 * @returns {{syllables:string[], count:number, stress:number, confidence:number, notes:string[]}}
 */
export function syllabify(word) {
  const w = [...word];
  const notes = [];
  let confidence = 1;
  const nuc = nucleusIndices(word);
  if (!nuc.length) {
    return { syllables: [word], count: 0, stress: -1, confidence: 0.3, notes: ['no_vowel'] };
  }
  const cuts = [0];
  for (let k = 0; k < nuc.length - 1; k++) {
    const i = nuc[k], j = nuc[k + 1];
    const cons = [];
    for (let p = i + 1; p < j; p++) if (!SILENT.has(w[p])) cons.push(p);
    const m = cons.length;
    let cut;
    if (m === 0) cut = j;
    else if (m === 1) cut = cons[0];
    else if (m === 2) cut = cons[1];
    else if (m === 3) cut = cons[2];
    else cut = cons[m - 1];
    cuts.push(cut);
  }
  cuts.push(w.length);
  const syllables = [];
  for (let k = 0; k < cuts.length - 1; k++) syllables.push(w.slice(cuts[k], cuts[k + 1]).join(''));

  // Пометки неуверенности
  const firstNuc = nuc[0];
  if (firstNuc >= 2 && w.slice(0, firstNuc).every((c) => !VOWELS.has(c) && c !== 'у')) {
    notes.push('loan_initial_cluster'); // спорт, стол: в устной поэзии возможна вставка гласной (үстел)
    confidence = Math.min(confidence, 0.85);
  }
  if (w.some((c) => RUSSIAN_ONLY.has(c))) {
    notes.push('loan_letters');
    confidence = Math.min(confidence, 0.9);
  }
  for (let k = 1; k < nuc.length; k++) {
    if (nuc[k] === nuc[k - 1] + 1 && w[nuc[k]] === 'и') {
      notes.push('vowel_before_i'); // «аи», «еи» — редкое сочетание, возможна слитность
      confidence = Math.min(confidence, 0.8);
    }
  }
  const stress = ENCLITICS.has(word) ? -1 : syllables.length - 1;
  return { syllables, count: nuc.length, stress, confidence, notes };
}

export const countSyllables = (word) => syllabify(word).count;

/** Начинается ли слово с гласного звука (для слияния гласных на стыке слов). */
export function startsWithVowelSound(word) {
  const c = [...word][0];
  if (!c) return false;
  if (c === 'я' || c === 'ю' || c === 'ё') return false; // начинаются с [й]
  return VOWELS.has(c) || c === 'у' && nucleusIndices(word)[0] === 0;
}

/** Заканчивается ли слово на гласный звук. */
export function endsWithVowelSound(word) {
  const w = [...word];
  const c = w[w.length - 1];
  if (!c) return false;
  if (c === 'у') return nucleusIndices(word).includes(w.length - 1);
  return VOWELS.has(c) && c !== 'и' && c !== 'ю'; // и = [ій], ю = [йұу]: на конце не сливаются
}
