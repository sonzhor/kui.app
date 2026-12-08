// Küi: сборка приложения. Здесь только «проводка»: хранилище, профиль, API,
// маршрутизация между экранами. Логика — в модулях lang/, ai/, audio/, rhythm/, learn/, store/.

import { $, toast } from './ui/dom.js';
import { Storage } from './store/storage.js';
import { Profiles } from './store/profiles.js';
import { Progress, LEVELS, dayKey } from './store/progress.js';
import { KuiApi } from './ai/api.js';
import { Rival } from './ai/rival.js';
import { engine } from './audio/engine.js';
import { dailyTasks, applyResult } from './learn/daily.js';
import { createHome } from './ui/home.js';
import { createPoetry } from './ui/poetry.js';
import { createAytys } from './ui/aytys.js';
import { createDombyra } from './ui/dombyra.js';
import { createLearn } from './ui/learn.js';
import { createProgress } from './ui/progress.js';
import { createSettings } from './ui/settings.js';

export function createApp({ storage = new Storage(), api = new KuiApi(), now = () => Date.now() } = {}) {
  const profiles = new Profiles(storage, now);
  let progressCache = null;

  const ctx = {
    storage, profiles, api, engine, now,
    profile: () => profiles.active(),
    settings: () => profiles.settings(),
    updateSettings: (patch) => profiles.updateSettings(patch),
    progress() {
      const id = profiles.active().id;
      if (!progressCache || progressCache.id !== id) progressCache = { id, p: new Progress(storage, id, now) };
      return progressCache.p;
    },
    rival: () => new Rival({ api, useJudge: ctx.settings().useJudge }),
    /** Уровень сложности: выбранный вручную или вычисленный по прогрессу. */
    level() {
      const o = ctx.settings().levelOverride;
      return LEVELS.find((l) => l.id === o) || ctx.progress().level();
    },
    daily() {
      const day = dayKey(now());
      const tasks = dailyTasks({ profileId: ctx.profile().id, level: ctx.level().id, now: now() });
      const counters = storage.get(`daily.${ctx.profile().id}.${day}`, {});
      return { day, tasks, counters, done: ctx.progress().dailyDone(day) };
    },
    /** Результат упражнения/занятия → задания дня. */
    report(kind, result) {
      const { day, tasks, counters, done } = ctx.daily();
      for (const t of tasks) {
        if (done.includes(t.id)) continue;
        if (t.kind !== kind) continue;
        if (t.kind === 'rhythm' && (result.pattern !== t.exercise.pattern || result.bpm < t.exercise.bpm)) continue;
        if (applyResult(t, counters, result)) {
          ctx.progress().markDaily(day, t.id);
          updateHeader();
          toast(`Күнделікті тапсырма орындалды: ${t.title}`, { type: 'success' });
        }
      }
      storage.set(`daily.${ctx.profile().id}.${day}`, counters);
    },
    applyTheme() {
      const t = ctx.settings().theme;
      if (t === 'auto') document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', t);
    },
    go: (view, params) => router.go(view, params),
    refresh() { progressCache = null; ctx.applyTheme(); updateHeader(); router.rerender(); },
  };

  // Перенос рекордов прототипа (kui_best_*) в прогресс нового профиля.
  const legacy = storage.migrateLegacy();
  if (legacy.length) {
    const p = ctx.progress();
    legacy.forEach((l) => { if (!(p.state.best['rhythm.' + l.pattern] >= l.best)) p.state.best['rhythm.' + l.pattern] = l.best; });
    p.save();
  }
  storage.onChange((e) => { if (e.type === 'error') toast('Деректерді сақтау мүмкін болмады: браузер жады толы немесе тыйым салынған.', { type: 'error' }); });

  const views = [createHome(ctx), createPoetry(ctx), createAytys(ctx), createDombyra(ctx), createLearn(ctx), createProgress(ctx), createSettings(ctx)];
  const sections = views.filter(v => v.id !== 'home').map(v => v.root);
  const about = $('#v-about');
  if (about) sections.push(about);
  // Три шага «как пользоваться» под заголовком мастерской: школьник понимает экран с первого раза.
  const HOWTO = {
    'v-verse': ['Өлшемді таңда: 7, 8 немесе 11 буын', 'Өлең жолдарын жаз', 'Буын мен ұйқасты оң жақтан көр'],
    'v-aytys': ['Буын санын таңда', 'Жолдарыңды жазып, «Жіберу» бас', 'Қарсыластың жауабын оқып, сөзді жалғастыр'],
    'v-dombyra': ['Ырғақ пен қарқынды таңда', '«Үлгіні тыңдау» арқылы есту', '«Микрофонмен ойнау» басып, домбыраны тарт'],
    'v-learn': ['Бүгінгі тапсырманы таңда', '«Бастау» бас', 'Ұпай жинап, деңгейіңді көтер'],
  };
  for (const section of sections) {
    const heading = section.querySelector('h2');
    const intro = section.querySelector('.lead');
    const header = document.createElement('header');
    header.className = 'view-head';
    heading.before(header);
    header.append(heading);
    if (intro) header.append(intro);
    const steps = HOWTO[section.id];
    if (steps) {
      const ol = document.createElement('ol');
      ol.className = 'howto';
      ol.setAttribute('aria-label', 'Қалай ойнаймыз');
      steps.forEach((text) => { const li = document.createElement('li'); li.textContent = text; ol.append(li); });
      header.after(ol);
    }
  }
  const router = createRouter(views, ctx, updateHeader);

  function updateHeader() {
    const el = $('#profile-pill');
    const avatar = $('#profile-initial');
    if (avatar) avatar.textContent = ctx.profile().name.slice(0, 1);
    const p = ctx.progress();
    if ($('#xp')) $('#xp').textContent = (p.skills().reduce((sum, skill) => sum + skill.xp, 0) + p.dailyXP()) + ' XP';
    if ($('#streak')) $('#streak').textContent = p.stats().streak;
    if ($('#level-tag')) $('#level-tag').textContent = 'LVL ' + (1 + LEVELS.findIndex(l => l.id === ctx.level().id));
    if (el) el.textContent = `${ctx.profile().name} · ${ctx.level().name}`;
  }

  return { ctx, views, router, updateHeader };
}

