// Экран «Прогресс»: уровень, навыки с трендом, активность, рекорды, история.

import { h, fill, fmtDate } from './dom.js';
import { PATTERNS } from '../rhythm/patterns.js';

const TYPE_KK = { aytys: 'Айтыс', rhythm: 'Домбыра', exercise: 'Жаттығу' };

export function createProgress(ctx) {
  const root = h('section', { class: 'view', id: 'v-progress', 'aria-labelledby': 'h-progress' });
  const body = h('div');
  root.append(h('h2', { id: 'h-progress' }, 'Жетістік'), h('p', { class: 'lead' }, 'Дағдыны меңгеру — соңғы сабақтардың жылжымалы бағасы (0–100). Көрсеткі соңғы үш нәтиженің алдыңғы үшеуімен салыстырғанда қалай өзгергенін білдіреді.'), body);

  function render() {
    const p = ctx.progress();
    const lv = p.level();
    const skills = p.skills();
    const st = p.stats(14);
    const max = Math.max(1, ...st.series.map((d) => d.count));
    const best = PATTERNS.map((pt) => ({ pt, v: p.best('rhythm.' + pt.id) })).filter((x) => x.v !== null);
    const hist = p.history(40);
    const improved = skills.filter((s) => s.trend !== null && s.trend >= 5);
    const weak = skills.filter((s) => s.count > 0).sort((a, b) => a.mastery - b.mastery).slice(0, 2).filter((s) => s.mastery < 70);
    fill(body,
      h('div', { class: 'grid halves' },
        h('div', { class: 'card' },
          h('h3', null, `${ctx.profile().name}: ${lv.name}`),
          h('p', { class: 'small' }, `Орташа меңгеру: ${lv.average}. ${lv.next ? `Келесі деңгейге дейін: ${lv.toNext}.` : ''}`),
          skills.map((s) => h('div', { class: 'skill' },
            h('span', { title: s.hint }, s.name),
            h('div', { class: 'bar', role: 'progressbar', 'aria-label': `${s.name} (${s.hint})`, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': s.mastery }, h('i', { style: { width: s.mastery + '%' } })),
            h('span', { class: 'v' }, s.count ? s.mastery : '—', s.trend !== null && s.trend !== 0 ? h('span', { class: 'trend ' + (s.trend > 0 ? 'up' : 'down'), title: `өзгеріс ${s.trend > 0 ? '+' : ''}${s.trend}` }, s.trend > 0 ? ' ↑' : ' ↓') : null))),
          improved.length ? h('p', { class: 'small' }, 'Жақсарды: ', improved.map((s) => `${s.name} (+${s.trend})`).join(', '), '.') : null,
          weak.length ? h('p', { class: 'small' }, 'Әлсіз тұстар: ', weak.map((s) => `${s.name} (${s.mastery})`).join(', '), '.') : null),
        h('div', { class: 'card' },
          h('h3', null, 'Соңғы 14 күндегі белсенділік'),
          h('div', { class: 'days', role: 'img', 'aria-label': `Күндер бойынша сабақтар: ${st.series.map((d) => d.count).join(', ')}` },
            st.series.map((d) => h('i', { style: { height: `${(d.count / max) * 100}%` }, title: `${d.day}: ${d.count}` }))),
          h('div', { class: 'stats' },
            h('div', null, h('span', { class: 'n' }, st.total), h('small', null, 'барлық сабақ')),
            h('div', null, h('span', { class: 'n' }, st.days), h('small', null, 'сабақ болған күн')),
            h('div', null, h('span', { class: 'n' }, st.streak), h('small', null, 'қатарынан күн'))),
          h('h3', null, 'Ырғақ рекордтары'),
          best.length ? h('ul', { class: 'hist' }, best.map((b) => h('li', null, h('span', null, b.pt.name), h('strong', null, b.v)))) : h('p', { class: 'small' }, 'Микрофонмен ырғақ ойнаңыз — рекордтар осы жерде көрінеді.'))),
      h('div', { class: 'card', style: { marginTop: '18px' } },
        h('h3', null, 'Тарих'),
        hist.length ? h('ul', { class: 'hist' }, hist.map((e) => h('li', null,
          h('span', null, h('span', { class: 'small' }, `${fmtDate(e.at)} · ${TYPE_KK[e.type] || e.type} · `), e.title),
          h('span', { class: 'small' }, Object.entries(e.skills).map(([k, v]) => `${k === 'meter' ? 'буын' : k === 'rhyme' ? 'ұйқас' : k === 'improv' ? 'суырыпсалма' : k === 'rhythm' ? 'ырғақ' : 'қарқын'} ${v}`).join(' · ')))))
          : h('p', { class: 'empty' }, 'Әзірге сабақ жоқ.')));
  }

  return { id: 'progress', title: 'Жетістік', root, show: render };
}
