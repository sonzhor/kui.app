// Офлайн-режим соперника: подбор строк из корпуса по размеру и рифме.
// Это НЕ искусственный интеллект: смысл реплики не учитывается. Интерфейс
// всегда подписывает такие ответы как «офлайн-корпус». Строки написаны для
// тренировки; размер каждой строки проверяется тестом corpus.lines.

import { analyzeLine } from '../lang/analyze.js';
import { compareLines, RHYME_RANK } from '../lang/rhyme.js';
import { rhymingIndexes, RHYME_MIN_RANK } from './validator.js';

export const CORPUS = [
  // -ай
  'Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай', 'Мен де келдім аянбай', 'Домбыра үні тынбай',
  'Халқым тыңдап тұр мұндай', 'Сөз сайысы — дәстүр қандай!', 'Сөйлейін енді тартынбай',
  // -ар
  'Менің де айтар сөзім бар', 'Көңілде арман, ойда бар', 'Ақын болсаң, жырың бар', 'Ел ішінде ақындар',
  'Сөзімді тыңдар жандар бар', 'Жүйрік ойлы жандар бар',
  // -ан
  'Айтыс — бабадан ұран', 'Жыр жаздым жастай арман', 'Ақындар туған заман', 'Сөзімді сенге арнаған',
  'Жүйрік ойдан қашпаған', 'Өлеңмен өткен заман',
  // -ақ
  'Сөзің ағады бұлақ', 'Ойың жарқыраған шырақ', 'Өнер — мәңгілік шырақ', 'Біздің дала — кең құшақ', 'Сөзің — кірсіз ақ бұлақ',
  // -ық
  'Ойым ашық, жолым жарық', 'Сөзің шыншыл әрі анық', 'Сенің жырың елге қанық', 'Бұл айтыстың жолы ашық', 'Сөзің түзу, ойың анық',
  // -ым / -ім
  'Тыңдаңыз енді жырым', 'Халқыма арнап сырым', 'Домбырам — менің сырым', 'Жүректе жатқан өлеңім',
  'Сенімен айтысқа келдім', 'Жыр жолын жастан білдім', 'Қош келдің, құрметті інім',
  // -ің
  'Айтқан сөзің — өз жүгің',
  // -ді
  'Сөз кезегі маған келді', 'Домбыра да үнін берді', 'Жиналған жұрт тыңдап келді',
  // -ер / -ел
  'Сөз сынайтын кез келер', 'Жырым әлі талай өнер', 'Тыңдап отыр бүкіл ел', 'Өлең сүйген қалың ел', 'Қарсыласым, бері кел',
  // -ыс / -сы
  'Басталды міне айтыс', 'Достықпен өтсін сайыс', 'Ой мен сөздің жарысы', 'Халқымның мол қазынасы', 'Өнердің асыл данасы',
  // -да / -ен / прочие
  'Жыр шырқайық далада', 'Ақындар туған далада', 'Айтамын шын жүректен',
  'Сәлем саған, жақсы жан', 'Халқыма сәлем жолдаймын', 'Айтысқа шықтық бүгін біз',
  // 11 буын
  'Ақындар жиналыпты бүгін мұнда', 'Домбыра үні шықты күмбір-күмбір', 'Халқымыз өлең сүйген, жырды сүйген',
  'Сөз сынында сүрінбей шықсам деймін', 'Жыр жолында талмайтын жүйрік едім', 'Айтысқа келдім бүгін арман қуып',
  'Халқыма сөзім жетсе жүрек жылып', 'Сөзімнің мағынасы терең болсын', 'Айтыстың әр сөзі де өрен болсын',
];

let indexed = null;
/** Строки корпуса с анализом; в размер попадают только строки без слияния гласных. */
export function corpusIndex() {
  if (!indexed) indexed = CORPUS.map((text) => ({ text, a: analyzeLine(text) }));
  return indexed;
}

const norm = (t) => analyzeLine(t).words.map((w) => w.word).join(' ');

/**
 * Подобрать ответ из корпуса.
 * @returns {{lines:string[], complete:boolean, reason?:string}}
 */
export function corpusReply({ meter, lines: n = 2, targetLine = null, history = [], random = Math.random }) {
  const used = new Set(history.map((h) => norm(h.text)));
  const pool = corpusIndex().filter((c) => c.a.count === meter && !used.has(norm(c.text)));
  if (pool.length < n) return { lines: [], complete: false, reason: `Жинақта ${meter} буынды жолдар аз` };
  const target = targetLine ? analyzeLine(targetLine) : null;
  const shuffle = (arr) => arr.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const need = rhymingIndexes(n).length;
  const good = (anchor, c) => RHYME_RANK[compareLines(anchor.words, c.a.words).category] >= RHYME_MIN_RANK
    && compareLines(anchor.words, c.a.words).category !== 'identical';

  let rhyming = [];
  if (target) {
    rhyming = shuffle(pool.filter((c) => good(target, c)));
    // разные рифменные слова
    const seen = new Set([target.rhymeWord]);
    rhyming = rhyming.filter((c) => !seen.has(c.a.rhymeWord) && seen.add(c.a.rhymeWord));
  } else {
    // соперник начинает: ищем группу строк, рифмующихся между собой
    for (const anchor of shuffle(pool)) {
      const group = [anchor, ...shuffle(pool.filter((c) => c !== anchor && good(anchor.a, c) && c.a.rhymeWord !== anchor.a.rhymeWord))];
      if (group.length >= need) { rhyming = group; break; }
    }
  }
  const complete = rhyming.length >= need;
  const chosen = rhyming.slice(0, need);
  if (!complete) {
    // добираем ближайшими по звучанию, честно помечая неполноту
    const rest = pool.filter((c) => !chosen.includes(c))
      .map((c) => ({ c, s: target ? compareLines(target.words, c.a.words).score : 0 }))
      .sort((x, y) => y.s - x.s).map((x) => x.c);
    while (chosen.length < need && rest.length) chosen.push(rest.shift());
  }
  const out = chosen.map((c) => c.text);
  if (n === 4) {
    const free = shuffle(pool.filter((c) => !chosen.includes(c)))[0];
    out.splice(2, 0, free ? free.text : chosen[0].text);
  }
  return {
    lines: out,
    complete,
    reason: complete ? undefined : `Жинақта қажетті өлшемдегі «-${target ? target.rhymeKey : ''}» ұйқасы жоқ`,
  };
}