/** Маршруты по хэшу: #aytys, #dombyra, #learn, #progress, #settings, #about. */
function createRouter(views, ctx, updateHeader) {
  const main = $('#main');
  const byId = Object.fromEntries(views.map((v) => [v.id, v]));
  const mounted = new Set();
  let current = null;
  let pendingParams = null;

  function show(id) {
    updateHeader();
    const about = $('#v-about');
    if (!byId[id] && id !== 'about') id = 'aytys';
    if (current && byId[current] && byId[current].hide) byId[current].hide();
    for (const v of views) {
      if (v.id === id && !mounted.has(id)) { main.append(v.root); mounted.add(id); }
      v.root.hidden = v.id !== id;
    }
    if (about) about.hidden = id !== 'about';
    current = id;
    document.querySelectorAll('nav.tabs a[data-view], .mobile-links a[data-view]').forEach((a) => {
      if (a.dataset.view === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const v = byId[id];
    const params = pendingParams;
    pendingParams = null;
    if (v && v.show) v.show(params);
    if (current !== id) return;
    const title = v ? v.title : 'Анықтама';
    const crumb = $('#current-screen');
    if (crumb) crumb.textContent = title;
    document.title = `Küi · ${title}`;
  }

  window.addEventListener('hashchange', () => {
    if (!main.isConnected || location.hash === '#main') return;
    show(location.hash.slice(1) || 'home');
    focusHeading();
  });

  function focusHeading() {
    const heading = document.getElementById('h-' + current);
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    window.scrollTo({ top: 0 });
  }
  return {
    go(id, params) {
      pendingParams = params || null;
      if (location.hash.slice(1) !== id) history.pushState(null, '', '#' + id);
      show(id);
      if (current === id) focusHeading();
    },
    start() { const b = $('#boot'); if (b) b.remove(); show(location.hash.slice(1) || 'home'); },
    rerender() { show(current || 'home'); },
    get current() { return current; },
  };
}

// Автозапуск в браузере (тесты импортируют createApp напрямую).
if (typeof document !== 'undefined' && document.getElementById('main') && !globalThis.__KUI_NO_AUTOSTART__) {
  try {
    const app = createApp();
    app.ctx.applyTheme();
    app.updateHeader();
    const menu = $('#menu-toggle');
    function setMenu(open) {
      menu.setAttribute('aria-expanded', String(open));
      $('#site-rail').classList.toggle('open', open);
    }
    menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') === 'false'));
    $('#site-rail').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
        setMenu(false); menu.focus();
      }
    });
    const date = new Date();
    $('#today').dateTime = date.toLocaleDateString('sv-SE');
    $('#today').textContent = date.getDate() + ' ' + ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'][date.getMonth()];
    app.router.start();
    $('#theme-toggle').addEventListener('click', () => {
      // Кнопка просто переключает ашық ↔ қараңғы; «жүйе бойынша» остаётся в «Баптау».
      const cur = document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = cur === 'dark' ? 'light' : 'dark';
      app.ctx.updateSettings({ theme: next });
      app.ctx.applyTheme();
      toast(`Көрініс: ${next === 'dark' ? 'қараңғы' : 'ашық'}.`, { timeout: 2000 });
    });
    if (location.protocol === 'file:') toast('Küi файл ретінде ашылған: бұлай модульдер мен микрофон жұмыс істемейді. start.bat / start.sh іске қосып, http://localhost:5173 ашыңыз.', { type: 'error', timeout: 0 });
    globalThis.__KUI_APP__ = app;
  } catch (e) {
    const m = document.getElementById('main');
    m.textContent = 'Küi іске қосылмады: ' + e.message;
    console.error(e);
  }
}
