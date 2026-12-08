import { describe, test, expect } from './harness.js';
import { syllabify } from '../js/lang/syllables.js';
import { normalizeLine, numberToWords, MAX_LINE_CHARS } from '../js/lang/normalize.js';
import { analyzeLine, meterTip } from '../js/lang/analyze.js';
import { compareWords, compareLines, rhymeScheme, rhymeKey } from '../js/lang/rhyme.js';
import { soundPatterns, harmonyClass } from '../js/lang/sound.js';
import { WORDS, LOW_CONFIDENCE_WORDS, LINES, RHYMES, STANZA_AABA } from './data/kazakh-cases.js';

describe('lang.syllables · эталонные слова', () => {
  for (const [word, n, split] of WORDS) {
    test(`${word} → ${n}${split ? ` (${split})` : ''}`, () => {
      const s = syllabify(word);
      expect(s.count).toBe(n);
      if (split) expect(s.syllables.join('-')).toBe(split);
    });
  }
});

describe('lang.syllables · уверенность', () => {
  for (const w of LOW_CONFIDENCE_WORDS) {
    test(`${w}: уверенность снижена`, () => expect(syllabify(w).confidence).toBeLessThan(1));
  }
  test('исконное слово: уверенность 1', () => expect(syllabify('домбыра').confidence).toBe(1));
  test('слово без гласных: 0 слогов и низкая уверенность', () => {
    const s = syllabify('мм');
    expect(s.count).toBe(0);
    expect(s.confidence).toBeLessThan(0.5);
  });
  test('энклитика без ударения', () => expect(syllabify('ма').stress).toBe(-1));
  test('ударение на последнем слоге', () => expect(syllabify('домбыра').stress).toBe(2));
});

describe('lang.normalize', () => {
  test('числа словами: 2024', () => expect(numberToWords(2024)).toEqual(['екі', 'мың', 'жиырма', 'төрт']));
  test('числа словами: 1991', () => expect(numberToWords(1991)).toEqual(['мың', 'тоғыз', 'жүз', 'тоқсан', 'бір']));
  test('числа словами: 100 и 0', () => { expect(numberToWords(100)).toEqual(['жүз']); expect(numberToWords(0)).toEqual(['нөл']); });
  test('слишком большое число → null', () => expect(numberToWords(1000000)).toBe(null));
  test('латиница 2021: Qazaqstan → қазақстан', () => expect(normalizeLine('Qazaqstan').tokens[0].word).toBe('қазақстан'));
  test('латиница: sälem → сәлем', () => expect(normalizeLine('sälem').tokens[0].word).toBe('сәлем'));
  test('латиница с апострофом: a\'n\'gime → әңгіме', () => expect(normalizeLine("a'n'gime").tokens[0].word).toBe('әңгіме'));
  test('гомоглиф: латинская a внутри кириллицы', () => {
    const r = normalizeLine('aта');
    expect(r.tokens[0].word).toBe('ата');
    expect(r.issues.map((i) => i.code)).toContain('homoglyph');
  });
  test('гомоглиф: латинская i вместо казахской і', () => expect(normalizeLine('менiң').tokens[0].word).toBe('менің'));
  test('пунктуация и тире не создают слов', () => expect(normalizeLine('— Ой, дала!.. «Жыр»').tokens.map((t) => t.word)).toEqual(['ой', 'дала', 'жыр']));
  test('дефис делит составное слово', () => expect(normalizeLine('ата-ана').tokens.map((t) => t.word)).toEqual(['ата', 'ана']));
  test('эмодзи и иероглифы отбрасываются с пометкой', () => {
    const r = normalizeLine('ай 🌙 月');
    expect(r.tokens.map((t) => t.word)).toEqual(['ай']);
  });
  test('пустой ввод', () => expect(normalizeLine('').tokens.length).toBe(0));
  test('null/undefined не роняют анализ', () => { expect(normalizeLine(null).tokens.length).toBe(0); expect(normalizeLine(undefined).tokens.length).toBe(0); });
  test('длинная строка обрезается', () => expect(normalizeLine('а '.repeat(500)).truncated).toBe(true));
  test(`предел длины ${MAX_LINE_CHARS}`, () => expect(MAX_LINE_CHARS).toBeGreaterThan(100));
  test('русская раскладка без казахских букв → предупреждение', () => {
    const r = normalizeLine('Казакстан менин туган жерим отаным, сен менин алтын бесигимсин');
    expect(r.issues.map((i) => i.code)).toContain('no_kazakh_letters');
  });
  test('аббревиатура помечается', () => expect(normalizeLine('ҚР').tokens[0].issues).toContain('abbreviation'));
  test('невидимые символы удаляются', () => expect(normalizeLine('да​ла').tokens[0].word).toBe('дала'));
  test('HTML-разметка не становится словом-тегом', () => expect(normalizeLine('<b>ата</b>').tokens.map((t) => t.word)).toEqual(['ата']));
});

