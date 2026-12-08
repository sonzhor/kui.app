// Визуализация разбора строки: слоги, ударение, рифменный слог, цезура,
// уверенность анализа и подсказки. Используется в айтысе и упражнениях.

import { h } from './dom.js';
import { meterTip, rhymeBetween } from '../lang/analyze.js';
import { RHYME_LABELS } from '../lang/rhyme.js';

/** Слоговая позиция конца каждого слова с учётом слияний гласных. */
export function wordEnds(a) {
  const el = new Set(a.meter.elisions || []);
  const ends = [];
  let c = 0;
  a.words.forEach((w, i) => { c += w.count; if (el.has(i - 1)) c -= 1; ends.push(c); });
  return ends;
}

/** Ряд «чипов» слогов. */
export function syllableChips(a) {
  const ends = wordEnds(a);
  const cuts = a.meter.caesura ? a.meter.caesura.cuts : [];
  const box = h('div', { class: 'chips', 'aria-hidden': 'true' });
  a.words.forEach((w, i) => {
    const isRhyme = i === a.rhymeIndex;
    const word = h('span', { class: 'w' + (w.confidence < 1 ? ' low' : ''), title: w.confidence < 1 ? 'Бұл сөздің талдауы сенімдірек емес' : null });
    const sy = w.syllables.length ? w.syllables : [w.orig];
    sy.forEach((s, k) => {
      const stressed = k === w.stress;
      const rhyme = isRhyme && k === sy.length - 1;
      word.append(h('span', { class: 's' + (stressed ? ' z' : '') + (rhyme ? ' r' : '') }, h('b'), h('span', null, s)));
    });
    box.append(word);
    // цезура: после слова, на котором кончается группа; если группа кончается внутри слова — пунктир
    const prev = i ? ends[i - 1] : 0;
    for (const c of cuts) {
      if (c === ends[i] && i < a.words.length - 1) box.append(h('span', { class: 'ces', title: 'Цезура' }));
      else if (c > prev && c < ends[i]) box.append(h('span', { class: 'ces soft', title: 'Цезура сөздің ішінде' }));
    }
  });
  return box;
}

/** Текстовое описание для экранных дикторов. */
export function describe(a, meter) {
  if (a.empty) return 'Жол бос.';
  const parts = [`${a.count} буын`];
  if (a.minCount !== a.count) parts.push(`дауыстыларды қосып айтқанда ${a.minCount}`);
  if (meter) parts.push(meterTip(a, meter).replace(/\.$/, ''));
  if (a.meter.caesura) parts.push(`цезура ${a.meter.caesura.pattern.join('+')}${a.meter.caesura.exact ? '' : ', сөздің ішінде'}`);
  if (a.rhymeWord) parts.push(`ұйқас сөз «${a.rhymeWord}»`);
  return parts.join('; ') + '.';
}

/**
 * Полная панель разбора.
 * @param {ReturnType<import('../lang/analyze.js').analyzeLine>} a
 * @param {{meter?:number, against?:ReturnType<import('../lang/analyze.js').analyzeLine>|null, againstLabel?:string}} o
 */
export function analysisPanel(a, { meter = 0, against = null, againstLabel = 'қарсыластың жолымен' } = {}) {
  if (a.empty) return h('p', { class: 'small' }, 'Жаза бастаңыз: буын, цезура және ұйқас осы жерде көрінеді.');
  const ok = meter ? a.meter.ok : null;
  const rhyme = against && !against.empty ? rhymeBetween(against, a) : null;
  const conf = a.confidence;
  return h('div', { class: 'analysis' },
    syllableChips(a),
    h('p', { class: 'sr-only' }, describe(a, meter)),
    h('div', { class: 'score' },
      h('span', { class: 'big', style: { color: ok === false ? 'var(--err)' : ok ? 'var(--ok)' : 'var(--acc)' } }, a.minCount !== a.count ? `${a.minCount}–${a.count}` : a.count),
      h('div', { class: 'verdict' },
        h('strong', null, meter ? meterTip(a, meter) : `${a.count} буын`),
        h('br'),
        a.meter.caesura ? `Цезура ${a.meter.caesura.pattern.join(' + ')}${a.meter.caesura.exact ? ' — сөз шекарасында.' : ' — сөздің ішіне түседі.'}` : meter ? '' : 'Цезураны тексеру үшін өлшемді таңдаңыз.',
        rhyme ? [h('br'), `${againstLabel[0].toUpperCase() + againstLabel.slice(1)} ұйқасы: `, h('strong', null, RHYME_LABELS[rhyme.category] || rhyme.label), rhyme.redif && rhyme.redif.length ? ` (редиф «${rhyme.redif.join(' ')}»)` : ''] : null,
        h('br'),
        h('span', { class: 'conf' + (conf < 0.8 ? ' lo' : ''), title: 'Талдаушының талдауға қаншалықты сенімді екені' }, `сенімділік ${Math.round(conf * 100)} %`))),
    a.issues.length ? h('ul', { class: 'issues' }, a.issues.slice(0, 5).map((i) => h('li', null, i.text))) : null,
    a.sounds && a.sounds.alliteration && a.sounds.alliteration.length
      ? h('p', { class: 'small' }, `Аллитерация: ${a.sounds.alliteration.map((x) => `«${x.sound}» ×${x.words.length}`).join(', ')}.`) : null);
}
