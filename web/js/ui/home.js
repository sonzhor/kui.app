import { h, fill, fmtDate, icon } from './dom.js';


const workshops = [
  ['verse', 'Өлең талдау', 'Өлеңнің буынын санап, өлшемі мен ұйқасын тексеріңіз.'],
  ['aytys', 'Айтыс', 'Қарсыластың ойын жалғап, өлеңмен жауап беріңіз.'],
  ['dombyra', 'Домбыра', 'Метрономға ілесіп, қағыс пен ырғақты жаттықтырыңыз.'],
];

function workshop([id, title, description], skills) {
  const track = { verse: ['meter','rhyme'], aytys: ['improv'], dombyra: ['rhythm','tempo'] }[id];
  const percent = Math.round(track.reduce((sum,key) => sum + skills.find(s => s.id === key).mastery, 0) / track.length);
  const art = { verse: 'quill', aytys: 'dialogue', dombyra: 'strings' }[id];
  return h('a', { class: 'workshop', href: '#' + id },
    h('div', { class: 'workshop-art' }, h('img', { src: 'assets/' + art + '.svg', alt: '' })),
    h('div', { class: 'workshop-body' },
      h('div', { class: 'workshop-title' }, h('h3', null, title), icon('diagonal')),
      h('p', null, description), h('div', { class: 'track-progress' }, h('progress', { max: 100, value: percent, 'aria-label': title }), h('small', null, percent + '%'))));
}

export function createHome(ctx) {
  const root = h('section', { class: 'view home', id: 'v-home', 'aria-labelledby': 'h-home' });
  const tasks = h('div', { class: 'today-tasks' });
  const recent = h('div');
  const tracks = h('div', { class: 'workshops' });
  root.append(
    h('div', { class: 'cover' },
      h('img', { class: 'cover-image', src: 'assets/studio.svg', alt: '', fetchpriority: 'high' }),
      h('div', { class: 'cover-copy' },
        h('span', { class: 'cover-label' }, icon('music'), 'Айтыс пен домбыра жаттығуы'),
        h('h1', { id: 'h-home' }, 'Сөз бен саз', h('br'), h('em', null, 'шеберханасы')),
        h('p', null, 'Өлең жазыңыз, айтысқа түсіңіз, домбыраның ырғағын сезініңіз.'),
        h('a', { class: 'cover-action', href: '#learn' }, 'Жаттығуды бастау', icon('arrow')))),
    h('div', { class: 'section-title' }, h('h2', null, 'Жаттығу бағыттары')),
    tracks,
    h('div', { class: 'practice-grid' },
      h('section', { class: 'card' }, h('h2', null, 'Бүгінгі тапсырмалар'), tasks),
      h('section', { class: 'card' }, h('h2', null, 'Соңғы сабақ'), recent)));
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
    const latest = ctx.progress().history(1)[0];
    fill(recent, latest
      ? h('div', { class: 'recent' }, icon('calendar'), h('strong', null, latest.title),
        h('small', null, fmtDate(latest.at)), h('span', { class: 'reward' }, '✓ Аяқталды'), h('a', { href: '#progress' }, 'Тарихты ашу →'))
      : h('div', { class: 'recent' }, icon('learn'), h('strong', null, 'Алғашқы сабақ алда'),
        h('small', null, 'Аяқталған жаттығуыңыз осы жерде көрінеді.'), h('a', { href: '#learn' }, 'Жаттығуды таңдау →')));
  }
  return { id: 'home', title: 'Басты бет', root, show };
}
