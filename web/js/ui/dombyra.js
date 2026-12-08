// Экран «Домбыра»: ритмический тренажёр с метрономом, микрофоном и разбором ошибок.

import { h, fill, clear, busyButton, toast, fmtMs, pct } from './dom.js';
import { drawTimeline } from './timeline.js';
import { PATTERNS, byId, parsePattern, schedule } from '../rhythm/patterns.js';
import { RhythmSession } from '../rhythm/session.js';
import { playClick, playPluck } from '../audio/synth.js';
import { rhythmAdvice } from '../rhythm/recommend.js';

const STATUS_KK = { hit: 'дер кезінде', early: 'ерте', late: 'кеш', miss: 'өткізілді' };

export function createDombyra(ctx) {
  const root = h('section', { class: 'view', id: 'v-dombyra', 'aria-labelledby': 'h-dombyra' });
  let pattern = byId(ctx.storage.get('dombyra.pattern', 'quarters'));
  let bpm = pattern.bpm[0];
  let bars = 4;
  let tolOverride = null;
  let session = null;
  let raf = 0;

  const patSel = h('select', { id: 'dom-pattern', onchange: () => setPattern(patSel.value) },
    PATTERNS.map((p) => h('option', { value: p.id }, `${p.name} · ${p.level}-деңгей`)));
  const bpmIn = h('input', { type: 'range', id: 'dom-bpm', min: 30, max: 140, step: 1, oninput: () => { bpm = +bpmIn.value; bpmOut.textContent = bpm; } });
  const bpmOut = h('output', { for: 'dom-bpm', class: 'n', style: { minWidth: '3ch', fontWeight: 600 } });
  const barsSel = h('select', { id: 'dom-bars', onchange: () => { bars = +barsSel.value; } }, [2, 4, 8].map((b) => h('option', { value: b, selected: b === bars }, `${b} такт`)));
  const tolSel = h('select', { id: 'dom-tol', onchange: () => { tolOverride = +tolSel.value; } },
    [[0.1, 'жеңіл ±100 мс'], [0.07, 'қалыпты ±70 мс'], [0.045, 'қатаң ±45 мс'], [0.03, 'шебер ±30 мс']].map(([v, t]) => h('option', { value: v }, t)));
  const metro = h('input', { type: 'checkbox', id: 'dom-metro', onchange: () => ctx.updateSettings({ metronome: metro.checked }) });
  const phones = h('input', { type: 'checkbox', id: 'dom-phones', onchange: () => ctx.updateSettings({ headphones: phones.checked }) });
  const about = h('p', { class: 'small' });
  const steps = h('div', { class: 'steps', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'stage', 'aria-live': 'off' }, 'Дайын', h('small', null, '«Ойнау» батырмасын басыңыз'));
  const liveText = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const meterBar = h('i');
  const levelBox = h('div', { class: 'meter', title: 'Микрофон деңгейі' }, meterBar);
  const calibNote = h('p', { class: 'note' });
  const playBtn = h('button', { type: 'button', class: 'p', onclick: () => start('mic') }, 'Микрофонмен ойнау');
  const demoBtn = h('button', { type: 'button', class: 'ghost', onclick: () => start('demo') }, 'Демо-жазба');
  const stopBtn = h('button', { type: 'button', disabled: true, onclick: () => session && session.stop() }, 'Тоқтату');
  let earNodes = [];
  const earBtn = h('button', { type: 'button', class: 'ghost', onclick: listen }, 'Үлгіні тыңдау');
  const playBusy = busyButton(playBtn);
  const canvas = h('canvas', { class: 'tl', role: 'img', 'aria-label': 'Уақыт шкаласы: жоғарыда үлгі үлестер, төменде ойналған соққылар' });
  const results = h('div', { 'aria-live': 'polite' });

  root.append(
    h('h2', { id: 'h-dombyra' }, 'Домбыра'),
    h('p', { class: 'lead' }, 'Метрономға ілесіп ойна. Küi соққыларыңды тыңдап, ырғақтың дәлдігін көрсетеді.'),
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('label', { class: 'f', for: 'dom-pattern' }, 'Ырғақ'), patSel,
        h('label', { class: 'f', for: 'dom-bpm' }, 'Қарқын'), bpmIn, bpmOut, h('span', { class: 'small' }, 'BPM')),
      h('details', { class: 'more-box' }, h('summary', null, 'Қосымша баптау'),
        h('div', { class: 'row' },
          h('label', { class: 'f', for: 'dom-bars' }, 'Ұзақтығы'), barsSel,
          h('label', { class: 'f', for: 'dom-tol' }, 'Ауытқу шегі'), tolSel,
          h('label', { class: 'f' }, metro, 'Метроном'),
          h('label', { class: 'f', title: 'Құлаққапсыз метроном дыбысы микрофонға түседі; Küi оларды сүзгіден өткізеді, бірақ құлаққаппен ойнау дәлірек' }, phones, 'Құлаққаппен')),
        about,
        h('p', { class: 'small' }, '↓ ↑ көрсеткілері — ұсынылатын қағыс бағыты. Қағыстың бағытын микрофон анықтай алмайды: тек соққының уақыты мен қаттылығы бағаланады.')),
      steps,
      stage, liveText,
      h('div', { class: 'row' }, playBtn, earBtn, demoBtn, stopBtn, h('div', { style: { flex: 1, minWidth: '120px' } }, levelBox)),
      calibNote,
      canvas,
      h('details', { class: 'more-box' }, h('summary', null, 'Түстер нені білдіреді?'),
        h('p', { class: 'small' }, 'Жоғарыда — үлгі (алтын түс — екпін, көк — қарапайым соққы, үзік сызық — үзіліс; сұр жолақ — ауытқу шегі). Төменде — табылған соққылар: жасыл — дер кезінде, сары — ерте/кеш, қызыл — артық немесе үзіліске, ✕ — өткізілген. Биіктігі — қаттылығы.'))),
    results);

  function setPattern(id, { keepBpm = false } = {}) {
    pattern = byId(id);
    ctx.storage.set('dombyra.pattern', pattern.id);
    patSel.value = pattern.id;
    if (!keepBpm) bpm = pattern.bpm[0];
    bpmIn.min = Math.max(30, pattern.bpm[0] - 20);
    bpmIn.max = pattern.bpm[2] + 20;
    bpmIn.value = bpm;
    bpmOut.textContent = bpm;
    about.textContent = `${pattern.about} Ұсынылатын қарқын: ${pattern.bpm[0]}–${pattern.bpm[2]} BPM. Үздік нәтиже: ${ctx.progress().best('rhythm.' + pattern.id) ?? '—'}.`;
    renderSteps(-1);
    drawTimeline(canvas, { sched: null, onsets: [], tol: tol() });
  }

  function renderSteps(cur) {
    clear(steps);
    steps.style.gridTemplateColumns = '';
    parsePattern(pattern).forEach((s, i) => steps.append(h('div', { class: [s.kind === 'A' ? 'A' : '', s.kind === 'rest' ? 'rest' : '', i === cur ? 'cur' : ''].join(' ') },
      s.kind === 'rest' ? '·' : s.kind === 'A' ? '>' : '•', h('small', null, s.stroke || ' '))));
  }

  const tol = () => tolOverride ?? ctx.settings().tol;

  /** Два такта эталона: щипки (акцент громче и ниже) поверх метронома. Повторное нажатие — стоп. */
  function listen() {
    if (earNodes.length) { stopEar(); return; }
    let c;
    try { c = ctx.engine.context(); } catch (e) { toast(e.message, { type: 'error' }); return; }
    const sc = schedule(pattern, { bpm, bars: 2, t0: c.currentTime + 0.15, countInBars: 0 });
    for (const k of sc.clicks) earNodes.push(playClick(c, k.t, k.accent));
    for (const e of sc.events) if (e.kind !== 'rest') earNodes.push(playPluck(c, e.t, e.kind === 'A' ? 0.6 : 0.25, e.kind === 'A' ? 147 : 196));
    earBtn.textContent = 'Үлгіні тоқтату';
    earBtn.setAttribute('aria-pressed', 'true');
    const ms = (sc.end - c.currentTime + 0.4) * 1000;
    earNodes.timer = setTimeout(stopEar, ms);
  }
  function stopEar() {
    clearTimeout(earNodes.timer);
    for (const n of earNodes) { try { n.stop(); } catch { /* уже остановлен */ } }
    earNodes = [];
    earBtn.textContent = 'Үлгіні тыңдау';
    earBtn.setAttribute('aria-pressed', 'false');
  }

  function updateCalibNote() {
    const lat = ctx.settings().latency;
    calibNote.className = 'note' + (lat ? '' : ' warn');
    calibNote.textContent = lat
      ? `Дыбыс кідірісі ескеріледі: ${Math.round(lat.value * 1000)} мс (${lat.method === 'loopback' ? 'динамик → микрофон арқылы өлшенді' : lat.method === 'manual' ? 'қолмен енгізілді' : 'қағу арқылы'}). Микрофон шегі ${ctx.settings().gateDb} дБ.`
      : 'Дыбыс кідірісі калибрленбеген: соққылар 20–150 мс «кеш» болып көрінуі мүмкін. Микрофонды «Баптау» бөлімінде калибрлеңіз.';
  }

  async function start(mode) {
    if (session && session.phase !== 'done') return;
    stopEar();
    const s = ctx.settings();
    fill(results);
    playBusy(true, mode === 'mic' ? 'Микрофон қосылуда…' : 'Демо дайындалуда…');
    demoBtn.disabled = true;
    session = new RhythmSession({
      engine: ctx.engine, pattern, bpm, bars, tol: tol(), metronome: s.metronome, headphones: s.headphones,
      latency: s.latency ? s.latency.value : 0, gateDb: s.gateDb,
      onUpdate: onUpdate, onEnd: onEnd,
    });
    try {
      await session.start(mode);
    } catch (e) {
      playBusy(false);
      demoBtn.disabled = false;
      toast(e.message, { type: 'error', timeout: 9000, action: mode === 'mic' ? { label: 'Микрофонсыз демо', run: () => start('demo') } : null });
      session = null;
      return;
    }
    playBusy(true, mode === 'mic' ? 'Тыңдап тұрмын…' : 'Демо ойналуда…');
    stopBtn.disabled = false;
    if (mode === 'demo') toast('Демо: қателері бар «оқушының» синтезделген жазбасы ойналып, микрофондағыдай детектормен талданады. Жетістікке жазылмайды.', { timeout: 7000 });
    loop();
  }

  function loop() {
    cancelAnimationFrame(raf);
    const step = () => {
      if (!session || session.phase === 'done') return;
      const now = ctx.engine.now;
      drawTimeline(canvas, { sched: session.sched, onsets: session.onsets, now, tol: tol() });
      meterBar.style.width = Math.min(100, Math.sqrt(session.level || 0) * 220) + '%';
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function onUpdate(s, ev) {
    if (ev.type === 'tick') {
      const sc = s.sched;
      if (s.phase === 'countin') {
        const beat = Math.floor((ev.now - (sc.start - sc.barDur)) / (sc.barDur / pattern.beats));
        fill(stage, String(Math.max(1, Math.min(pattern.beats, beat + 1))), h('small', null, 'кіріспе — санауды тыңдаңыз'));
        renderSteps(-1);
      } else if (s.phase === 'play') {
        const k = Math.floor((ev.now - sc.start) / sc.stepDur);
        const idx = k % s.stepsPerBar;
        const bar = Math.floor(k / s.stepsPerBar) + 1;
        if (idx !== s._lastIdx) { renderSteps(idx); s._lastIdx = idx; }
        if (stage.firstChild && !s._liveShown) fill(stage, `такт ${bar} / ${bars}`, h('small', null, 'ойнаңыз'));
        else if (s._liveShown && ev.now - s._liveShown > 0.6) { s._liveShown = 0; }
      }
    } else if (ev.type === 'onset' && ev.live && s.phase === 'play') {
      const dt = ev.live.dt;
      const label = Math.abs(dt) <= tol() ? 'дер кезінде' : dt < 0 ? 'ерте' : 'кеш';
      fill(stage, fmtMs(dt), h('small', null, label));
      s._liveShown = ctx.engine.now;
    }
  }

  function onEnd(r, s) {
    cancelAnimationFrame(raf);
    playBusy(false);
    demoBtn.disabled = false;
    stopBtn.disabled = true;
    meterBar.style.width = '0';
    renderSteps(-1);
    fill(stage, `${r.score}`, h('small', null, r.stoppedEarly ? 'тоқтатылды: ойналған үлестер бағаланды' : '100 ұпайдан'));
    liveText.textContent = `Нәтиже: ${r.score} ұпай.`;
    drawTimeline(canvas, { sched: s.sched, onsets: s.onsets, result: r, tol: tol() });
    showResults(r, s);
    if (r.mode === 'mic' && r.counts.total >= 4) {
      const best = ctx.progress().best('rhythm.' + pattern.id);
      const tempoScore = r.timing.stability !== null ? r.timing.stability : null;
      ctx.progress().record({
        type: 'rhythm', title: `Ырғақ: ${pattern.name}, ${bpm} BPM`,
        skills: { rhythm: r.score / 100, ...(tempoScore !== null ? { tempo: tempoScore } : {}) },
        detail: { pattern: pattern.id, bpm, score: r.score, bias: Number.isFinite(r.timing.bias) ? r.timing.bias : null, counts: r.counts },
        best: { key: 'rhythm.' + pattern.id, value: r.score },
      });
      if (best === null || r.score > best) toast(`«${pattern.name}» үшін жаңа рекорд: ${r.score}!`, { type: 'success' });
      ctx.report('rhythm', { score: r.score / 100, ok: r.score >= 70, pattern: pattern.id, bpm });
      setPattern(pattern.id, { keepBpm: true });
    }
    if (r.mode === 'mic' && r.counts.total && r.counts.hit + r.counts.early + r.counts.late === 0) {
      toast('Микрофон бірде-бір соққыны естіген жоқ. «Баптау» → «Калибрлеу» бөлімінде деңгей мен шекті тексеріңіз.', { type: 'error', timeout: 10000, action: { label: 'Ашу', run: () => ctx.go('settings') } });
    }
  }

  function showResults(r, s) {
    const c = r.counts;
    const advice = rhythmAdvice(r, { bpm, pattern, tol: tol() });
    const steps = parsePattern(pattern);
    const errors = r.results.filter((x) => x.status !== 'hit').slice(0, 24);
    fill(results,
      h('div', { class: 'card' },
        h('div', { class: 'verdict-box' }, h('h3', null, r.score >= 90 ? 'Тамаша' : r.score >= 70 ? 'Жақсы' : r.score >= 50 ? 'Жаман емес, әлі де жұмыс бар' : 'Қайталау керек'),
          h('p', { class: 'small' }, [r.mode === 'demo' ? 'Бұл демо-жазба: нәтиже сақталмайды.' : `${pattern.name}, ${bpm} BPM, ${bars} такт.`, r.stoppedEarly ? 'Мерзімінен бұрын тоқтатылды: тек ойналған үлестер бағаланды.' : ''].join(' '))),
        h('div', { class: 'stats' },
          stat(c.hit, `${c.total} соққының дер кезіндегісі`), stat(c.early, 'ерте'), stat(c.late, 'кеш'), stat(c.miss, 'өткізілді'),
          stat(c.extra, 'артық'), stat(c.restHit, 'үзіліске'),
          stat(r.accent.distinct ? `${r.accent.ok}/${r.accent.checked}` : '—', r.accent.distinct ? 'екпін орнында' : `екпін: ${r.accent.reason}`)),
        h('div', { class: 'stats' },
          stat(Number.isFinite(r.timing.bias) ? fmtMs(r.timing.bias) : '—', 'орташа ығысу (+ кеш)'),
          stat(Number.isFinite(r.timing.jitter) ? `±${Math.round(r.timing.jitter * 1000)} мс` : '—', 'шашырау'),
          stat(r.timing.playedBpm ? Math.round(r.timing.playedBpm) : '—', 'ойналған қарқын, BPM'),
          stat(r.timing.stability !== null ? pct(r.timing.stability) : '—', 'аралықтардың бірқалыптылығы'),
          stat(`${Math.round(r.timing.driftMsPer10s)} мс`, '10 с ішіндегі ауытқу')),
        h('h3', null, 'Такт қадамдары бойынша дәлдік'),
        h('div', { class: 'bars', role: 'img', 'aria-label': 'Қадамдар бойынша дәлдік: ' + r.perStep.map((p) => `${p.index + 1}: ${p.accuracy === null ? 'дерек жоқ' : pct(p.accuracy)}`).join(', ') },
          r.perStep.map((p) => h('div', { class: (p.rest ? 'rest' : '') + (p.accuracy !== null && p.accuracy < 0.7 ? ' weak' : ''), style: { height: `${Math.max(2, (p.accuracy ?? 0) * 100)}%` }, title: `${p.index + 1}-қадам: ${p.accuracy === null ? '—' : pct(p.accuracy)}` }))),
        h('div', { class: 'lab', 'aria-hidden': 'true' }, steps.map((st, i) => h('span', null, `${i + 1}${st.kind === 'A' ? '>' : st.kind === 'rest' ? '·' : ''}`))),
        h('h3', { style: { marginTop: '18px' } }, 'Әрі қарай не істеу керек'),
        h('ul', { class: 'advice' }, advice.map((a) => h('li', null, a.text))),
        errors.length ? h('details', { class: 'more' }, h('summary', null, `Соққылар бойынша қателер (${errors.length}${r.results.length - c.hit > 24 ? '+' : ''})`),
          h('ul', { class: 'errlist' }, errors.map((x) => h('li', null, `${x.bar + 1}-такт, ${x.index + 1}-қадам${x.kind === 'A' ? ' (екпін)' : ''}: ${STATUS_KK[x.status]}${x.dt !== null ? ` ${fmtMs(x.dt)}` : ''}`)))) : null,
        r.rejectedEcho ? h('p', { class: 'small' }, `Микрофонға түскен метроном дыбыстары сүзілді: ${r.rejectedEcho}.`) : null,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'p', onclick: () => start(r.mode) }, 'Тағы бір рет'),
          r.score >= 90 && bpm + 6 <= pattern.bpm[2] + 20 ? h('button', { type: 'button', class: 'ghost', onclick: () => { bpm += 6; bpmIn.value = bpm; bpmOut.textContent = bpm; start(r.mode); } }, `Жылдамырақ: ${bpm + 6} BPM`) : null,
          r.score < 50 ? h('button', { type: 'button', class: 'ghost', onclick: () => { bpm = Math.max(+bpmIn.min, bpm - 12); bpmIn.value = bpm; bpmOut.textContent = bpm; start(r.mode); } }, 'Баяуырақ') : null)));
  }

  const stat = (n, label) => h('div', null, h('span', { class: 'n' }, n), h('small', null, label));

  setPattern(pattern.id);

  return {
    id: 'dombyra', title: 'Домбыра', root,
    show(params) {
      const s = ctx.settings();
      metro.checked = s.metronome;
      phones.checked = s.headphones;
      if (params && params.pattern) {
        setPattern(params.pattern);
        if (params.bpm) { bpm = params.bpm; bpmIn.value = bpm; bpmOut.textContent = bpm; }
        if (params.tol) { tolOverride = params.tol; }
      }
      tolSel.value = String(tol());
      if (![...tolSel.options].some((o) => o.value === String(tol()))) tolSel.append(h('option', { value: tol(), selected: true }, `±${Math.round(tol() * 1000)} мс`));
      updateCalibNote();
      requestAnimationFrame(() => drawTimeline(canvas, { sched: session && session.sched, onsets: session ? session.onsets : [], result: session && session.result, tol: tol() }));
    },
    hide() { stopEar(); if (session && session.phase !== 'done' && session.phase !== 'idle') session.stop(); },
  };
}