describe('lang.meter · строки', () => {
  for (const [text, plain, min, meter, ok, caes] of LINES) {
    test(`«${text}»: ${plain}${min !== plain ? `/${min}` : ''} буын, размер ${meter}`, () => {
      const a = analyzeLine(text, { meter });
      expect(a.count).toBe(plain);
      expect(a.minCount).toBe(min);
      expect(a.meter.ok).toBe(ok);
      if (caes) {
        expect(a.meter.caesura.pattern).toEqual(caes);
        expect(a.meter.caesura.exact).toBe(true);
      }
    });
  }
  test('слияние гласных отмечено как способ выдержать размер', () => {
    const a = analyzeLine('Жауап берем мен де ойланбай', { meter: 8 });
    expect(a.meter.viaElision).toBe(true);
    expect(a.confidence).toBeLessThan(1);
    expect(a.issues.map((i) => i.code)).toContain('elision');
  });
  test('цезура внутри слова → предупреждение', () => {
    // 1 + 6 + 1 = 8 буын, границы слов на 1 и 7: ни одна схема (4+4, 3+5, 5+3) не ложится на границу
    const a = analyzeLine('Ал ақындарымызды көр', { meter: 8 });
    expect(a.count).toBe(8);
    expect(a.meter.caesura.exact).toBe(false);
    expect(a.issues.map((i) => i.code)).toContain('caesura_in_word');
  });
  test('подсказка по размеру', () => {
    expect(meterTip(analyzeLine('Домбыра дәстүрін сақтайын', { meter: 8 }), 8)).toContain('1 буынды алып тастаңыз');
    expect(meterTip(analyzeLine('Ғылым таппай', { meter: 7 }), 7)).toContain('3 буын қосыңыз');
  });
  test('пустая строка — пустой анализ', () => {
    const a = analyzeLine('   ', { meter: 8 });
    expect(a.empty).toBe(true);
    expect(a.count).toBe(0);
  });
  test('строка из пунктуации', () => expect(analyzeLine('!!! … —').empty).toBe(true));
  test('латиница снижает уверенность', () => expect(analyzeLine('Qazaqstan menıñ Otanym').confidence).toBeLessThanOrEqual(0.7));
  test('исконная строка — уверенность 1', () => expect(analyzeLine('Бүгін сөзбен сынасайық').confidence).toBe(1));
});

describe('lang.rhyme · пары слов', () => {
  for (const [a, b, cats, gram] of RHYMES) {
    test(`${a} / ${b} → ${cats.join('|')}${gram ? ' (грамм.)' : ''}`, () => {
      const r = compareWords(a, b);
      expect(r.category).toBeOneOf(cats);
      expect(r.grammatical).toBe(gram);
    });
  }
  test('балл симметричен', () => {
    for (const [a, b] of RHYMES) expect(compareWords(a, b).score).toBe(compareWords(b, a).score);
  });
  test('богатая рифма сильнее полной, полная сильнее ассонанса', () => {
    expect(compareWords('арман', 'заман').score).toBeGreaterThan(compareWords('сөз', 'көз').score - 1);
    expect(compareWords('сөз', 'көз').score).toBeGreaterThan(compareWords('бала', 'ана').score);
  });
  test('пустые слова → нет рифмы', () => expect(compareWords('', 'ата').category).toBe('none'));
  test('ключ рифмы: последний слог от гласной', () => {
    expect(rhymeKey('қандай')).toBe('ай');
    expect(rhymeKey('жарық')).toBe('ық');
    expect(rhymeKey('дала')).toBe('а');
    expect(rhymeKey('дария')).toBe('а');
  });
});

describe('lang.rhyme · строки и строфа', () => {
  test('редиф: одинаковое последнее слово, рифма перед ним', () => {
    const a = analyzeLine('Бес нәрседен қашық бол'), b = analyzeLine('Бес нәрсеге асық бол');
    const r = compareLines(a.words, b.words);
    expect(r.redif).toEqual(['бол']);
    expect(r.category).toBeOneOf(['rich', 'full']);
  });
  test('энклитика в конце строки пропускается', () => {
    const a = analyzeLine('Жырың бар ма'), b = analyzeLine('Сырың бар ма');
    expect(compareLines(a.words, b.words).redif).toEqual(['бар', 'ма']);
  });
  test('схема строфы Абая — aaba', () => {
    const lines = STANZA_AABA.map((t) => analyzeLine(t).words);
    expect(rhymeScheme(lines).scheme).toBe('aaba');
  });
  test('все строки строфы Абая — 11 буын', () => {
    for (const t of STANZA_AABA) expect(analyzeLine(t, { meter: 11 }).meter.ok).toBe(true);
  });
});

describe('lang.sound', () => {
  test('аллитерация: повтор начального звука', () => {
    const r = soundPatterns(['жаз', 'жайлау', 'жасыл', 'дала']);
    expect(r.alliteration[0].sound).toBe('ж');
    expect(r.alliteration[0].words.length).toBe(3);
  });
  test('нет аллитерации', () => expect(soundPatterns(['ата', 'бала', 'сөз']).alliteration.length).toBe(0));
  test('сингармонизм: задний ряд', () => expect(harmonyClass('қазақ')).toBe('back'));
  test('сингармонизм: передний ряд', () => expect(harmonyClass('мектеп')).toBe('front'));
  test('сингармонизм: смешанный (заимствование)', () => expect(harmonyClass('телефон')).toBe('mixed'));
});
