import { describe, test, expect } from './harness.js';
import { PATTERNS, byId, parsePattern, schedule } from '../js/rhythm/patterns.js';
import { alignOnsets, evaluateSession, splitAccents } from '../js/rhythm/evaluate.js';
import { rhythmAdvice } from '../js/rhythm/recommend.js';
import { renderDemoPlayer } from '../js/rhythm/session.js';
import { detectOnsets } from '../js/audio/onset.js';

const mk = (id, bpm = 60, bars = 2) => {
  const p = byId(id);
  const s = schedule(p, { bpm, bars, t0: 0, countInBars: 1 });
  return { p, s, base: { events: s.events, tol: 0.07, stepDur: s.stepDur, bpm, stepsPerBar: parsePattern(p).length } };
};
const perfect = (s, { shift = 0, loudA = -10, soft = -22 } = {}) => s.events.filter((e) => e.kind !== 'rest').map((e) => ({ time: e.t + shift, level: e.kind === 'A' ? loudA : soft }));

describe('rhythm.patterns', () => {
  test('у каждого рисунка число штрихов = числу шагов', () => {
    for (const p of PATTERNS) expect(p.strokes.split(/\s+/).length).toBe(p.steps.split(/\s+/).length);
  });
  test('число шагов = доли × деление', () => {
    for (const p of PATTERNS) expect(parsePattern(p).length).toBe(p.beats * p.subdiv);
  });
  test('расписание: вступление один такт, затем такты', () => {
    const { s } = mk('quarters', 60, 2);
    expect(s.start).toBeCloseTo(4, 1e-9);
    expect(s.events.length).toBe(8);
    expect(s.clicks.length).toBe(12);
    expect(s.clicks.filter((c) => c.countIn).length).toBe(4);
    expect(s.end).toBeCloseTo(12, 1e-9);
  });
  test('восьмые при 120 BPM: шаг 250 мс', () => expect(schedule(byId('eighths'), { bpm: 120, bars: 1, t0: 0 }).stepDur).toBeCloseTo(0.25, 1e-9));
});

describe('rhythm.align', () => {
  test('идеальное совпадение', () => expect(alignOnsets([1, 2, 3], [1.01, 2, 2.99], 0.1).length).toBe(3));
  test('пропуск в середине не сдвигает остальные', () => {
    expect(alignOnsets([1, 2, 3, 4], [1, 3, 4], 0.1)).toEqual([[0, 0], [2, 1], [3, 2]]);
  });
  test('лишний удар не крадёт соседнюю долю', () => {
    expect(alignOnsets([1, 2, 3], [1, 1.5, 2.02, 3], 0.12)).toEqual([[0, 0], [1, 2], [2, 3]]);
  });
  test('двойной удар: сопоставляется ближайший', () => {
    expect(alignOnsets([1, 2], [1.06, 1.0, 2].sort((a, b) => a - b), 0.1)).toEqual([[0, 0], [1, 2]]);
  });
  test('пустые входы', () => {
    expect(alignOnsets([], [1, 2], 0.1)).toEqual([]);
    expect(alignOnsets([1, 2], [], 0.1)).toEqual([]);
  });
  test('удар вне окна не сопоставляется', () => expect(alignOnsets([1], [1.3], 0.1)).toEqual([]));
});

