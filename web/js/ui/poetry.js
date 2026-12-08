import { h, fill, segmented } from './dom.js';
import { analysisPanel } from './verse.js';
import { analyzeLine } from '../lang/analyze.js';
import { rhymeScheme } from '../lang/rhyme.js';

export function createPoetry(ctx) {
  const root = h('section', { id: 'v-verse', class: 'view', 'aria-labelledby': 'h-verse' });
  let meter = ctx.settings().meter;
  const input = h('textarea', { class: 'verse notebook', id: 'poem', rows: 6, maxLength: 1800,
    placeholder: 'Ғылым таппай мақтанба…', oninput: render });
  const result = h('div', { class: 'verse-results' });
  const summary = h('p', { class: 'small', role: 'status' });
  function render() {
    const rows = input.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const lines = rows.map(line => analyzeLine(line, { meter }));
    summary.textContent = lines.length ? 'Жол саны: ' + lines.length +
      (lines.length > 1 ? ' · Ұйқас сызбасы: ' + rhymeScheme(lines.map(l => l.words)).scheme : '') : '';
    fill(result, lines.length ? lines.map((line, i) => h('div', { class: 'verse-result' },
      h('h4', null, (i + 1) + '. ' + rows[i]), analysisPanel(line, { meter })))
      : h('p', { class: 'empty' }, 'Өлең жолдарын енгізіңіз. Әр жолдың буыны мен ұйқасы осында көрінеді.'));
  }
  root.append(h('h2', { id: 'h-verse' }, 'Өлең талдау'),
    h('p', { class: 'lead' }, 'Әр жолды оқып, буынын, бунағын және шумақтың ұйқасын салыстырыңыз.'),
    h('div', { class: 'grid halves' },
      h('div', { class: 'card' }, h('h3', null, h('label', { for: 'poem' }, 'Өлең жолдары')),
        h('div', { class: 'row' }, segmented('Өлшем', [7, 8, 11].map(v => [v, v + ' буын']), meter, v => { meter = v; render(); })),
        input),
      h('div', { class: 'card' }, h('h3', null, 'Талдау нәтижесі'), summary, result)));
  render();
  return { id: 'verse', title: 'Өлең талдау', root };
}
