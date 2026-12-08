// Анализ рифмы (ұйқас). Казахское ударение падает на последний слог,
// поэтому основа рифмы — последний слог от гласной до конца; глубина рифмы
// измеряется числом совпадающих слогов с конца. Подробно — docs/PROSODY.md, §3.

import { HARMONIC, consonantClass, SUFFIXES, VOWELS, ENCLITICS } from './alphabet.js';
import { syllabify, nucleusIndices } from './syllables.js';

/** Фонетическая запись для сравнения: я→йа, ю→йу, ё→йо, э→е, щ→ш, без ь/ъ. */
export function phonetic(word) {
  return [...word].map((c) => ({ я: 'йа', ю: 'йу', ё: 'йо', э: 'е', щ: 'ш', ь: '', ъ: '' }[c] ?? c)).join('');
}

/** Разбор слога на начало (onset), вершину (nucleus), конец (coda). */
function parseSyllable(syl) {
  const s = [...syl];
  const nuc = nucleusIndices(syl);
  // Слог, вырезанный из слова, может начинаться с глайда у ([w] в «а-уыл»):
  // тогда вершина — настоящая гласная, а у — начало слога.
  let n = nuc.find((i) => s[i] !== 'у');
  if (n === undefined) n = nuc.length ? nuc[0] : s.findIndex((c) => VOWELS.has(c));
  if (n < 0) return { onset: syl, nucleus: '', coda: '' };
  return { onset: s.slice(0, n).join(''), nucleus: s[n], coda: s.slice(n + 1).join('') };
}

function vowelSim(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if ((HARMONIC[a] || []).includes(b)) return 0.6;
  return 0;
}
function consSim(a, b) {
  if (a === b) return 1;
  const ca = consonantClass(a), cb = consonantClass(b);
  return ca && ca === cb ? 0.6 : 0;
}
function codaSim(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0.15;
  const A = [...a], B = [...b];
  if (A.length === B.length) {
    const sims = A.map((c, i) => consSim(c, B[i]));
    if (sims.every((x) => x > 0)) return Math.min(...sims) === 1 ? 1 : 0.6;
  }
  return consSim(A[A.length - 1], B[B.length - 1]) === 1 ? 0.5 : 0;
}
function onsetSim(a, b) {
  const x = [...a].pop() || '', y = [...b].pop() || '';
  if (x === y) return 1;
  if (!x || !y) return 0.3;
  return consSim(x, y) ? 0.5 : 0;
}

