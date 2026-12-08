import { describe, test, expect } from './harness.js';
import { makeExercise, checkExercise, checkImprov, RHYME_TARGETS, RHYME_EXAMPLES, LEVEL_PARAMS } from '../js/learn/exercises.js';
import { dailyTasks, applyResult } from '../js/learn/daily.js';
import { learningAdvice } from '../js/learn/recommend.js';
import { compareWords, RHYME_RANK } from '../js/lang/rhyme.js';
import { Progress } from '../js/store/progress.js';
import { Storage, memoryBackend } from '../js/store/storage.js';
import { rng } from '../js/audio/synth.js';

describe('learn.exercises', () => {
  test('примеры рифм в подсказках действительно рифмуются', () => {
    for (const w of RHYME_TARGETS) {
      for (const ex of RHYME_EXAMPLES[w] || []) {
        const r = compareWords(w, ex);
        if (RHYME_RANK[r.category] < RHYME_RANK.full) throw new Error(`${w}/${ex}: ${r.category}`);
      }
    }
  });
  test('«Сколько буын?»: верный и неверный ответ', () => {
    const ex = makeExercise('count', { rand: rng(1) });
    expect(checkExercise(ex, String(ex.answer)).ok).toBe(true);
    expect(checkExercise(ex, String(ex.answer + 2)).ok).toBe(false);
    expect(checkExercise(ex, 'abc').score).toBe(0);
  });
  test('рифма: хорошее слово, то же слово, латиница, пусто', () => {
    const ex = { kind: 'rhyme', word: 'жарық', minCategory: 'full' };
    expect(checkExercise(ex, 'анық').ok).toBe(true);
    expect(checkExercise(ex, 'жарық').ok).toBe(false);
    expect(checkExercise(ex, 'anyq').ok).toBe(false);
    expect(checkExercise(ex, '').ok).toBe(false);
    expect(checkExercise(ex, 'мектеп').ok).toBe(false);
  });
  test('выправи размер: проверка числа буын', () => {
    const ex = { kind: 'meterFix', prompt: 'Домбыра дәстүрін сақтайын', meter: 8 };
    expect(checkExercise(ex, 'Домбыра дәстүрін сақта').ok).toBe(true);
    expect(checkExercise(ex, 'Домбыра дәстүрін сақтайын').ok).toBe(false);
    expect(checkExercise(ex, 'Я сохраню эту песню').ok).toBe(false);
  });
  test('двустишие: размер и рифма', () => {
    const ex = { kind: 'couplet', prompt: 'Тілің өткір екен, қандай', meter: 8 };
    expect(checkExercise(ex, 'Жауабым дайын, ойланбай').ok).toBe(true);
    expect(checkExercise(ex, 'Жауабым дайын, ойланбадым').ok).toBe(false);
  });
  test('импровизация: скорость даёт бонус', () => {
    const base = { line: 'Жауабым дайын, ойланбай', meter: 8, rivalLine: 'Тілің өткір екен, қандай', history: [{ role: 'rival', text: 'Тілің өткір екен, қандай' }], seconds: 60 };
    const fast = checkImprov({ ...base, secondsLeft: 50 });
    const slow = checkImprov({ ...base, secondsLeft: 1 });
    expect(fast.ok).toBe(true);
    expect(fast.score).toBeGreaterThan(slow.score);
  });
  test('задания всех видов генерируются для всех уровней', () => {
    for (const level of Object.keys(LEVEL_PARAMS)) {
      for (const k of ['count', 'rhyme', 'meterFix', 'couplet', 'improv', 'rhythm']) {
        const ex = makeExercise(k, { level, rand: rng(3) });
        expect(ex.kind).toBe(k);
      }
    }
  });
  test('ритм-задание продвинутого уровня строже начального', () => {
    expect(makeExercise('rhythm', { level: 'advanced', rand: rng(2) }).tol).toBeLessThan(makeExercise('rhythm', { level: 'beginner', rand: rng(2) }).tol);
  });
});

describe('learn.daily', () => {
  test('три задания, стабильные в течение дня', () => {
    const now = new Date(2026, 11, 8, 9).getTime();
    const a = dailyTasks({ profileId: 'p', level: 'beginner', now });
    const b = dailyTasks({ profileId: 'p', level: 'beginner', now: now + 3600000 });
    expect(a.length).toBe(3);
    expect(a.map((t) => t.title)).toEqual(b.map((t) => t.title));
  });
  test('задания меняются на следующий день', () => {
    const now = new Date(2026, 11, 8, 9).getTime();
    const days = Array.from({ length: 6 }, (_, i) => dailyTasks({ profileId: 'p', level: 'intermediate', now: now + i * 86400000 }).map((t) => t.title).join('|'));
    expect(new Set(days).size).toBeGreaterThan(1);
  });
  test('счётчик задания «N раз»', () => {
    const t = { id: 'x', goal: { type: 'count', value: 2 } };
    const c = {};
    expect(applyResult(t, c, { ok: true })).toBe(false);
    expect(applyResult(t, c, { ok: false })).toBe(false);
    expect(applyResult(t, c, { ok: true })).toBe(true);
  });
});

describe('learn.recommend', () => {
  test('новичку — начать со счёта буын', () => {
    const pr = new Progress(new Storage(memoryBackend()), 'p');
    expect(learningAdvice(pr)[0].exercise).toBe('count');
  });
  test('слабый навык → совет по нему', () => {
    const pr = new Progress(new Storage(memoryBackend()), 'p');
    for (let i = 0; i < 4; i++) pr.record({ type: 'x', skills: { meter: 0.95, rhyme: 0.2, improv: 0.9, rhythm: 0.9, tempo: 0.9 } });
    expect(learningAdvice(pr)[0].exercise).toBe('rhyme');
  });
  test('строки систематически длиннее размера', () => {
    const pr = new Progress(new Storage(memoryBackend()), 'p');
    for (let i = 0; i < 4; i++) pr.record({ type: 'aytys', skills: { meter: 0.5 }, detail: { meterDelta: 2 } });
    expect(learningAdvice(pr).map((a) => a.text).join(' ')).toContain('өлшемнен ұзын');
  });
});
