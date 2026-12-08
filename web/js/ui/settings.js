// Экран «Баптау · настройки»: профили, тема, калибровка микрофона, ИИ, синхронизация.

import { h, fill, toast, segmented, busyButton } from './dom.js';
import { estimateLatency, noiseProfile } from '../audio/calibration.js';
import { playClick } from '../audio/synth.js';
import { newSyncKey, isSyncKey, pushProgress, pullProgress } from '../store/sync.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function createSettings(ctx) {
  const root = h('section', { class: 'view', id: 'v-settings', 'aria-labelledby': 'h-settings' });
  const profileBox = h('div');
  const calibBox = h('div');
  const aiBox = h('div');
  const syncBox = h('div');
  root.append(
    h('h2', { id: 'h-settings' }, 'Баптау'),
    h('div', { class: 'grid halves' },
      h('div', { class: 'card' }, h('h3', null, 'Профиль'), profileBox),
      h('div', { class: 'card' }, h('h3', null, 'Микрофонды калибрлеу'), calibBox),
      h('div', { class: 'card' }, h('h3', null, 'ЖИ-қарсылас'), aiBox),
      h('div', { class: 'card' }, h('h3', null, 'Жетістікті тасымалдау'), syncBox)));

  // ---------- Профиль и тема ----------
  function renderProfile() {
    const P = ctx.profiles;
    const a = P.active();
    const name = h('input', { type: 'text', id: 'pf-name', value: a.name, maxlength: 40, autocomplete: 'nickname' });
    fill(profileBox,
      h('div', { class: 'row' }, h('label', { class: 'f', for: 'pf-name' }, 'Есім'), name,
        h('button', { type: 'button', class: 'sm', onclick: () => { try { P.rename(a.id, name.value); ctx.refresh(); toast('Есім сақталды.', { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); } } }, 'Сақтау')),
      P.list().length > 1 ? h('div', { class: 'row' }, h('label', { class: 'f', for: 'pf-switch' }, 'Құрылғыдағы профильдер'),
        h('select', { id: 'pf-switch', onchange: (e) => { P.switch(e.target.value); ctx.refresh(); toast('Профиль ауыстырылды.'); } }, P.list().map((p) => h('option', { value: p.id, selected: p.id === a.id }, p.name)))) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'sm ghost', onclick: () => { const n = prompt('Жаңа профильдің есімі (мысалы, оқушының есімі):'); if (n !== null) { P.create(n); ctx.refresh(); toast('Профиль құрылды.', { type: 'success' }); } } }, 'Жаңа профиль'),
        P.list().length > 1 ? h('button', { type: 'button', class: 'sm ghost', onclick: () => { if (confirm(`«${a.name}» профилін және оның осы құрылғыдағы барлық жетістігін жою керек пе? Бұл әрекетті қайтару мүмкін емес.`)) { P.remove(a.id); ctx.refresh(); toast('Профиль жойылды.'); } } }, 'Профильді жою') : null),
      h('p', { class: 'small' }, 'Профильдер жергілікті (құпиясөзсіз): бір құрылғыда бірнеше оқушы жаттықса ыңғайлы. ',
        ctx.storage.persistent ? 'Деректер осы браузерде сақталады.' : 'Браузер жергілікті жадқа тыйым салған: бетті жапқанда жетістік жоғалады.'),
      h('div', { class: 'row' }, h('span', { class: 'f' }, 'Көрініс'),
        segmented('Безендіру режимі', [['auto', 'Жүйе бойынша'], ['light', 'Ашық'], ['dark', 'Қараңғы']], ctx.settings().theme, (v) => { ctx.updateSettings({ theme: v }); ctx.applyTheme(); })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'sm ghost', onclick: exportFile }, 'Жетістікті жүктеп алу (JSON)'),
        h('label', { class: 'sm', style: { cursor: 'pointer' } }, h('span', { class: 'pill' }, 'Файлдан жүктеу'),
          h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', onchange: importFile }))));
  }

  function exportFile() {
    const data = { app: 'kui', v: 2, exportedAt: new Date().toISOString(), profile: { name: ctx.profile().name, settings: ctx.settings() }, progress: ctx.progress().export() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    const a = h('a', { href: url, download: `kui-progress-${ctx.profile().name}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function importFile(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 2_000_000) { toast('Файл тым үлкен.', { type: 'error' }); return; }
    try {
      const data = JSON.parse(await f.text());
      if (!confirm('Ағымдағы профильдің жетістігін файлдағы деректермен алмастыру керек пе?')) return;
      ctx.progress().import(data.progress || data);
      ctx.refresh();
      toast('Жетістік жүктелді.', { type: 'success' });
    } catch (err) { toast('Файлды оқу мүмкін болмады: ' + err.message, { type: 'error' }); }
  }

  // ---------- Калибровка ----------
  function renderCalib() {
    const s = ctx.settings();
    const info = ctx.engine.ctx ? ctx.engine.latencyInfo() : null;
    const out = h('div', { 'aria-live': 'polite', class: 'small' });
    const level = h('i');
    const noiseBtn = h('button', { type: 'button', class: 'sm', onclick: () => noise(noiseBtn, out, level) }, '1. Шуды өлшеу (2 с тыныштық)');
    const loopBtn = h('button', { type: 'button', class: 'sm', onclick: () => loopback(loopBtn, out, level) }, '2. Кідірісті өлшеу (динамик)');
    const manual = h('input', { type: 'number', id: 'lat-ms', min: 0, max: 500, step: 1, style: { width: '8ch' }, value: s.latency ? Math.round(s.latency.value * 1000) : '' });
    const gate = h('input', { type: 'range', id: 'gate', min: -75, max: -20, step: 1, value: s.gateDb, oninput: () => { gateOut.textContent = gate.value + ' дБ'; }, onchange: () => ctx.updateSettings({ gateDb: +gate.value }) });
    const gateOut = h('output', { for: 'gate' }, s.gateDb + ' дБ');
    fill(calibBox,
      h('p', { class: 'small' }, 'Әр микрофон мен дыбыс шығару тәсілі үшін бір рет жасалады. Алдымен шу: 2 секунд үндемеңіз. Содан кейін кідіріс: құлаққапты шешіп, микрофонды динамикке жақындатыңыз — Küi 8 дыбыс ойнап, оларды өзі естиді.'),
      h('div', { class: 'row' }, noiseBtn, loopBtn),
      h('div', { class: 'meter', title: 'Микрофон деңгейі' }, level),
      out,
      h('div', { class: 'row' }, h('label', { class: 'f', for: 'gate' }, 'Сезімталдық шегі'), gate, gateOut),
      h('div', { class: 'row' }, h('label', { class: 'f', for: 'lat-ms' }, 'Кідіріс қолмен, мс'), manual,
        h('button', { type: 'button', class: 'sm ghost', onclick: () => {
          const v = +manual.value;
          if (!(v >= 0 && v <= 500)) { toast('0-ден 500-ге дейінгі сан енгізіңіз.', { type: 'error' }); return; }
          ctx.updateSettings({ latency: { value: v / 1000, method: 'manual', at: Date.now() } }); toast('Кідіріс сақталды.', { type: 'success' }); renderCalib();
        } }, 'Сақтау'),
        s.latency ? h('button', { type: 'button', class: 'sm ghost', onclick: () => { ctx.updateSettings({ latency: null }); renderCalib(); } }, 'Тазарту') : null),
      h('table', { class: 'kv' },
        h('tr', null, h('td', null, 'Сақталған кідіріс'), h('td', null, s.latency ? `${Math.round(s.latency.value * 1000)} мс (${s.latency.method === 'loopback' ? 'динамик арқылы' : 'қолмен'}${s.latency.device ? ', ' + s.latency.device : ''})` : 'жоқ')),
        info ? h('tr', null, h('td', null, 'Браузер мәліметі'), h('td', null, `шығару ${Math.round((info.base + info.output) * 1000)} мс${info.input !== null ? `, енгізу ${Math.round(info.input * 1000)} мс` : ''}, ${info.sampleRate} Гц`)) : null),
      h('p', { class: 'small' }, 'Bluetooth құлаққаптар 150–300 мс тұрақсыз кідіріс қосады: ырғақ үшін сымды құлаққап жақсы.'));
  }

  async function withMic(btn, label, level, fn) {
    const busy = busyButton(btn);
    busy(true, label);
    try {
      await ctx.engine.startDetector({ gateDb: -70 }, (m) => { if (m.type === 'level') level.style.width = Math.min(100, Math.sqrt(m.rms) * 220) + '%'; fn.onMessage && fn.onMessage(m); });
      return await fn();
    } catch (e) {
      toast(e.message, { type: 'error', timeout: 9000 });
      return null;
    } finally {
      ctx.engine.stopMic();
      level.style.width = '0';
      busy(false);
    }
  }

  async function noise(btn, out, level) {
    const run = async () => {
      const rec = await ctx.engine.record(2);
      return noiseProfile(rec.samples, rec.sampleRate);
    };
    const prof = await withMic(btn, 'Тыныштық…', level, run);
    if (!prof) return;
    ctx.updateSettings({ gateDb: Math.round(prof.gateDb) });
    out.textContent = `Шу ${Math.round(prof.floorDb)} дБ → шек ${Math.round(prof.gateDb)} дБ.${prof.floorDb > -40 ? ' Айналада шулы: соққылар шуда жоғалуы мүмкін.' : ''}`;
    toast('Микрофон шегі жаңартылды.', { type: 'success' });
    setTimeout(renderCalib, 1500);
  }

  async function loopback(btn, out, level) {
    const onsets = [];
    const run = async () => {
      const c = ctx.engine.context();
      const t0 = c.currentTime + 0.6;
      const clicks = Array.from({ length: 8 }, (_, i) => t0 + i * 0.5);
      clicks.forEach((t) => playClick(c, t, true));
      await wait((clicks[7] - c.currentTime + 0.8) * 1000);
      return estimateLatency(clicks, onsets);
    };
    run.onMessage = (m) => { if (m.type === 'onset') onsets.push(m); };
    const res = await withMic(btn, 'Дыбыстарды тыңдап тұрмын…', level, run);
    if (!res) return;
    if (!res.ok) { out.textContent = res.reason; toast(res.reason, { type: 'error', timeout: 9000 }); return; }
    const device = ctx.engine.latencyInfo().device;
    ctx.updateSettings({ latency: { value: res.latency, method: 'loopback', at: Date.now(), device } });
    out.textContent = `Кідіріс ${Math.round(res.latency * 1000)} мс (шашырау ±${Math.round(res.spread * 1000)} мс, табылған дыбыс ${res.matched}/8).`;
    toast('Кідіріс өлшеніп, сақталды.', { type: 'success' });
    setTimeout(renderCalib, 2500);
  }

  // ---------- ИИ ----------
  async function renderAI() {
    fill(aiBox, h('p', { class: 'small' }, h('span', { class: 'spinner' }), 'Сервер тексерілуде…'));
    const health = await ctx.api.health({ force: true });
    const ai = health.ai || {};
    const judge = h('input', { type: 'checkbox', checked: ctx.settings().useJudge, onchange: (e) => ctx.updateSettings({ useJudge: e.target.checked }) });
    fill(aiBox,
      h('table', { class: 'kv' },
        h('tr', null, h('td', null, 'Сервер Küi'), h('td', null, health.offline ? 'қолжетімсіз' : 'жұмыс істеп тұр')),
        h('tr', null, h('td', null, 'ЖИ'), h('td', null, ai.available ? `${ai.provider} · ${ai.model}` : `қосылмаған${ai.detail ? ` (${ai.detail})` : ''}`)),
        h('tr', null, h('td', null, 'Синхрондау'), h('td', null, health.sync ? 'қолжетімді' : 'қолжетімсіз'))),
      h('label', { class: 'f', style: { marginTop: '10px' } }, judge, 'Жауаптардың мағынасын ЖИ-төрешімен тексеру (қосымша сұрау)'),
      h('p', { class: 'small' }, ai.available
        ? 'Қарсылас жауапты серверде шығарады, содан кейін тексергіш тілді, буынды, ұйқасты, байланысты және қайталауды тексереді; қате болса, жауап қайта жазылады (3 әрекетке дейін).'
        : 'API кілті болмаса, қарсылас жолдарды офлайн жинақтан өлшемі мен ұйқасы бойынша алады — бұл хаттамада ашық белгіленеді. DeepSeek қосу үшін сервердегі .env файлында DEEPSEEK_API_KEY мәнін көрсетіңіз (README қараңыз). Кілт ешқашан браузерге берілмейді.'),
      h('button', { type: 'button', class: 'sm ghost', onclick: renderAI }, 'Қайта тексеру'));
  }

  // ---------- Синхронизация ----------
  function renderSync() {
    const prof = ctx.profile();
    const keyIn = h('input', { type: 'text', id: 'sync-key', value: prof.syncKey || '', autocomplete: 'off', spellcheck: false, style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '13px' } });
    const pushBtn = h('button', { type: 'button', class: 'sm', onclick: async () => {
      const k = keyIn.value.trim();
      if (!isSyncKey(k)) { toast('Кілт 32–128 таңбадан тұруы керек (латын әріптері, сандар, - және _).', { type: 'error' }); return; }
      const busy = busyButton(pushBtn); busy(true, 'Жіберілуде…');
      try { ctx.profiles.setSyncKey(k); await pushProgress(ctx.api, k, ctx.progress(), ctx.profile()); toast('Жетістік серверде сақталды.', { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); } finally { busy(false); }
    } }, 'Серверге жіберу');
    const pullBtn = h('button', { type: 'button', class: 'sm ghost', onclick: async () => {
      const k = keyIn.value.trim();
      if (!isSyncKey(k)) { toast('Басқа құрылғыдағы кілтті қойыңыз.', { type: 'error' }); return; }
      if (!confirm('Осы профильдің жетістігін сервердегі деректермен алмастыру керек пе?')) return;
      const busy = busyButton(pullBtn); busy(true, 'Жүктелуде…');
      try { const r = await pullProgress(ctx.api, k, ctx.progress()); ctx.profiles.setSyncKey(k); ctx.refresh(); toast(`Жетістік жүктелді (сақталған уақыты: ${new Date(r.savedAt * 1000).toLocaleString('kk-KZ')}).`, { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); } finally { busy(false); }
    } }, 'Серверден жүктеу');
    fill(syncBox,
      h('p', { class: 'small' }, 'Кілт — Küi серверіндегі жетістігіңіздің құпиясөзі: оны білетін адам деректерді оқып, қайта жаза алады. Оны құпиясөз сияқты сақтаңыз.'),
      h('label', { class: 'sr-only', for: 'sync-key' }, 'Синхрондау кілті'), keyIn,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'sm ghost', onclick: () => { keyIn.value = newSyncKey(); ctx.profiles.setSyncKey(keyIn.value); toast('Жаңа кілт жасалды. Оны сақтап қойыңыз.'); } }, 'Кілт жасау'),
        h('button', { type: 'button', class: 'sm ghost', onclick: async () => { try { await navigator.clipboard.writeText(keyIn.value); toast('Кілт көшірілді.'); } catch { keyIn.select(); toast('Кілтті қолмен көшіріңіз (Ctrl+C).'); } } }, 'Көшіру'),
        pushBtn, pullBtn),
      h('p', { class: 'small' }, 'Küi өз сервері арқылы іске қосылғанда ғана жұмыс істейді (start.bat / start.sh).'));
  }

  return {
    id: 'settings', title: 'Баптау', root,
    show() { renderProfile(); renderCalib(); renderAI(); renderSync(); },
    hide() { if (ctx.engine.stream) ctx.engine.stopMic(); },
  };
}
