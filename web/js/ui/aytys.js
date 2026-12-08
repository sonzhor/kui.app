// Экран «Айтыс»: живой разбор строки, проверка реплики, ход соперника.

import { h, fill, clear, segmented, busyButton, toast } from './dom.js';
import { analysisPanel } from './verse.js';
import { analyzeLine } from '../lang/analyze.js';
import { METERS } from '../lang/meter.js';
import { validateReply } from '../ai/validator.js';
import { speechPace } from '../audio/pace.js';

const CHECK_NAMES = { language: 'Тіл', meter: 'Өлшем', rhyme: 'Ұйқас', coherence: 'Мағына', repetition: 'Қайталау' };
const MAX_HISTORY = 60;

/** Бейджи проверок валидатора. */
export function checkBadges(v) {
  if (!v || !v.checks || !v.checks.length) return null;
  return h('div', { class: 'checks' }, v.checks.map((c) => {
    let cls = c.ok ? 'ok' : 'bad', note = c.ok ? '✓' : '✗';
    if (c.id === 'coherence' && c.status === 'unknown') { cls = 'na'; note = 'тексерілмеді'; }
    if (c.id === 'coherence' && c.status === 'lexical') { cls = 'na'; note = 'сөз бойынша'; }
    if (c.id === 'coherence' && c.status === 'n/a') { cls = 'na'; note = '—'; }
    if (c.id === 'rhyme' && c.status === 'n/a') { cls = 'na'; note = '—'; }
    return h('span', { class: 'check ' + cls, title: c.problems && c.problems.length ? c.problems.map((p) => p.kk).join('; ') : null }, `${CHECK_NAMES[c.id] || c.id}: ${note}`);
  }));
}