function commonSuffixLen(a, b) {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

const SUFFIXES_LONGEST_FIRST = [...SUFFIXES].sort((x, y) => y.length - x.length);

export const RHYME_LABELS = {
  identical: 'сол сөздің өзі (қайталау)',
  rich: 'бай ұйқас',
  full: 'толық ұйқас',
  harmonic: 'жуық ұйқас (үндесу жұбы)',
  assonance: 'ассонанс (дауыстысы сәйкес)',
  consonance: 'консонанс (соңы үндес)',
  none: 'үндестік жоқ',
};
export const RHYME_RANK = { none: 0, consonance: 1, assonance: 2, harmonic: 3, full: 4, rich: 5, identical: 2 };

/**
 * Сравнение двух слов как рифмующихся окончаний.
 * @returns {{score:number, category:string, depth:number, grammatical:boolean, common:string, label:string}}
 */
export function compareWords(w1, w2) {
  const a = phonetic(w1 || ''), b = phonetic(w2 || '');
  if (!a || !b) return { score: 0, category: 'none', depth: 0, grammatical: false, common: '', label: RHYME_LABELS.none };
  if (a === b) return { score: 100, category: 'identical', depth: syllabify(a).count, grammatical: false, common: a, label: RHYME_LABELS.identical };
  const sa = syllabify(a).syllables, sb = syllabify(b).syllables;
  const la = parseSyllable(sa[sa.length - 1]), lb = parseSyllable(sb[sb.length - 1]);
  const v = vowelSim(la.nucleus, lb.nucleus);
  const open = !la.coda && !lb.coda;
  const c = codaSim(la.coda, lb.coda);
  const o = onsetSim(la.onset, lb.onset);
  let base = open ? 0.5 * v + 0.5 * o : 0.55 * v + 0.45 * c;
  let score = base * 70;
  if (!open && o === 1 && la.onset) score += 10;
  // глубина: совпадение предпоследних слогов
  let depth = 0;
  if (v === 1 && (open ? o === 1 : c === 1)) depth = 1;
  if (depth === 1 && sa.length > 1 && sb.length > 1) {
    const pa = parseSyllable(sa[sa.length - 2]), pb = parseSyllable(sb[sb.length - 2]);
    if (pa.nucleus === pb.nucleus) {
      score += 10;
      if (pa.coda === pb.coda) { score += 10; depth = 2; }
      else if (o === 1) depth = 2;
    }
  }
  score = Math.min(100, Math.round(score));

  let category = 'none';
  if (depth >= 2) category = 'rich';
  else if (depth === 1) category = 'full';
  else if (v === 0.6 && (open ? o >= 0.5 : c >= 0.6)) category = 'harmonic';
  else if (v === 1 && open && o < 1) category = 'assonance'; // бала / ана: открытый слог без опоры
  else if (v === 1) category = 'assonance';
  else if (!open && c === 1 && la.coda) category = 'consonance';

  // Грамматическая рифма: совпадение только внутри одинакового окончания
  const common = a.slice(a.length - commonSuffixLen(a, b));
  let grammatical = false;
  if (category === 'rich' || category === 'full') {
    const suf = SUFFIXES_LONGEST_FIRST.find((s) => a.endsWith(s) && b.endsWith(s) && a.length > s.length + 1 && b.length > s.length + 1);
    if (suf && common.length <= suf.length) { grammatical = true; score = Math.max(0, score - 15); }
  }
  return { score, category, depth, grammatical, common, label: RHYME_LABELS[category] + (grammatical ? ' · грамматикалық' : '') };
}

/** Последнее «рифмуемое» слово строки: энклитики-частицы в конце пропускаются. */
export function rhymeWordIndex(words) {
  for (let i = words.length - 1; i >= 0; i--) {
    if (!ENCLITICS.has(words[i].word) || i === 0) return i;
  }
  return words.length - 1;
}

/**
 * Рифма двух строк с учётом редифа: одинаковые слова в конце строк — редиф,
 * рифма тогда ищется в словах перед ним.
 * @param {Array<{word:string}>} A слова первой строки
 * @param {Array<{word:string}>} B слова второй строки
 */
export function compareLines(A, B) {
  if (!A.length || !B.length) return { ...compareWords('', ''), redif: [] };
  let k = 0;
  while (k < 3 && k < A.length - 1 && k < B.length - 1 && A[A.length - 1 - k].word === B[B.length - 1 - k].word) k++;
  const redif = A.slice(A.length - k).map((w) => w.word);
  const ia = rhymeWordIndex(A.slice(0, A.length - k)), ib = rhymeWordIndex(B.slice(0, B.length - k));
  const r = compareWords(A[ia].word, B[ib].word);
  return { ...r, redif, wordA: A[ia].word, wordB: B[ib].word, indexA: ia, indexB: ib };
}

/** Окончание строки для показа и для запроса к сопернику: последний слог от гласной. */
export function rhymeKey(word) {
  const p = phonetic(word || '');
  const syl = syllabify(p).syllables;
  const last = parseSyllable(syl[syl.length - 1] || '');
  return (last.nucleus + last.coda) || p;
}

const SCHEMES = {
  aaba: 'қара өлең (aaba)', aaaa: 'шұбыртпалы ұйқас (aaaa)', aabb: 'егіз ұйқас (aabb)', abab: 'шалыс ұйқас (abab)', aa: 'қос жол (aa)',
};
/**
 * Буквенная схема рифмовки строфы.
 * @param {Array<Array<{word:string}>>} lines
 * @param {number} threshold минимальный балл, чтобы считать строки рифмующимися
 */
export function rhymeScheme(lines, threshold = 60) {
  const letters = [];
  const matrix = lines.map(() => lines.map(() => null));
  const abc = 'abcdefghij';
  lines.forEach((li, i) => {
    let letter = null;
    for (let j = 0; j < i; j++) {
      const r = compareLines(lines[j], li);
      matrix[i][j] = matrix[j][i] = r;
      if (letter === null && (r.score >= threshold && r.category !== 'none')) letter = letters[j];
    }
    if (letter === null) letter = abc[new Set(letters).size] || '?';
    letters.push(letter);
  });
  const scheme = letters.join('');
  return { scheme, name: SCHEMES[scheme] || null, matrix };
}