describe('rhythm.evaluate', () => {
  test('идеальная игра → 100 и правильные акценты', () => {
    const { s, base } = mk('eighths');
    const r = evaluateSession({ ...base, onsets: perfect(s) });
    expect(r.score).toBe(100);
    expect(r.counts.hit).toBe(r.counts.total);
    expect(r.accent.distinct).toBe(true);
    expect(r.accent.ok).toBe(r.accent.checked);
  });
  test('постоянное опоздание на 40 мс: попадания, но сдвиг виден', () => {
    const { s, base } = mk('quarters');
    const r = evaluateSession({ ...base, onsets: perfect(s, { shift: 0.04 }) });
    expect(r.counts.hit).toBe(r.counts.total);
    expect(r.timing.bias).toBeCloseTo(0.04, 1e-6);
    expect(rhythmAdvice(r, { bpm: 60, pattern: byId('quarters'), tol: 0.07 }).map((a) => a.id)).toContain('bias');
  });
  test('опоздание больше допуска → late', () => {
    const { s, base } = mk('quarters');
    const r = evaluateSession({ ...base, onsets: perfect(s, { shift: 0.1 }) });
    expect(r.counts.late).toBe(r.counts.total);
  });
  test('пропуски и лишние удары считаются', () => {
    const { s, base } = mk('quarters');
    const on = perfect(s);
    on.splice(2, 1);
    on.push({ time: s.events[4].t + 0.5, level: -20 });
    on.sort((a, b) => a.time - b.time);
    const r = evaluateSession({ ...base, onsets: on });
    expect(r.counts.miss).toBe(1);
    expect(r.counts.extra).toBe(1);
  });
  test('удар в паузу распознаётся отдельно', () => {
    const { s, base } = mk('rests');
    const rest = s.events.find((e) => e.kind === 'rest');
    const on = [...perfect(s), { time: rest.t + 0.01, level: -20 }].sort((a, b) => a.time - b.time);
    const r = evaluateSession({ ...base, onsets: on });
    expect(r.counts.restHit).toBe(1);
    expect(rhythmAdvice(r, { bpm: 60, pattern: byId('rests'), tol: 0.07 }).map((a) => a.id)).toContain('rests');
  });
  test('ранняя остановка: несыгранные доли не считаются пропусками', () => {
    const { s, base } = mk('quarters', 60, 4);
    const half = s.start + 2 * s.barDur;
    const r = evaluateSession({ ...base, onsets: perfect(s).filter((o) => o.time < half), stopTime: half });
    expect(r.counts.miss).toBe(0);
    expect(r.counts.total).toBe(8);
  });
  test('ускорение: дрейф отрицательный, темп выше заданного', () => {
    const { s, base } = mk('quarters', 60, 4);
    const on = perfect(s).map((o) => ({ ...o, time: s.start + (o.time - s.start) * 0.97 }));
    const r = evaluateSession({ ...base, onsets: on });
    expect(r.timing.driftMsPer10s).toBeLessThan(0);
    expect(r.timing.playedBpm).toBeGreaterThan(61);
  });
  test('одинаковая громкость → акценты «не различаются», без ложных ошибок', () => {
    const { s, base } = mk('eighths');
    const r = evaluateSession({ ...base, onsets: perfect(s, { loudA: -15, soft: -15 }) });
    expect(r.accent.distinct).toBe(false);
    expect(r.counts.accentWrong).toBe(0);
    expect(rhythmAdvice(r, { bpm: 60, pattern: byId('eighths'), tol: 0.07 }).map((a) => a.id)).toContain('accent-flat');
  });
  test('акценты наоборот → ошибки акцента', () => {
    const { s, base } = mk('eighths');
    const r = evaluateSession({ ...base, onsets: perfect(s, { loudA: -25, soft: -10 }) });
    expect(r.counts.accentWrong).toBe(r.accent.checked);
    expect(r.score).toBeLessThan(90);
  });
  test('нет ударов вообще → 0 и совет про микрофон', () => {
    const { base } = mk('quarters');
    const r = evaluateSession({ ...base, onsets: [] });
    expect(r.score).toBe(0);
    expect(rhythmAdvice(r, { bpm: 60, pattern: byId('quarters'), tol: 0.07 })[0].id).toBe('misses');
  });
  test('по шагам такта: слабый шаг найден', () => {
    const { s, base } = mk('quarters', 60, 4);
    const on = perfect(s).map((o, i) => (i % 4 === 2 ? { ...o, time: o.time + 0.12 } : o));
    const r = evaluateSession({ ...base, onsets: on });
    expect(r.perStep[2].accuracy).toBe(0);
    expect(r.perStep[0].accuracy).toBe(1);
  });
  test('k-средних по громкости', () => {
    const a = splitAccents([-10, -11, -9, -25, -24, -26]);
    expect(a.distinct).toBe(true);
    expect(a.threshold).toBeGreaterThan(-20);
    expect(a.threshold).toBeLessThan(-12);
    expect(splitAccents([-10, -10.5, -11, -10.2]).distinct).toBe(false);
  });
});

describe('rhythm · интеграция: синтез звука → детектор → оценка', () => {
  test('демо-игрок: оценка отражает его ошибки', () => {
    const p = byId('eighths');
    const sched = schedule(p, { bpm: 72, bars: 4, t0: 0, countInBars: 1 });
    const sr = 48000;
    const demo = renderDemoPlayer(sched, sr, { seed: 11, missRate: 0.1, extraRate: 0, restRate: 0, timingSd: 0.01, bias: 0 });
    const onsets = detectOnsets(demo.buf, sr, {}, demo.begin);
    const r = evaluateSession({ events: sched.events, onsets, tol: 0.07, stepDur: sched.stepDur, bpm: 72, stepsPerBar: 8 });
    const trueMiss = demo.truth.filter((x) => x.type === 'miss').length;
    expect(Math.abs(r.counts.miss - trueMiss)).toBeLessThanOrEqual(1);
    expect(r.counts.hit).toBeGreaterThanOrEqual(r.counts.total - trueMiss - 1);
    expect(Math.abs(r.timing.bias)).toBeLessThan(0.015);
    expect(r.accent.distinct).toBe(true);
  });
  test('демо: систематическое опоздание 50 мс измеряется через детектор', () => {
    const p = byId('quarters');
    const sched = schedule(p, { bpm: 80, bars: 3, t0: 0, countInBars: 1 });
    const demo = renderDemoPlayer(sched, 48000, { seed: 3, missRate: 0, extraRate: 0, restRate: 0, timingSd: 0.004, bias: 0.05 });
    const r = evaluateSession({ events: sched.events, onsets: detectOnsets(demo.buf, 48000, {}, demo.begin), tol: 0.07, stepDur: sched.stepDur, bpm: 80, stepsPerBar: 4 });
    expect(Math.abs(r.timing.bias - 0.05)).toBeLessThan(0.012);
  });
});