export function createAytys(ctx) {
  const root = h('section', { class: 'view', id: 'v-aytys', 'aria-labelledby': 'h-aytys' });
  const key = () => 'aytys.' + ctx.profile().id;
  // История, сохранённая до перевода, содержит русские пометки: её не показываем.
  const load = () => { const s = ctx.storage.get(key(), null); return s && s.lang === 'kk' ? s : { lang: 'kk', history: [] }; };
  let state = load();
  let busy = false;

  const pill = h('span', { class: 'pill', role: 'status' }, 'ЖИ тексерілуде…');
  const meterSeg = segmented('Жол өлшемі', Object.values(METERS).map((m) => [m.size, `${m.size} буын`]), ctx.settings().meter, (v) => { ctx.updateSettings({ meter: v }); live(); });
  const linesSeg = segmented('Репликадағы жол саны', [[2, '2 жол'], [4, '4 жол']], ctx.settings().lines, (v) => { ctx.updateSettings({ lines: v }); live(); });
  const meterHint = h('p', { class: 'small' });

  const input = h('textarea', {
    class: 'verse', id: 'aytys-input', rows: 2, maxlength: 1200, spellcheck: false, autocomplete: 'off',
    'aria-describedby': 'aytys-help', placeholder: 'Сөз бастайын, ағайын…',
  });
  const helpLine = h('p', { class: 'small', id: 'aytys-help' }, 'Әр жолды жаңа жолдан жазыңыз. ', h('kbd', null, 'Ctrl'), '+', h('kbd', null, 'Enter'), ' — жіберу.');
  const liveBox = h('div', { 'aria-live': 'polite' });
  const sendBtn = h('button', { type: 'button', class: 'p', onclick: () => send() }, 'Жіберу');
  const openBtn = h('button', { type: 'button', class: 'ghost', onclick: () => rivalTurn({ opening: true }) }, 'Қарсылас бастасын');
  const resetBtn = h('button', { type: 'button', class: 'ghost', onclick: reset }, 'Жаңа айтыс');
  const sendBusy = busyButton(sendBtn);
  const status = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
  const log = h('div', { class: 'log', role: 'log', 'aria-label': 'Айтыс хаттамасы', tabindex: '0' });

  // Голосовой ввод: Web Speech API (если есть). В Chrome звук распознаётся на серверах Google.
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let rec = null;
  const voiceBtn = SR ? h('button', { type: 'button', class: 'ghost', 'aria-pressed': 'false', onclick: toggleVoice }, 'Дауыспен') : null;
  const voiceNote = SR
    ? h('p', { class: 'note' }, 'Дауыспен енгізу браузердің сөйлеуді тану қызметін пайдаланады (kk-KZ). Chrome мен Edge-де дыбыс Google/Microsoft серверлеріне жіберіледі; қазақ тілі барлық жерде қолдау таппайды, мәтінді тексеріңіз.')
    : h('p', { class: 'note' }, 'Бұл браузер сөйлеуді тануды қолдамайды: жолды пернетақтамен енгізіңіз.');

  const paceEl = h('p', { class: 'small', 'aria-live': 'off', hidden: true });
  let levels = [];
  async function startPace() {
    levels = [];
    paceEl.hidden = false;
    paceEl.textContent = 'Сөйлей бастағанда сөз қарқыны көрінеді.';
    try {
      await ctx.engine.startDetector({ gateDb: -70, meterSec: 0.02 }, (m) => {
        if (m.type !== 'level') return;
        levels.push({ t: m.time, v: m.rms });
        if (levels.length > 400) levels.splice(0, levels.length - 400);
        const p = speechPace(levels);
        if (p) paceEl.textContent = `Қарқын ≈ ${p.rate.toFixed(1).replace('.', ',')} буын/с · 0,3 с-тан ұзақ кідіріс: ${p.pauses} (дауыс қаттылығы бойынша шамамен бағалау).`;
      });
    } catch { paceEl.textContent = 'Сөз қарқыны қолжетімсіз: микрофон қосылмады.'; }
  }
  function stopPace() { ctx.engine.stopMic(); }

  input.addEventListener('input', live);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });

  root.append(
    h('h2', { id: 'h-aytys' }, 'Айтыс'),
    h('p', { class: 'lead' }, 'Сөз сайысы: қарсыласқа оның соңғы жолымен ұйқастырып, өлшемін сақтап жауап беріңіз. Küi буынды санап, цезура мен ұйқасты табады, ал қарсылас сізге жауап қайтарады.'),
    h('div', { class: 'grid two' },
      h('div', { class: 'card' },
        h('div', { class: 'row' }, meterSeg, linesSeg, h('span', { style: { flex: 1 } }), pill),
        meterHint,
        h('label', { for: 'aytys-input', class: 'sr-only' }, 'Сіздің репликаңыз'),
        input, helpLine,
        h('div', { class: 'row' }, sendBtn, voiceBtn, openBtn, resetBtn),
        status, paceEl, liveBox, voiceNote),
      h('div', { class: 'card flat' }, h('h3', null, 'Хаттама'), log)));

  function toggleVoice() {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'kk-KZ';
    rec.interimResults = true;
    rec.continuous = false;
    const base = input.value ? input.value.replace(/\s*$/, '\n') : '';
    voiceBtn.setAttribute('aria-pressed', 'true');
    voiceBtn.textContent = 'Тыңдап тұрмын… (тоқтату)';
    rec.onresult = (e) => {
      const text = [...e.results].map((r) => r[0].transcript).join(' ');
      input.value = base + text;
      live();
    };
    rec.onerror = (e) => {
      const msg = e.error === 'not-allowed' ? 'Микрофонға рұқсат жоқ.' : e.error === 'language-not-supported' ? 'Браузер қазақша сөйлеуді танымайды.' : e.error === 'network' ? 'Сөйлеуді тану үшін интернет керек.' : e.error === 'no-speech' ? 'Сөз естілмеді.' : 'Тану қатесі: ' + e.error;
      toast(msg, { type: 'error' });
    };
    rec.onend = () => { stopPace(); rec = null; voiceBtn.setAttribute('aria-pressed', 'false'); voiceBtn.textContent = 'Дауыспен'; };
    startPace();
    try { rec.start(); } catch (e) { stopPace(); toast('Тануды бастау мүмкін болмады: ' + e.message, { type: 'error' }); rec = null; }
  }

  const lastRivalLine = () => {
    const r = [...state.history].reverse().find((x) => x.role === 'rival');
    if (!r) return null;
    const ls = r.text.split('\n');
    return ls[ls.length - 1];
  };
  const userLines = () => input.value.split('\n').map((l) => l.trim()).filter(Boolean);

  function live() {
    const meter = ctx.settings().meter;
    meterHint.textContent = `${METERS[meter].label}. Цезура: ${METERS[meter].patterns.map((p) => p.join('+')).join(' немесе ')}.`;
    const lines = userLines();
    const target = lastRivalLine();
    const against = target ? analyzeLine(target) : null;
    if (!lines.length) { fill(liveBox, analysisPanel(analyzeLine(''), { meter })); return; }
    const cur = lines[lines.length - 1];
    const prevOwn = lines.length > 1 ? analyzeLine(lines[lines.length - 2]) : null;
    fill(liveBox,
      lines.length > 1 ? h('p', { class: 'small' }, `${ctx.settings().lines} жолдың ${lines.length}-жолы`) : null,
      analysisPanel(analyzeLine(cur, { meter }), { meter, against: against || prevOwn, againstLabel: against ? 'қарсыластың соңғы жолымен' : 'алдыңғы жолмен' }));
  }

  function save() {
    state.history = state.history.slice(-MAX_HISTORY);
    ctx.storage.set(key(), state);
  }

  function entryView(e) {
    const isRival = e.role === 'rival';
    const src = e.source === 'ai' ? `ЖИ · ${e.model || ''}` : e.source === 'corpus' ? 'офлайн жинақ' : '';
    return h('article', { class: 'e ' + (isRival ? (e.source === 'ai' ? 'ai' : 'corpus') : 'me') },
      h('div', { class: 'who' }, isRival ? 'Қарсылас' : 'Сіз', src ? h('span', { class: 'pill' }, src) : null,
        e.validation ? h('span', null, `баға ${Math.round(e.validation.score * 100)}`) : null),
      e.text.split('\n').map((l) => h('p', { class: 'ln', lang: 'kk' }, l)),
      e.gist ? h('p', { class: 'gist' }, e.gist) : null,
      checkBadges(e.validation),
      e.notice ? h('p', { class: 'note' + (e.degraded ? ' warn' : '') }, e.notice) : null,
      e.validation && e.validation.problems && e.validation.problems.length
        ? h('details', { class: 'more' }, h('summary', null, 'Не дұрыс емес'), h('ul', { class: 'issues' }, e.validation.problems.map((p) => h('li', null, p.kk))))
        : null);
  }

  function renderLog() {
    clear(log);
    if (!state.history.length) { log.append(h('p', { class: 'empty' }, 'Айтыс әлі басталған жоқ. Алғашқы репликаны жазыңыз немесе сөзді қарсыласқа беріңіз.')); return; }
    [...state.history].reverse().forEach((e) => log.append(entryView(e)));
  }

  function setBusy(on, text) {
    busy = on;
    sendBusy(on, on ? text : undefined);
    openBtn.disabled = on;
    resetBtn.disabled = on;
    input.setAttribute('aria-busy', String(on));
  }

  async function send() {
    if (busy) return;
    const lines = userLines();
    if (!lines.length) { toast('Реплика жазыңыз.'); input.focus(); return; }
    const { meter, lines: need } = ctx.settings();
    const target = lastRivalLine();
    const v = validateReply({ lines, meter, targetLine: target, history: state.history.map(({ role, text }) => ({ role, text })) });
    const meterCheck = v.checks.find((c) => c.id === 'meter');
    const rhymeCheck = v.checks.find((c) => c.id === 'rhyme');
    const deltas = v.analyses.map((a) => a.meter.delta).filter((d) => typeof d === 'number');
    const notice = lines.length !== need ? `Репликада ${lines.length} жол, ал ${need} жол деп келісілген.` : '';
    state.history.push({ role: 'user', text: lines.join('\n'), validation: slim(v), notice });
    save();
    ctx.progress().record({
      type: 'aytys', title: `Айтыс: «${lines[0].slice(0, 40)}»`,
      skills: { meter: meterCheck ? meterCheck.score : 0, ...(target && rhymeCheck ? { rhyme: rhymeCheck.score } : {}), improv: v.score },
      detail: { meterDelta: deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0, score: v.score },
    });
    ctx.report('aytys', { score: v.score, ok: v.ok });
    input.value = '';
    live();
    renderLog();
    await rivalTurn({ opening: false });
  }

  async function rivalTurn({ opening }) {
    if (busy) return;
    const { meter, lines } = ctx.settings();
    setBusy(true, 'Қарсылас ойланып жатыр…');
    try {
      const res = await ctx.rival().reply({
        history: state.history.map(({ role, text }) => ({ role, text })), meter, lines, level: ctx.level().id, opening,
        onProgress: ({ attempt, phase }) => { status.textContent = phase === 'judge' ? `${attempt}-әрекет: ЖИ-төреші мағынасын тексеріп жатыр…` : `${attempt}-әрекет: қарсылас өлең шығарып жатыр…`; },
      });
      if (!res.lines.length) {
        toast(res.notice || 'Қарсылас жауап таппады.', { type: 'error' });
      } else {
        state.history.push({ role: 'rival', text: res.lines.join('\n'), source: res.source, model: res.model, gist: res.gist, validation: slim(res.validation), notice: res.notice, degraded: res.degraded });
        save();
      }
    } catch (e) {
      toast('Қарсылас жауап бермеді: ' + e.message, { type: 'error', action: { label: 'Қайталау', run: () => rivalTurn({ opening }) } });
    } finally {
      status.textContent = '';
      setBusy(false);
      renderLog();
      live();
      updatePill();
    }
  }

  function reset() {
    if (state.history.length && !confirm('Жаңа айтыс бастау керек пе? Қазіргі хаттама өшіріледі (жетістік сақталады).')) return;
    state = { history: [] };
    save();
    renderLog();
    live();
    input.focus();
  }

  async function updatePill() {
    const m = await ctx.rival().mode();
    pill.className = 'pill ' + (m.mode === 'ai' ? 'ok' : 'warn');
    pill.textContent = m.mode === 'ai' ? `ЖИ-қарсылас: ${m.model}` : 'Офлайн қарсылас';
    pill.title = m.mode === 'ai' ? 'Жауапты сервердегі тіл моделі жазады, ал тексергіш тексереді' : `ЖИ қосылмаған (${m.detail || 'API кілті жоқ'}). Жауаптар өлең жинағынан өлшемі мен ұйқасы бойынша алынады.`;
  }

  return {
    id: 'aytys', title: 'Айтыс', root,
    show() {
      state = load();
      meterSeg.set(ctx.settings().meter);
      linesSeg.set(ctx.settings().lines);
      renderLog();
      live();
      updatePill();
    },
    hide() { if (rec) rec.stop(); },
  };
}

/** Храним в протоколе только то, что нужно для показа (без полных разборов). */
function slim(v) {
  if (!v) return null;
  return {
    ok: v.ok, score: v.score, problems: v.problems,
    checks: v.checks.map((c) => ({ id: c.id, ok: c.ok, score: c.score, status: c.status, problems: c.problems })),
  };
}
