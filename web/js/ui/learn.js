// Экран «Үйрену»: задания дня, упражнения по уровням, рекомендации.

import { h, fill, clear, icon, toast, busyButton } from './dom.js';
import { analysisPanel } from './verse.js';
import { checkBadges } from './aytys.js';
import { analyzeLine } from '../lang/analyze.js';
import { EXERCISES, LEVEL_PARAMS, makeExercise, checkExercise, checkImprov } from '../learn/exercises.js';
import { learningAdvice } from '../learn/recommend.js';
import { LEVELS } from '../store/progress.js';
import { CORPUS } from '../ai/corpus.js';
import { byId } from '../rhythm/patterns.js';

export function createLearn(ctx) {
  const root = h('section', { class: 'view', id: 'v-learn', 'aria-labelledby': 'h-learn' });
  const levelBox = h('div', { class: 'row' });
  const dailyBox = h('div', { class: 'tasks' });
  const adviceBox = h('ul', { class: 'advice' });
  const grid = h('div', { class: 'exgrid' });
  const panel = h('div', { class: 'card', id: 'ex-panel', tabindex: '-1', hidden: true });
  let timer = null;

  root.append(
    h('h2', { id: 'h-learn' }, 'Үйрену'),
    h('p', { class: 'lead' }, 'Буын, ұйқас, суырыпсалма және ырғаққа арналған қысқа жаттығулар. Қиындығы деңгейге байланысты; нәтижелер жетістікке жазылады.'),
    h('div', { class: 'grid halves' },
      h('div', { class: 'card' }, h('h3', null, 'Бүгінгі тапсырмалар'), dailyBox),
      h('div', { class: 'card' }, h('h3', null, 'Ұсыныстар'), adviceBox)),
    h('div', { class: 'card flat' }, h('h3', null, 'Деңгей'), levelBox, h('h3', { style: { marginTop: '14px' } }, 'Жаттығулар'), grid),
    panel);

  const levelId = () => ctx.level().id;

  function renderLevel() {
    const auto = ctx.progress().level();
    const chosen = ctx.settings().levelOverride || null;
    fill(levelBox,
      h('label', { class: 'f', for: 'lvl' }, 'Қиындық'),
      h('select', { id: 'lvl', onchange: (e) => { ctx.updateSettings({ levelOverride: e.target.value || null }); renderAll(); } },
        h('option', { value: '', selected: !chosen }, `Автоматты: ${auto.name}`),
        LEVELS.map((l) => h('option', { value: l.id, selected: chosen === l.id }, l.name))),
      h('span', { class: 'small' }, auto.next ? `«${auto.next.name}» деңгейіне орташа меңгеруден ${auto.toNext} ұпай жетпейді (3+ сабақ өткен дағдылар есептеледі).` : 'Ең жоғары деңгей.'));
  }

  function renderDaily() {
    clear(dailyBox);
    const { tasks, done, counters } = ctx.daily();
    tasks.forEach((t) => {
      const isDone = done.includes(t.id);
      const cnt = t.goal.type === 'count' ? ` (${Math.min(counters[t.id] || 0, t.goal.value)}/${t.goal.value})` : '';
      dailyBox.append(h('div', { class: 'task' + (isDone ? ' done' : '') },
        h('span', { class: 't' }, t.title + cnt),
        isDone ? h('span', { class: 'small' }, 'орындалды') : h('button', { type: 'button', class: 'sm', onclick: () => openTask(t) }, 'Бастау')));
    });
    const st = ctx.progress().stats(30);
    dailyBox.append(h('p', { class: 'small' }, st.streak ? `Қатарынан ${st.streak} күн.` : 'Күн сайын жаттығыңыз — Küi қатарынан өткен күндерді санайды.'));
  }

  function renderAdvice() {
    clear(adviceBox);
    learningAdvice(ctx.progress()).forEach((a) => adviceBox.append(h('li', null, a.text, ' ',
      a.exercise ? h('button', { type: 'button', class: 'sm ghost', onclick: () => open(a.exercise) }, 'Ашу') : null,
      a.view ? h('button', { type: 'button', class: 'sm ghost', onclick: () => ctx.go(a.view) }, 'Өту') : null)));
  }

  function renderGrid() {
    clear(grid);
    const symbols = { count: 'verse', rhyme: 'aytys', meterFix: 'music', couplet: 'learn', improv: 'target', rhythm: 'dombyra' };
    Object.entries(EXERCISES).forEach(([id, ex]) => grid.append(h('button', { type: 'button', onclick: () => open(id) }, icon(symbols[id]), h('b', null, ex.name), h('span', null, ex.about))));
  }

  function renderAll() { renderLevel(); renderDaily(); renderAdvice(); renderGrid(); }

  function openTask(t) {
    if (t.kind === 'rhythm') { ctx.go('dombyra', { pattern: t.exercise.pattern, bpm: t.exercise.bpm, tol: t.exercise.tol }); return; }
    open(t.kind, t.exercise);
  }

  function finish(kind, ex, res) {
    ctx.progress().record({ type: 'exercise', title: EXERCISES[kind].name, skills: { [EXERCISES[kind].skill]: res.score }, detail: { kind, score: res.score } });
    ctx.report(kind, res);
    renderDaily();
    renderAdvice();
  }

  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function open(kind, preset = null) {
    stopTimer();
    if (kind === 'rhythm') {
      const ex = preset || makeExercise('rhythm', { level: levelId() });
      ctx.go('dombyra', { pattern: ex.pattern, bpm: ex.bpm, tol: ex.tol });
      toast(`Жаттығу: «${byId(ex.pattern).name}», ${ex.bpm} BPM.`);
      return;
    }
    const ex = preset || makeExercise(kind, { level: levelId() });
    panel.hidden = false;
    const result = h('div', { 'aria-live': 'polite' });
    const liveBox = h('div');
    const next = h('button', { type: 'button', class: 'ghost', onclick: () => open(kind) }, 'Жаңа тапсырма');
    const close = h('button', { type: 'button', class: 'ghost', onclick: () => { stopTimer(); panel.hidden = true; } }, 'Жабу');
    const head = h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, EXERCISES[kind].name), close);
    let body;

    if (kind === 'count') {
      const inp = h('input', { type: 'number', id: 'ex-ans', min: 1, max: 30, inputmode: 'numeric', style: { width: '8ch' } });
      const check = () => { const r = checkExercise(ex, inp.value); showResult(result, r); if (inp.value !== '') { finish(kind, ex, r); btn.disabled = true; } };
      const btn = h('button', { type: 'button', class: 'p', onclick: check }, 'Тексеру');
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !btn.disabled) check(); });
      body = [h('p', { class: 'ln', lang: 'kk' }, ex.prompt), h('div', { class: 'row' }, h('label', { class: 'f', for: 'ex-ans' }, 'Неше буын?'), inp, btn, next)];
      setTimeout(() => inp.focus(), 0);
    } else if (kind === 'rhyme') {
      const inp = h('input', { type: 'text', id: 'ex-ans', class: 'verse', lang: 'kk', autocomplete: 'off', spellcheck: false, maxlength: 60 });
      const check = () => { const r = checkExercise(ex, inp.value); showResult(result, r); if (inp.value.trim()) finish(kind, ex, r); };
      const btn = h('button', { type: 'button', class: 'p', onclick: check }, 'Тексеру');
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
      body = [h('p', null, 'Мына сөзге ұйқас табыңыз: ', h('strong', { lang: 'kk', class: 'ln' }, ex.word), '.'), h('label', { class: 'sr-only', for: 'ex-ans' }, 'Сіздің ұйқасыңыз'), inp, h('div', { class: 'row' }, btn, next)];
      setTimeout(() => inp.focus(), 0);
    } else if (kind === 'meterFix' || kind === 'couplet') {
      const inp = h('input', { type: 'text', id: 'ex-ans', class: 'verse', lang: 'kk', autocomplete: 'off', spellcheck: false, maxlength: 200 });
      const against = kind === 'couplet' ? analyzeLine(ex.prompt) : null;
      const upd = () => fill(liveBox, analysisPanel(analyzeLine(inp.value, { meter: ex.meter }), { meter: ex.meter, against, againstLabel: 'бірінші жолмен' }));
      inp.addEventListener('input', upd);
      const check = () => { const r = checkExercise(ex, inp.value); showResult(result, r); if (inp.value.trim()) finish(kind, ex, r); };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
      body = [
        kind === 'meterFix'
          ? h('p', null, `Төмендегі жол — ${ex.from} буын. Оны `, h('strong', null, `${ex.meter}`), ' буын болатындай етіп қайта жазыңыз (мағынасын сақтаңыз).')
          : h('p', null, `Екінші жолды жазыңыз: ${ex.meter} буын, біріншісімен ұйқасатын.`),
        h('p', { class: 'ln', lang: 'kk' }, ex.prompt),
        h('label', { class: 'sr-only', for: 'ex-ans' }, 'Сіздің жолыңыз'), inp, liveBox,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'p', onclick: check }, 'Тексеру'), next)];
      upd();
      setTimeout(() => inp.focus(), 0);
    } else if (kind === 'improv') {
      const pool = CORPUS.filter((t) => analyzeLine(t).count === ex.meter);
      const rivalLine = pool[Math.floor(Math.random() * pool.length)] || CORPUS[0];
      const history = [{ role: 'rival', text: rivalLine }];
      const inp = h('input', { type: 'text', id: 'ex-ans', class: 'verse', lang: 'kk', autocomplete: 'off', spellcheck: false, maxlength: 200, disabled: true });
      const clock = h('span', { class: 'timer', role: 'timer', 'aria-live': 'off' }, `${ex.seconds}`);
      const startBtn = h('button', { type: 'button', class: 'p' }, 'Бастау');
      const sendBtn = h('button', { type: 'button', class: 'p', disabled: true }, 'Жауап беру');
      const sendBusy = busyButton(sendBtn);
      let left = ex.seconds, ended = false;
      const against = analyzeLine(rivalLine);
      inp.addEventListener('input', () => fill(liveBox, analysisPanel(analyzeLine(inp.value, { meter: ex.meter }), { meter: ex.meter, against })));
      startBtn.onclick = () => {
        startBtn.disabled = true; inp.disabled = false; sendBtn.disabled = false; inp.focus();
        const t0 = performance.now();
        timer = setInterval(() => {
          left = Math.max(0, ex.seconds - (performance.now() - t0) / 1000);
          clock.textContent = String(Math.ceil(left));
          clock.classList.toggle('low', left <= 10);
          if (left <= 0) { stopTimer(); submit(true); }
        }, 200);
      };
      const submit = async (timeout = false) => {
        if (ended) return;
        ended = true;
        stopTimer();
        inp.disabled = true;
        if (!inp.value.trim()) {
          const r = { score: 0, ok: false, message: 'Уақыт бітті, жауап жоқ.' };
          showResult(result, r); finish(kind, ex, r); sendBtn.disabled = true; return;
        }
        let judge = null;
        const secondsLeft = left;
        // ИИ-судья смысла — только если сервер с ИИ доступен; иначе связность «не проверена».
        const mode = await ctx.rival().mode();
        if (mode.mode === 'ai' && ctx.settings().useJudge) {
          sendBusy(true, 'Төреші мағынасын тексеруде…');
          try { judge = await ctx.api.judge({ context: [rivalLine], reply: [inp.value.trim()] }); } catch (e) { toast('ЖИ-төреші қолжетімсіз: ' + e.message, { type: 'error' }); }
          sendBusy(false);
        }
        const r = checkImprov({ line: inp.value.trim(), meter: ex.meter, rivalLine, history, secondsLeft, seconds: ex.seconds, judge });
        if (timeout) r.message = 'Уақыт бітті. ' + r.message;
        showResult(result, r, checkBadges(r.details));
        finish(kind, ex, r);
        sendBtn.disabled = true;
      };
      sendBtn.onclick = () => submit(false);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(false); });
      body = [
        h('p', null, `Қарсылас айтты (${ex.meter} буын). Сол өлшемде, оның жолымен ұйқасатын бір жолмен жауап беріңіз. Уақыты: ${ex.seconds} с.`),
        h('p', { class: 'ln', lang: 'kk' }, rivalLine),
        h('div', { class: 'row' }, clock, startBtn),
        h('label', { class: 'sr-only', for: 'ex-ans' }, 'Сіздің жауабыңыз'), inp, liveBox,
        h('div', { class: 'row' }, sendBtn, next),
        h('p', { class: 'small' }, mode_note())];
    }
    fill(panel, head, h('p', { class: 'small' }, `Деңгей: ${LEVELS.find((l) => l.id === levelId()).name}. Өлшемдер: ${LEVEL_PARAMS[levelId()].meters.join(', ')}.`), body, result);
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const mode_note = () => 'Жауаптың мағынасын API кілті бар сервер қосылған болса, ЖИ-төреші бағалайды; онсыз өлшем, ұйқас, тіл және қайталау тексеріледі.';

  function showResult(box, r, extra = null) {
    fill(box, h('div', { class: 'result ' + (r.ok ? 'ok' : 'bad') }, h('strong', null, r.ok ? 'Дұрыс. ' : 'Әзірге жоқ. '), r.message, ' ',
      h('span', { class: 'small' }, `(${Math.round(r.score * 100)} ұпай)`), extra));
  }

  return {
    id: 'learn', title: 'Үйрену', root,
    show(params) {
      renderAll();
      if (params && params.dailyId) {
        const task = ctx.daily().tasks.find(t => t.id === params.dailyId);
        if (task) openTask(task);
      }
    },
    hide() { stopTimer(); },
  };
}
