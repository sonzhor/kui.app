import { describe, test, expect } from './harness.js';
import { fft, detectOnsets, OnsetDetector } from '../js/audio/onset.js';
import { addPluck, addClick, addNoise, rng } from '../js/audio/synth.js';
import { estimateLatency, noiseProfile } from '../js/audio/calibration.js';
import { speechPace } from '../js/audio/pace.js';

const SR = 48000;

function render(events, { dur, noise = 0.002, seed = 7, sr = SR } = {}) {
  const r = rng(seed);
  const buf = new Float32Array(Math.round((dur ?? (Math.max(...events.map((e) => e.t)) + 1)) * sr));
  for (const e of events) {
    if (e.click) addClick(buf, sr, e.t, e.amp ?? 0.4);
    else addPluck(buf, sr, e.t, e.amp ?? 0.5, e.f ?? 147, r);
  }
  if (noise) addNoise(buf, noise, r);
  return buf;
}

/** Сопоставить найденные атаки с истинными (окно ±30 мс). */
function score(truth, found, win = 0.03) {
  const used = new Set();
  const errs = [];
  let hit = 0;
  for (const t of truth) {
    let best = -1, bd = 1e9;
    found.forEach((f, i) => { const d = Math.abs(f.time - t); if (!used.has(i) && d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd <= win) { used.add(best); hit++; errs.push(found[best].time - t); }
  }
  return { hit, extra: found.length - used.size, errs, maxErr: Math.max(0, ...errs.map(Math.abs)) };
}

describe('audio.fft', () => {
  test('синус попадает в свой бин', () => {
    const N = 1024, re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = Math.sin((2 * Math.PI * 64 * i) / N);
    fft(re, im);
    let best = 0;
    for (let b = 1; b < N / 2; b++) if (Math.hypot(re[b], im[b]) > Math.hypot(re[best], im[best])) best = b;
    expect(best).toBe(64);
    expect(Math.hypot(re[64], im[64])).toBeCloseTo(N / 2, 1e-6 * N);
  });
});

describe('audio.onset · синтезированные щипки', () => {
  const truth = [0.5, 0.9, 1.25, 1.6, 2.0, 2.3, 2.75, 3.1];
  test('все атаки найдены, точность времени ≤ 12 мс', () => {
    const buf = render(truth.map((t, i) => ({ t, amp: i % 2 ? 0.25 : 0.6 })));
    const s = score(truth, detectOnsets(buf, SR));
    expect(s.hit).toBe(truth.length);
    expect(s.extra).toBe(0);
    expect(s.maxErr).toBeLessThanOrEqual(0.012);
  });
  test('44,1 кГц: та же точность', () => {
    const buf = render(truth.map((t) => ({ t })), { sr: 44100 });
    const s = score(truth, detectOnsets(buf, 44100));
    expect(s.hit).toBe(truth.length);
    expect(s.maxErr).toBeLessThanOrEqual(0.012);
  });
  test('тихие щипки в шуме (−30 дБ шум)', () => {
    const buf = render(truth.map((t) => ({ t, amp: 0.12 })), { noise: 0.01 });
    const s = score(truth, detectOnsets(buf, SR));
    expect(s.hit).toBeGreaterThanOrEqual(truth.length - 1);
    expect(s.extra).toBeLessThanOrEqual(1);
  });
  test('тишина и ровный шум — без ложных атак', () => {
    const buf = new Float32Array(SR * 3);
    addNoise(buf, 0.003, rng(3));
    expect(detectOnsets(buf, SR).length).toBe(0);
  });
  test('быстрые удары (16-е при 140 BPM, шаг 107 мс) различаются', () => {
    const fast = Array.from({ length: 12 }, (_, i) => 0.3 + i * 0.107);
    const s = score(fast, detectOnsets(render(fast.map((t) => ({ t }))), SR));
    expect(s.hit).toBeGreaterThanOrEqual(11);
  });
  test('громкий щипок даёт больший уровень, чем тихий', () => {
    const on = detectOnsets(render([{ t: 0.5, amp: 0.8 }, { t: 1.2, amp: 0.15 }]), SR);
    expect(on.length).toBe(2);
    expect(on[0].level - on[1].level).toBeGreaterThan(8);
  });
  test('щелчок метронома спектрально «тоньше» щипка (плоскостность)', () => {
    const on = detectOnsets(render([{ t: 0.5, click: true }, { t: 1.2 }]), SR);
    expect(on.length).toBe(2);
    expect(on[0].flatness).toBeLessThan(on[1].flatness);
  });
  test('потоковая обработка кусками разного размера = офлайн', () => {
    const buf = render(truth.map((t) => ({ t })));
    const d = new OnsetDetector({ sampleRate: SR });
    const res = [];
    let i = 0, k = 0;
    const sizes = [128, 333, 64, 1000, 17];
    while (i < buf.length) { const n = sizes[k++ % sizes.length]; res.push(...d.process(buf.subarray(i, i + n), i / SR)); i += n; }
    res.push(...d.flush());
    const off = detectOnsets(buf, SR);
    expect(res.length).toBe(off.length);
    res.forEach((r, j) => expect(r.time).toBeCloseTo(off[j].time, 1e-9));
  });
  test('время отсчитывается от startTime', () => {
    const on = detectOnsets(render([{ t: 0.5 }]), SR, {}, 10);
    expect(on[0].time).toBeGreaterThan(10.48);
    expect(on[0].time).toBeLessThan(10.52);
  });
});

describe('audio.calibration', () => {
  test('задержка петли «динамик → микрофон» по записи щелчков', () => {
    const sched = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0];
    const lat = 0.087;
    const buf = render(sched.map((t) => ({ t: t + lat, click: true, amp: 0.3 })), { noise: 0.003 });
    const r = estimateLatency(sched, detectOnsets(buf, SR));
    expect(r.ok).toBe(true);
    expect(Math.abs(r.latency - lat)).toBeLessThanOrEqual(0.006);
  });
  test('калибровка не удалась — честный отказ', () => {
    const r = estimateLatency([0.5, 1, 1.5, 2], []);
    expect(r.ok).toBe(false);
  });
  test('разброс большой → отказ', () => {
    const r = estimateLatency([0.5, 1, 1.5, 2, 2.5], [0.55, 1.2, 1.51, 2.31, 2.6].map((time) => ({ time })));
    expect(r.ok).toBe(false);
  });
  test('профиль шума задаёт порог над полом', () => {
    const buf = new Float32Array(SR);
    addNoise(buf, 0.01, rng(5));
    const p = noiseProfile(buf, SR);
    expect(p.floorDb).toBeLessThan(-30);
    expect(p.gateDb).toBeGreaterThan(p.floorDb);
  });
});

describe('audio.pace: темп речи по огибающей', () => {
  // синтетическая огибающая: 4 «слога» в секунду, пауза 0,5 с посередине
  const env = (rate, sec, pauseAt = null) => {
    const out = [];
    for (let t = 0; t < sec; t += 0.02) {
      const inPause = pauseAt !== null && t >= pauseAt && t < pauseAt + 0.5;
      out.push({ t, v: inPause ? 0.001 : 0.05 + 0.05 * Math.max(0, Math.sin(2 * Math.PI * rate * t)) });
    }
    return out;
  };
  test('4 слога/с ≈ 4', () => {
    const p = speechPace(env(4, 5));
    expect(p.rate).toBeGreaterThanOrEqual(3.5);
    expect(p.rate).toBeLessThanOrEqual(4.5);
    expect(p.pauses).toBe(0);
  });
  test('пауза 0,5 с считается', () => {
    expect(speechPace(env(4, 5, 2)).pauses).toBe(1);
  });
  test('тишина и мало данных → null', () => {
    expect(speechPace([])).toBe(null);
    expect(speechPace(env(4, 0.2))).toBe(null);
    expect(speechPace(env(4, 5).map((x) => ({ t: x.t, v: 0.001 })))).toBe(null);
  });
});
