// Тесты интерфейса и пользовательские сценарии. Нужен DOM: в Node.js пропускаются.
import { describe, test, expect } from './harness.js';

const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined';

if (hasDom) {
  globalThis.__KUI_NO_AUTOSTART__ = true;
  const { h, esc, toast, segmented } = await import('../js/ui/dom.js');
  const { analysisPanel, syllableChips, wordEnds } = await import('../js/ui/verse.js');
  const { drawTimeline } = await import('../js/ui/timeline.js');
  const { analyzeLine } = await import('../js/lang/analyze.js');
  const { createApp } = await import('../js/app.js');
  const { Storage, memoryBackend } = await import('../js/store/storage.js');
  const { ApiError } = await import('../js/ai/api.js');
  const { schedule, byId } = await import('../js/rhythm/patterns.js');
  const { evaluateSession } = await import('../js/rhythm/evaluate.js');

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, ms = 3000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(20); }
    throw new Error('Условие не выполнилось за ' + ms + ' мс');
  }

  /** Поддельный сервер: офлайн или с «моделью», которая отвечает заданными строками. */
  function fakeApi({ ai = false, replies = [], fail = null, judge = { coherence: 0.9, responds: true, reason: 'ок' } } = {}) {
    const calls = { generate: [], judge: [] };
    return {
      calls,
      async health() { return ai ? { ok: true, ai: { available: true, provider: 'fake', model: 'fake-model' }, sync: true } : { ok: true, ai: { available: false, detail: 'нет ключа' }, sync: true }; },
      async generate(p) { calls.generate.push(p); if (fail) throw fail; return replies[Math.min(calls.generate.length - 1, replies.length - 1)]; },
      async judge(p) { calls.judge.push(p); return judge; },
      async syncPush() { return { saved_at: 1 }; },
      async syncPull() { throw new ApiError('not_found', 'нет данных', 404); },
    };
  }

  /** Отдельная «песочница» приложения: свой <main id="main"> и хранилище в памяти. */
  function mountApp(opts = {}) {
    document.querySelectorAll('#main').forEach((m) => m.remove());
    const main = h('main', { id: 'main', hidden: true });
    document.body.append(main);
    const storage = new Storage(memoryBackend(opts.legacy || {}));
    const app = createApp({ storage, api: opts.api || fakeApi() });
    const hash = location.hash;
    app.router.start();
    app.ctx.go('aytys');
    return { app, main, storage, cleanup: () => { main.remove(); history.replaceState(null, '', location.pathname + location.search + (hash || '')); } };
  }

  const click = (root, text) => {
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === text);
    if (!b) throw new Error('Нет кнопки «' + text + '»');
    b.click();
    return b;
  };

  describe('UI: безопасность вывода', () => {
    test('h() вставляет текст, а не разметку', () => {
      const el = h('div', null, '<img src=x onerror="window.__xss=1">');
      expect(el.querySelector('img')).toBe(null);
      expect(el.textContent).toContain('<img');
    });
    test('атрибуты-строки не исполняются как обработчики', () => {
      const el = h('button', { onclick: 'window.__xss=1' }, 'x');
      el.click();
      expect(window.__xss).toBe(undefined);
    });
    test('esc экранирует спецсимволы', () => {
      expect(esc('<a href="x">\'&')).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    });
    test('toast показывает текст как текст и закрывается', () => {
      const t = toast('<b>жирный</b>', { timeout: 0 });
      expect(t.querySelector('b')).toBe(null);
      expect(t.getAttribute('role')).toBe('status');
      t.querySelector('button[aria-label="Хабарламаны жабу"]').click();
      expect(t.isConnected).toBe(false);
    });
    test('ошибки объявляются как alert', () => {
      const t = toast('ошибка', { type: 'error', timeout: 0 });
      expect(t.getAttribute('role')).toBe('alert');
      t.remove();
    });
  });

  describe('UI: компоненты', () => {
    test('сегментированный переключатель отражает выбор через aria-pressed', () => {
      let got = null;
      const s = segmented('Размер', [[7, '7'], [8, '8']], 8, (v) => { got = v; });
      expect(s.querySelector('[aria-pressed="true"]').textContent).toBe('8');
      s.querySelector('[data-v="7"]').click();
      expect(got).toBe(7);
      expect(s.querySelector('[aria-pressed="true"]').textContent).toBe('7');
    });
    test('разбор строки: столько чипов, сколько слогов, и цезура', () => {
      const a = analyzeLine('Тыңдасын бүкіл халайық', { meter: 8 });
      const chips = syllableChips(a);
      expect(chips.querySelectorAll('.s').length).toBe(8);
      expect(chips.querySelectorAll('.ces').length).toBe(1);
      expect(chips.querySelectorAll('.s.r').length).toBe(1);
    });
    test('концы слов учитывают слияние гласных', () => {
      const a = analyzeLine('Бес нәрсеге асық бол', { meter: 6 });
      expect(wordEnds(a)[wordEnds(a).length - 1]).toBe(a.meter.delta + 6);
    });
    test('панель разбора: подсказка про размер и уверенность', () => {
      const el = analysisPanel(analyzeLine('Сөз бастайын, ағайын', { meter: 8 }), { meter: 8 });
      expect(el.textContent).toContain('1 буын қосыңыз');
      expect(el.textContent).toContain('сенімділік');
    });
    test('панель разбора пустой строки — подсказка, а не ошибка', () => {
      expect(analysisPanel(analyzeLine(''), { meter: 8 }).textContent).toContain('Жаза бастаңыз');
    });
    test('временная шкала рисуется с результатом и без', () => {
      const cv = h('canvas', { style: { width: '400px', height: '120px' } });
      document.body.append(cv);
      const sched = schedule(byId('rests'), { bpm: 80, bars: 2, t0: 0 });
      const onsets = sched.events.filter((e) => e.kind !== 'rest').map((e) => ({ time: e.t + 0.01, level: -20 }));
      drawTimeline(cv, { sched, onsets, tol: 0.07 });
      const r = evaluateSession({ events: sched.events, onsets, tol: 0.07, stepDur: sched.stepDur, bpm: 80, stepsPerBar: 8 });
      drawTimeline(cv, { sched, onsets, result: r, now: sched.start + 0.5, tol: 0.07 });
      expect(cv.width).toBeGreaterThan(0);
      cv.remove();
    });
  });

  describe('Сценарии: айтыс', () => {
    test('офлайн: реплика → разбор → ответ из корпуса с пометкой → запись в прогресс', async () => {
      const { app, main, cleanup } = mountApp();
      try {
        const view = main.querySelector('#v-aytys');
        expect(view.hidden).toBe(false);
        const input = view.querySelector('#aytys-input');
        input.value = 'Тыңдасын бүкіл халайық';
        input.dispatchEvent(new Event('input'));
        expect(view.querySelector('.analysis').textContent).toContain('Өлшем сақталған');
        click(view, 'Жіберу');
        const rival = await until(() => view.querySelector('.log .e.corpus'));
        expect(rival.textContent).toContain('офлайн жинақ');
        expect(rival.textContent).toContain('мағынасы ескерілмейді');
        const h0 = app.ctx.progress().history(5)[0];
        expect(h0.type).toBe('aytys');
        expect(h0.skills.meter).toBe(100);
        expect(input.value).toBe('');
      } finally { cleanup(); }
    });

    test('реплика с HTML не превращается в разметку', async () => {
      const { main, cleanup } = mountApp();
      try {
        const view = main.querySelector('#v-aytys');
        const input = view.querySelector('#aytys-input');
        input.value = '<img src=x onerror="window.__xss=1"> ақын';
        click(view, 'Жіберу');
        await until(() => view.querySelectorAll('.log .e').length >= 2);
        expect(view.querySelector('.log img')).toBe(null);
        expect(view.querySelector('.log').textContent).toContain('<img');
        expect(window.__xss).toBe(undefined);
      } finally { cleanup(); }
    });

    test('пустую реплику не отправить', () => {
      const { main, app, cleanup } = mountApp();
      try {
        const view = main.querySelector('#v-aytys');
        click(view, 'Жіберу');
        expect(view.querySelectorAll('.log .e').length).toBe(0);
        expect(app.ctx.progress().history().length).toBe(0);
      } finally { cleanup(); }
    });

    test('ИИ: ответ модели проходит валидатор и помечается моделью; запрос содержит рифму', async () => {
      const api = fakeApi({ ai: true, replies: [{ lines: ['Сенің жырың елге қанық', 'Бұл айтыстың жолы ашық'], gist: 'Соперник хвалит', link: 'ответ' }] });
      const { main, cleanup } = mountApp({ api });
      try {
        const view = main.querySelector('#v-aytys');
        const input = view.querySelector('#aytys-input');
        input.value = 'Сөз бастаймын, ағайын\nТыңдасын бүкіл халайық';
        click(view, 'Жіберу');
        const e = await until(() => view.querySelector('.log .e.ai'));
        expect(e.textContent).toContain('fake-model');
        expect(e.textContent).toContain('Соперник хвалит');
        expect(api.calls.generate[0].rhyme.word).toBe('халайық'); // рифма — к последней строке пользователя
        expect(api.calls.generate[0].history.length).toBe(1);
      } finally { cleanup(); }
    });

    test('ИИ недоступен (ошибка сервера) → честный откат на корпус', async () => {
      const api = fakeApi({ ai: true, fail: new ApiError('upstream', 'сбой модели', 502) });
      const { main, cleanup } = mountApp({ api });
      try {
        const view = main.querySelector('#v-aytys');
        click(view, 'Қарсылас бастасын');
        const e = await until(() => view.querySelector('.log .e.corpus'));
        expect(e.textContent).toContain('ЖИ қолжетімсіз');
      } finally { cleanup(); }
    });

    test('протокол сохраняется и восстанавливается', async () => {
      const { main, app, storage, cleanup } = mountApp();
      try {
        const view = main.querySelector('#v-aytys');
        click(view, 'Қарсылас бастасын');
        await until(() => view.querySelector('.log .e.corpus'));
        const saved = storage.get('aytys.' + app.ctx.profile().id);
        expect(saved.history.length).toBe(1);
        expect(saved.history[0].role).toBe('rival');
      } finally { cleanup(); }
    });
  });

  describe('Сценарии: навигация, обучение, настройки', () => {
    test('главная открывает мастерские и разбор строфы', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('home');
        expect(main.querySelectorAll('.workshop').length).toBe(3);
        app.ctx.go('verse');
        const input = main.querySelector('#poem');
        input.value = 'Ғылым таппай мақтанба\nОрын таппай баптанба';
        input.dispatchEvent(new Event('input'));
        expect(main.querySelectorAll('.verse-result').length).toBe(2);
        expect(main.querySelector('#v-verse [role="status"]').textContent).toContain('Ұйқас');
      } finally { cleanup(); }
    });

    test('переход между экранами: виден один экран, заголовок вкладки меняется', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('progress');
        const visible = [...main.querySelectorAll('section.view')].filter((s) => !s.hidden).map((s) => s.id);
        expect(visible).toEqual(['v-progress']);
        expect(document.title).toContain('Жетістік');
        app.ctx.go('nonexistent');
        expect(main.querySelector('#v-aytys').hidden).toBe(false);
      } finally { cleanup(); }
    });

    test('упражнение «Подбери рифму»: ответ проверяется и пишется в прогресс', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('learn');
        const view = main.querySelector('#v-learn');
        [...view.querySelectorAll('.exgrid button')].find((b) => b.textContent.includes('Ұйқас тап')).click();
        const panel = view.querySelector('#ex-panel');
        expect(panel.hidden).toBe(false);
        const word = panel.querySelector('strong').textContent;
        panel.querySelector('#ex-ans').value = word; // то же слово — не рифма
        click(panel, 'Тексеру');
        expect(panel.querySelector('.result').textContent).toContain('сол сөздің өзі');
        expect(app.ctx.progress().history(1)[0].type).toBe('exercise');
      } finally { cleanup(); }
    });

    test('упражнение «Сколько буын?» принимает верный ответ', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('learn');
        const view = main.querySelector('#v-learn');
        [...view.querySelectorAll('.exgrid button')].find((b) => b.textContent.includes('Неше буын')).click();
        const panel = view.querySelector('#ex-panel');
        const line = panel.querySelector('.ln').textContent;
        panel.querySelector('#ex-ans').value = String(analyzeLine(line).count);
        click(panel, 'Тексеру');
        expect(panel.querySelector('.result').className).toContain('ok');
      } finally { cleanup(); }
    });

    test('задание дня по ритму засчитывается только для своего рисунка и темпа', () => {
      const { app, cleanup } = mountApp();
      try {
        const t = app.ctx.daily().tasks.find((x) => x.kind === 'rhythm');
        app.ctx.report('rhythm', { score: 0.99, ok: true, pattern: t.exercise.pattern === 'quarters' ? 'kuishi' : 'quarters', bpm: 200 });
        expect(app.ctx.daily().done.includes(t.id)).toBe(false);
        app.ctx.report('rhythm', { score: 0.99, ok: true, pattern: t.exercise.pattern, bpm: t.exercise.bpm });
        expect(app.ctx.daily().done.includes(t.id)).toBe(true);
      } finally { cleanup(); }
    });

    test('рекорды прототипа переносятся в прогресс', () => {
      const { app, cleanup } = mountApp({ legacy: { kui_best_0: '77', kui_best_2: '91' } });
      try {
        expect(app.ctx.progress().best('rhythm.konyr')).toBe(77);
        expect(app.ctx.progress().best('rhythm.shabys')).toBe(91);
      } finally { cleanup(); }
    });

    test('тема применяется к документу', () => {
      const { app, cleanup } = mountApp();
      try {
        app.ctx.updateSettings({ theme: 'dark' });
        app.ctx.applyTheme();
        expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
        app.ctx.updateSettings({ theme: 'auto' });
        app.ctx.applyTheme();
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
      } finally { cleanup(); }
    });

    test('настройки: статус ИИ без ключа объясняет, как подключить', async () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('settings');
        const view = main.querySelector('#v-settings');
        await until(() => view.textContent.includes('қосылмаған'));
        expect(view.textContent).toContain('DEEPSEEK_API_KEY');
      } finally { cleanup(); }
    });

    test('домбра: параметры из задания выставляют рисунок и темп', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('dombyra', { pattern: 'konyr', bpm: 44, tol: 0.1 });
        const view = main.querySelector('#v-dombyra');
        expect(view.querySelector('#dom-pattern').value).toBe('konyr');
        expect(view.querySelector('#dom-bpm').value).toBe('44');
        expect(view.querySelector('#dom-tol').value).toBe('0.1');
        expect(view.querySelectorAll('.steps div').length).toBe(6);
      } finally { cleanup(); }
    });

    test('прогресс: пустой профиль показывает подсказки, а не ошибки', () => {
      const { app, main, cleanup } = mountApp();
      try {
        app.ctx.go('progress');
        expect(main.querySelector('#v-progress').textContent).toContain('Әзірге сабақ жоқ');
      } finally { cleanup(); }
    });
  });
} else {
  describe('UI (пропущено в Node.js: нужен DOM)', () => {
    test('запустите web/tests/ в браузере', () => {});
  });
}
