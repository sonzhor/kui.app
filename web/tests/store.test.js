import { describe, test, expect } from './harness.js';
import { Storage, memoryBackend } from '../js/store/storage.js';
import { Profiles } from '../js/store/profiles.js';
import { Progress, dayKey } from '../js/store/progress.js';
import { isSyncKey } from '../js/store/sync.js';

const fresh = (init) => new Storage(memoryBackend(init));

describe('store.storage', () => {
  test('сохранение и чтение JSON', () => {
    const s = fresh();
    s.set('a', { x: [1, 2] });
    expect(s.get('a')).toEqual({ x: [1, 2] });
  });
  test('повреждённые данные → значение по умолчанию', () => {
    const s = fresh({ 'kui.v2.bad': '{oops' });
    expect(s.get('bad', 42)).toBe(42);
  });
  test('переполнение хранилища не роняет приложение', () => {
    const b = memoryBackend();
    b.setItem = () => { throw new Error('QuotaExceededError'); };
    const s = new Storage(b);
    let ev = null;
    s.onChange((e) => { ev = e; });
    expect(s.set('a', 1)).toBe(false);
    expect(ev.type).toBe('error');
  });
  test('миграция старых рекордов прототипа (kui_best_0..2)', () => {
    const s = fresh({ kui_best_0: '73', kui_best_2: '55' });
    expect(s.migrateLegacy()).toEqual([{ pattern: 'konyr', best: 73 }, { pattern: 'shabys', best: 55 }]);
    expect(s.migrateLegacy()).toEqual([]); // повторно не переносится
  });
});

describe('store.profiles', () => {
  test('первый запуск создаёт профиль', () => {
    const p = new Profiles(fresh());
    expect(p.list().length).toBe(1);
    expect(p.active().settings.meter).toBe(8);
  });
  test('создание, переключение, переименование, удаление', () => {
    const p = new Profiles(fresh());
    const first = p.active();
    const b = p.create('Бекзат');
    expect(p.active().id).toBe(b.id);
    p.switch(first.id);
    expect(p.active().id).toBe(first.id);
    p.rename(b.id, '  Айгерім  ');
    expect(p.list().find((x) => x.id === b.id).name).toBe('Айгерім');
    p.remove(b.id);
    expect(p.list().length).toBe(1);
  });
  test('нельзя удалить единственный профиль', () => {
    const p = new Profiles(fresh());
    let err;
    try { p.remove(p.active().id); } catch (e) { err = e; }
    expect(!!err).toBe(true);
  });
  test('имя очищается от разметки и ограничивается', () => {
    const p = new Profiles(fresh());
    const x = p.create('<img src=x onerror=alert(1)>' + 'я'.repeat(60));
    expect(x.name.includes('<')).toBe(false);
    expect(x.name.length).toBeLessThanOrEqual(40);
  });
  test('настройки обновляются частично', () => {
    const p = new Profiles(fresh());
    p.updateSettings({ meter: 11 });
    expect(p.settings().meter).toBe(11);
    expect(p.settings().tol).toBe(0.07);
  });
});

describe('store.progress', () => {
  test('запись занятия меняет освоение и опыт', () => {
    const pr = new Progress(fresh(), 'p1');
    pr.record({ type: 'exercise', title: 'рифма', skills: { rhyme: 1 } });
    const r = pr.skills().find((s) => s.id === 'rhyme');
    expect(r.count).toBe(1);
    expect(r.mastery).toBeGreaterThan(0);
    expect(r.xp).toBe(10);
  });
  test('мусорные навыки и NaN игнорируются', () => {
    const pr = new Progress(fresh(), 'p1');
    pr.record({ type: 'x', skills: { unknown: 1, meter: NaN, rhyme: 5 } });
    expect(pr.skills().find((s) => s.id === 'meter').count).toBe(0);
    expect(pr.skills().find((s) => s.id === 'rhyme').mastery).toBeLessThanOrEqual(100);
  });
  test('уровень растёт с освоением', () => {
    const pr = new Progress(fresh(), 'p1');
    expect(pr.level().id).toBe('beginner');
    for (let i = 0; i < 12; i++) pr.record({ type: 'x', skills: { meter: 0.95, rhyme: 0.95 } });
    expect(pr.level().id).toBe('advanced');
  });
  test('тренд навыка', () => {
    const pr = new Progress(fresh(), 'p1');
    [0.2, 0.2, 0.2, 0.9, 0.9, 0.9].forEach((v) => pr.record({ type: 'x', skills: { meter: v } }));
    expect(pr.skills().find((s) => s.id === 'meter').trend).toBe(70);
  });
  test('серия дней и статистика', () => {
    let t = new Date(2026, 11, 1, 12).getTime();
    const pr = new Progress(fresh(), 'p1', () => t);
    for (let d = 0; d < 3; d++) { pr.record({ type: 'x', skills: { meter: 1 } }); t += 86400000; }
    const st = pr.stats(7);
    expect(st.streak).toBe(3); // сегодня ещё не занимались — серия не обнулилась
    expect(st.total).toBe(3);
    expect(st.series.length).toBe(7);
  });
  test('история ограничена и новые записи сверху', () => {
    const pr = new Progress(fresh(), 'p1');
    for (let i = 0; i < 1005; i++) pr.record({ type: 'x', title: String(i), skills: {} });
    expect(pr.state.history.length).toBe(1000);
    expect(pr.history(1)[0].title).toBe('1004');
  });
  test('рекорд сохраняется только если лучше', () => {
    const pr = new Progress(fresh(), 'p1');
    pr.record({ type: 'rhythm', skills: { rhythm: 0.8 }, best: { key: 'rhythm.eighths', value: 80 } });
    pr.record({ type: 'rhythm', skills: { rhythm: 0.5 }, best: { key: 'rhythm.eighths', value: 50 } });
    expect(pr.best('rhythm.eighths')).toBe(80);
  });
  test('экспорт/импорт и защита от неверных данных', () => {
    const a = new Progress(fresh(), 'p1');
    a.record({ type: 'x', skills: { tempo: 1 } });
    const b = new Progress(fresh(), 'p2');
    b.import(a.export());
    expect(b.skills().find((s) => s.id === 'tempo').count).toBe(1);
    let err;
    try { b.import({ nope: 1 }); } catch (e) { err = e; }
    expect(!!err).toBe(true);
  });
  test('отметки ежедневных заданий', () => {
    const pr = new Progress(fresh(), 'p1');
    const d = dayKey(Date.now());
    pr.markDaily(d, 't1');
    pr.markDaily(d, 't1');
    expect(pr.dailyDone(d)).toEqual(['t1']);
  });
});

describe('store.sync', () => {
  test('формат ключа', () => {
    expect(isSyncKey('a'.repeat(43))).toBe(true);
    expect(isSyncKey('short')).toBe(false);
    expect(isSyncKey('../../' + 'a'.repeat(40))).toBe(false);
  });
});
