import { h, fill, icon } from './dom.js';

// Три мастерские как три понятных шага: школьник с первого взгляда видит, с чего начать.
const workshops = [
  ['verse', '1-қадам', 'Өлең талдау', 'Өлең жаз — буынын санап, ұйқасын тексер.', 'Талдап көру'],
  ['aytys', '2-қадам', 'Айтыс', 'Қарсыласпен өлеңмен сөз сайысына түс.', 'Айтысқа шығу'],
  ['dombyra', '3-қадам', 'Домбыра', 'Метрономға ілесіп, ырғақпен ойна.', 'Ойнап көру'],
];

function workshop([id, step, title, description, action], skills) {
  const track = { verse: ['meter', 'rhyme'], aytys: ['improv'], dombyra: ['rhythm', 'tempo'] }[id];
  const percent = Math.round(track.reduce((sum, key) => sum + skills.find(s => s.id === key).mastery, 0) / track.length);
  const art = { verse: 'quill', aytys: 'dialogue', dombyra: 'strings' }[id];
  return h('a', { class: 'workshop', href: '#' + id },
    h('div', { class: 'workshop-art' }, h('span', { class: 'step-tag' }, step), h('img', { src: 'assets/' + art + '.svg', alt: '' })),
    h('div', { class: 'workshop-body' },
      h('h3', null, title),
      h('p', null, description),
      h('div', { class: 'track-progress' }, h('progress', { max: 100, value: percent, 'aria-label': title + ': ' + percent + '%' }), h('small', null, percent + '%')),
      h('span', { class: 'workshop-go' }, action, icon('arrow'))));
}

export function createHome(ctx) {
  const root = h('section', { class: 'view home', id: 'v-home', 'aria-labelledby': 'h-home' });
  const tasks = h('div', { class: 'today-tasks' });
  const tracks = h('div', { class: 'workshops' });
  root.append(
    h('div', { class: 'cover' },
      h('div', { class: 'cover-copy' },
        h('span', { class: 'cover-label' }, 'Айтыс · Өлең · Домбыра'),
        h('h1', { id: 'h-home' }, 'Сөз бен саз', h('br'), h('em', null, 'шеберханасы')),
        h('p', null, 'Ақын мен күйшінің өнерін ойын түрінде үйрен. Үш қадамнан баста.'),
        h('a', { class: 'cover-action', href: '#verse' }, 'Бастау', icon('arrow'))),
      h('img', { class: 'cover-image', src: 'assets/studio.svg', alt: '', fetchpriority: 'high' })),
    h('div', { class: 'section-title' }, h('h2', null, 'Неден бастаймыз?')),
    tracks,
    h('section', { class: 'card daily-card' }, h('h2', null, 'Бүгінгі тапсырмалар'), tasks));
  function show() {
    fill(tracks, workshops.map(track => workshop(track, ctx.progress().skills())));
    const { tasks: items, done } = ctx.daily();
    fill(tasks,
      h('label', { class: 'daily-progress' }, 'Орындалғаны: ' + done.length + ' / ' + items.length,
        h('progress', { value: done.length, max: items.length })),
      items.map((task) => h('a', { class: 'task-link', href: '#learn', onclick(event) {
        event.preventDefault();
        ctx.go('learn', { dailyId: task.id });
      } }, h('span', { class: 'quest-check', 'aria-label': done.includes(task.id) ? 'Орындалды' : 'Орындалмаған' }, done.includes(task.id) ? '✓' : ''), task.title, h('small', { class: 'reward' }, '+20 XP'))));
  }
  return { id: 'home', title: 'Басты бет', root, show };
}
