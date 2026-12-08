// Нормализация входного текста: токенизация, пунктуация, латиница, гомоглифы, числа.
// Каждое преобразование оставляет пометку (issue) и снижает уверенность анализа.

import { CYRILLIC_LETTERS, KAZAKH_SPECIFIC, VOWELS } from './alphabet.js';

export const MAX_LINE_CHARS = 400;

// Латинские буквы, внешне совпадающие с кириллическими (частая ошибка набора).
const HOMOGLYPHS = {
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У', I: 'І',
  a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', i: 'і', k: 'к',
};

// Латиница: официальная 2021 года + распространённые неформальные варианты.
// Порядок важен: сначала диграфы и апострофные формы.
const LATIN_MULTI = [
  ["a'", 'ә'], ["o'", 'ө'], ["u'", 'ү'], ["g'", 'ғ'], ["n'", 'ң'], ["s'", 'ш'], ["c'", 'ч'], ["i'", 'і'], ["y'", 'ұ'],
  ['sh', 'ш'], ['ch', 'ч'], ['zh', 'ж'], ['kh', 'х'], ['ya', 'я'], ['yu', 'ю'], ['yo', 'ё'],
];
const LATIN_SINGLE = {
  a: 'а', ä: 'ә', á: 'ә', b: 'б', c: 'с', ç: 'ч', d: 'д', e: 'е', é: 'е', f: 'ф', g: 'г', ğ: 'ғ', ǵ: 'ғ',
  h: 'һ', ı: 'ы', i: 'і', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', ñ: 'ң', ń: 'ң', o: 'о', ö: 'ө', ó: 'ө',
  p: 'п', q: 'қ', r: 'р', s: 'с', ş: 'ш', t: 'т', ū: 'ұ', ü: 'ү', ú: 'ү', v: 'в', w: 'у', x: 'х', z: 'з',
};
const LATIN_VOWELS = new Set([...'aäáeéıioöóuūüúy']);

const ONES = ['', 'бір', 'екі', 'үш', 'төрт', 'бес', 'алты', 'жеті', 'сегіз', 'тоғыз'];
const TENS = ['', 'он', 'жиырма', 'отыз', 'қырық', 'елу', 'алпыс', 'жетпіс', 'сексен', 'тоқсан'];

/** Целое число 0..999 999 → казахские числительные (количественные). */
export function numberToWords(n) {
  if (!Number.isInteger(n) || n < 0 || n > 999999) return null;
  if (n === 0) return ['нөл'];
  const out = [];
  const below1000 = (x, allowOneHundred) => {
    const h = Math.floor(x / 100), t = Math.floor((x % 100) / 10), o = x % 10;
    if (h) { if (h > 1 || !allowOneHundred) out.push(ONES[h]); out.push('жүз'); }
    if (t) out.push(TENS[t]);
    if (o) out.push(ONES[o]);
  };
  const th = Math.floor(n / 1000), rest = n % 1000;
  if (th) { if (th > 1) below1000(th, true); out.push('мың'); }
  below1000(rest, true);
  return out.filter(Boolean);
}

function transliterateLatin(word) {
  let w = word.toLowerCase().normalize('NFC');
  for (const [k, v] of LATIN_MULTI) w = w.split(k).join(v);
  let out = '';
  const chars = [...w];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i], prev = chars[i - 1], next = chars[i + 1];
    if (c === 'u') {
      // u между согласными обычно = ұ (неформальное письмо), иначе = у
      const pv = prev && (LATIN_VOWELS.has(prev) || VOWELS.has(prev));
      const nv = next && (LATIN_VOWELS.has(next) || VOWELS.has(next));
      out += !pv && !nv && prev && next ? 'ұ' : 'у';
    } else if (c === 'y') {
      const pv = prev && (LATIN_VOWELS.has(prev) || VOWELS.has(prev));
      const nv = next && (LATIN_VOWELS.has(next) || VOWELS.has(next));
      out += pv || nv ? 'й' : 'ы';
    } else out += LATIN_SINGLE[c] ?? (CYRILLIC_LETTERS.has(c) ? c : '');
  }
  return out;
}

const isLatin = (c) => /[a-zäáéıöóūüúçğǵñńş]/i.test(c);
const isCyr = (c) => CYRILLIC_LETTERS.has(c.toLowerCase());

/**
 * Разбивает строку на токены-слова.
 * @returns {{tokens: Array<{orig:string, word:string, kind:string, confidence:number, issues:string[], joinNext?:boolean}>, issues: Array<{code:string, text:string}>, truncated:boolean}}
 */
export function normalizeLine(raw) {
  const issues = [];
  let text = String(raw ?? '');
  let truncated = false;
  if (text.length > MAX_LINE_CHARS) {
    text = text.slice(0, MAX_LINE_CHARS);
    truncated = true;
    issues.push({ code: 'truncated', text: `Жол ${MAX_LINE_CHARS} таңбаға дейін қысқартылды.` });
  }
  text = text.normalize('NFC').replace(/[​-‍﻿­]/g, ''); // невидимые символы, мягкий перенос
  text = text.replace(/<[^>]*>/g, ' '); // HTML-теги из вставленного текста
  // Апостроф внутри латиницы значим (a' = ә), иначе это пунктуация.
  const rough = text.split(/[\s—–,.;:!?«»"“”„()[\]{}<>…/\\|*_+=~^#@&%$]+/u).filter(Boolean);
  const tokens = [];
  let droppedScript = false;
  for (const chunk of rough) {
    // Дефис разделяет части составного слова: «әр-түрлі», «ата-ана».
    const parts = chunk.split(/[-‐‑]+/).filter(Boolean);
    parts.forEach((part, pi) => {
      const tokIssues = [];
      let conf = 1;
      const digits = part.match(/^\d+$/);
      if (digits) {
        const words = numberToWords(parseInt(part, 10));
        if (!words) { issues.push({ code: 'number_unreadable', text: `${part} саны тым үлкен, есепке алынбады.` }); return; }
        words.forEach((w, wi) => tokens.push({ orig: wi === 0 ? part : '', word: w, kind: 'number', confidence: 0.75, issues: wi === 0 ? ['number'] : [] }));
        return;
      }
      const chars = [...part];
      const lat = chars.filter(isLatin).length, cyr = chars.filter(isCyr).length;
      let w;
      if (lat && cyr) {
        // смешанное слово: латинские «двойники» → кириллица
        w = chars.map((c) => (isLatin(c) ? HOMOGLYPHS[c] ?? c : c)).join('');
        tokIssues.push('homoglyph');
        conf = Math.min(conf, 0.9);
      } else if (lat && !cyr) {
        w = transliterateLatin(part.replace(/[’ʼ`´]/g, "'"));
        tokIssues.push('latin');
        conf = Math.min(conf, 0.7);
      } else w = part;
      const upper = part === part.toUpperCase() && /[A-ZА-ЯӘҒҚҢӨҰҮҺІ]{2,}/u.test(part);
      w = w.toLowerCase().replace(/[’'ʼ`´]/g, '');
      const kept = [...w].filter((c) => CYRILLIC_LETTERS.has(c)).join('');
      if (kept.length < [...w].length) droppedScript = true;
      if (!kept) return;
      const vowelCount = [...kept].filter((c) => VOWELS.has(c) || c === 'у').length;
      if (upper && kept.length <= 5 && vowelCount <= 1 && kept.length > 1) {
        tokIssues.push('abbreviation');
        conf = Math.min(conf, 0.5);
      }
      tokens.push({ orig: part, word: kept, kind: 'word', confidence: conf, issues: tokIssues, joinNext: pi < parts.length - 1 });
    });
  }
  if (droppedScript) issues.push({ code: 'unsupported_chars', text: 'Кейбір таңбалар қазақ әрпі ретінде танылмады, есепке алынбады.' });
  if (tokens.some((t) => t.issues.includes('latin'))) issues.push({ code: 'latin', text: 'Латын әріптері кириллицаға автоматты түрде ауыстырылды: ы/і/й/ұ әріптерін тексеріңіз.' });
  if (tokens.some((t) => t.issues.includes('homoglyph'))) issues.push({ code: 'homoglyph', text: 'Сөздерде кириллицаға ұқсас латын әріптері болды, олар кириллицамен алмастырылды.' });
  if (tokens.some((t) => t.issues.includes('number'))) issues.push({ code: 'number', text: 'Сандар сөзбен оқылды; ақын оларды басқаша айтуы мүмкін.' });
  if (tokens.some((t) => t.issues.includes('abbreviation'))) issues.push({ code: 'abbreviation', text: 'Қысқарған сөз: буын саны оның қалай оқылатынына байланысты.' });
  const letters = tokens.filter((t) => t.kind === 'word').map((t) => t.word).join('');
  if (letters.length >= 40 && ![...letters].some((c) => KAZAKH_SPECIFIC.has(c))) {
    issues.push({ code: 'no_kazakh_letters', text: 'Мәтінде ә, ғ, қ, ң, ө, ұ, ү, һ, і әріптерінің бірі де жоқ: орыс пернетақтасымен терілген болуы мүмкін. Ұйқас пен үндестік қате бағалануы ықтимал.' });
  }
  return { tokens, issues, truncated };
}
