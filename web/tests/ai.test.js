import { describe, test, expect } from './harness.js';
import { validateReply, stem } from '../js/ai/validator.js';
import { Rival } from '../js/ai/rival.js';
import { CORPUS, corpusIndex, corpusReply } from '../js/ai/corpus.js';
import { KuiApi, ApiError } from '../js/ai/api.js';

const H = (...pairs) => pairs.map(([role, text]) => ({ role, text }));

describe('ai.validator', () => {
  const user = 'Тілің өткір екен, қандай';
  test('хороший ответ проходит все формальные проверки', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай'], meter: 8, targetLine: user, history: H(['user', user]), expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'language').ok).toBe(true);
    expect(v.checks.find((c) => c.id === 'meter').ok).toBe(true);
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(true);
    expect(v.checks.find((c) => c.id === 'repetition').ok).toBe(true);
    expect(v.ok).toBe(true);
  });
  test('неверный размер → замечание с числом слогов', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Домбыра дәстүрін сақтайын'], meter: 8, targetLine: user, history: H(['user', user]), expectLines: 2 });
    const m = v.checks.find((c) => c.id === 'meter');
    expect(m.ok).toBe(false);
    expect(v.feedback.join(' ')).toContain('has 9 syllables');
  });
  test('нет рифмы → замечание', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Тыңдап отыр бүкіл ел ғой'], meter: 8, targetLine: user, history: H(['user', user]), expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(false);
  });
  test('русский текст отклоняется', () => {
    const v = validateReply({ lines: ['Я тебе отвечу так', 'И не будет мне никак'], meter: 7, targetLine: null, history: [], expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'language').ok).toBe(false);
  });
  test('латиница отклоняется', () => {
    const v = validateReply({ lines: ['Jauabym dayyn, oylanbay', 'Sözimdi tyñda, jaltarmay'], meter: 8, targetLine: null, history: [], expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'language').ok).toBe(false);
  });
  test('повтор строки из истории отклоняется', () => {
    const hist = H(['rival', 'Жауабым дайын, ойланбай'], ['user', user]);
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай'], meter: 8, targetLine: user, history: hist, expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'repetition').ok).toBe(false);
  });
  test('то же рифменное слово, что у соперника → не рифма', () => {
    const v = validateReply({ lines: ['Жауабым дайын, қандай', 'Сөзімді тыңда, жалтармай'], meter: 8, targetLine: user, history: H(['user', user]), expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(false);
  });
  test('неверное число строк', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай'], meter: 8, targetLine: user, history: [], expectLines: 2 });
    expect(v.ok).toBe(false);
    expect(v.score).toBe(0);
  });
  test('пустой ответ и мусор не роняют проверку', () => {
    expect(validateReply({ lines: null, meter: 8, targetLine: user, history: [], expectLines: 2 }).ok).toBe(false);
    expect(validateReply({ lines: ['', '   '], meter: 8, targetLine: user, history: [], expectLines: 2 }).ok).toBe(false);
  });
  test('судья с низкой оценкой → связность не пройдена', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай'], meter: 8, targetLine: user, history: H(['user', user]), judge: { coherence: 0.2, reason: 'общие слова' }, expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'coherence').ok).toBe(false);
    expect(v.ok).toBe(false);
  });
  test('без судьи связность «не проверена», но не провал', () => {
    const v = validateReply({ lines: ['Ойым ашық, жолым жарық', 'Сөзің түзу, ойың анық'], meter: 8, targetLine: 'Көңілім ашық, сөзім жарық', history: H(['user', 'Көңілім ашық, сөзім жарық']), expectLines: 2 });
    const c = v.checks.find((x) => x.id === 'coherence');
    expect(c.ok).toBe(true);
    expect(c.status).toBeOneOf(['lexical', 'unknown']);
  });
  test('схема aaba: третья строка свободна', () => {
    const v = validateReply({ lines: ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай', 'Тыңдап отыр бүкіл ел ғой', 'Сөйлейін енді тартынбай'], meter: 8, targetLine: user, history: H(['user', user]), expectLines: 4 });
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(true);
  });
  test('основа слова', () => {
    expect(stem('домбыраларың')).toBe('домбыра');
    expect(stem('сөзің')).toBe('сөз');
  });
});

describe('ai.corpus', () => {
  test('корпус не пуст и без дублей', () => {
    expect(CORPUS.length).toBeGreaterThan(50);
    expect(new Set(CORPUS).size).toBe(CORPUS.length);
  });
  for (const { text, a } of corpusIndex()) {
    test(`строка корпуса в размере: «${text}»`, () => {
      expect(a.count).toBeOneOf([7, 8, 11]);
      expect(a.confidence).toBeGreaterThanOrEqual(0.9);
    });
  }
  test('подбор рифмы на -ай', () => {
    const r = corpusReply({ meter: 8, lines: 2, targetLine: 'Тілің өткір екен, қандай', history: [], random: () => 0.5 });
    expect(r.complete).toBe(true);
    const v = validateReply({ lines: r.lines, meter: 8, targetLine: 'Тілің өткір екен, қандай', history: [], expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'meter').ok).toBe(true);
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(true);
  });
  test('нет нужной рифмы → честно неполный ответ', () => {
    const r = corpusReply({ meter: 7, lines: 2, targetLine: 'Сыр шертеді қобыз', history: [], random: () => 0.5 });
    expect(r.complete).toBe(false);
    expect(r.reason).toContain('ұйқасы жоқ');
  });
  test('уже звучавшие строки не повторяются', () => {
    const hist = CORPUS.filter((t) => t.endsWith('ойланбай') || t.endsWith('жалтармай')).map((text) => ({ role: 'rival', text }));
    const r = corpusReply({ meter: 8, lines: 2, targetLine: 'Тілің өткір екен, қандай', history: hist, random: () => 0.5 });
    for (const l of r.lines) expect(hist.map((h) => h.text).includes(l)).toBe(false);
  });
  test('соперник начинает: две строки рифмуются между собой', () => {
    const r = corpusReply({ meter: 8, lines: 2, targetLine: null, history: [], random: () => 0.3 });
    expect(r.complete).toBe(true);
    const v = validateReply({ lines: r.lines, meter: 8, targetLine: null, history: [], expectLines: 2 });
    expect(v.checks.find((c) => c.id === 'rhyme').ok).toBe(true);
  });
});

/** Поддельный API: отдаёт заранее заданные ответы по очереди и записывает запросы. */
function fakeApi({ available = true, replies = [], judge = { coherence: 0.9, responds: true, reason: 'ок' }, fail = null }) {
  const calls = [];
  return {
    calls,
    async health() { return { ok: true, ai: { available, provider: 'fake', model: 'fake-1', detail: available ? 'ok' : 'нет ключа' } }; },
    async generate(p) { calls.push(['generate', p]); if (fail) throw new ApiError('upstream', fail); const r = replies.shift(); return { lines: r, gist: '', link: '' }; },
    async judge(p) { calls.push(['judge', p]); return judge; },
  };
}

describe('ai.rival · цикл генерации (интеграция)', () => {
  const user = 'Тілің өткір екен, қандай';
  test('плохой первый ответ → повторная генерация с замечаниями → успех', async () => {
    const api = fakeApi({ replies: [['Домбыра дәстүрін сақтайын', 'Сөзімді тыңда, жалтармай'], ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай']] });
    const r = await new Rival({ api }).reply({ history: H(['user', user]), meter: 8 });
    expect(r.source).toBe('ai');
    expect(r.attempts).toBe(2);
    expect(r.degraded).toBe(false);
    const second = api.calls.filter((c) => c[0] === 'generate')[1][1];
    expect(second.feedback.join(' ')).toContain('syllables');
    expect(second.rhyme.key).toBe('ай');
  });
  test('после 3 неудач — лучший вариант с пометкой', async () => {
    const bad = ['Домбыра дәстүрін сақтайын', 'Тыңдап отыр бүкіл ел ғой'];
    const api = fakeApi({ replies: [bad, bad, bad] });
    const r = await new Rival({ api }).reply({ history: H(['user', user]), meter: 8 });
    expect(r.attempts).toBe(3);
    expect(r.degraded).toBe(true);
    expect(r.notice).toContain('толық орындай алмады');
  });
  test('судья вызывается только для формально верного ответа', async () => {
    const api = fakeApi({ replies: [['Домбыра дәстүрін сақтайын', 'Сөзімді тыңда, жалтармай'], ['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай']] });
    await new Rival({ api }).reply({ history: H(['user', user]), meter: 8 });
    expect(api.calls.filter((c) => c[0] === 'judge').length).toBe(1);
  });
  test('низкая оценка судьи → перегенерация', async () => {
    let n = 0;
    const api = fakeApi({ replies: [['Жауабым дайын, ойланбай', 'Сөзімді тыңда, жалтармай'], ['Сөйлейін енді тартынбай', 'Жауабым дайын, ойланбай']] });
    api.judge = async () => (n++ === 0 ? { coherence: 0.1, responds: false, reason: 'не по теме' } : { coherence: 0.8, responds: true, reason: 'ок' });
    const r = await new Rival({ api }).reply({ history: H(['user', user]), meter: 8 });
    expect(r.attempts).toBe(2);
    expect(r.degraded).toBe(false);
  });
  test('ИИ не подключён → офлайн-корпус с честной пометкой', async () => {
    const api = fakeApi({ available: false });
    const r = await new Rival({ api, random: () => 0.5 }).reply({ history: H(['user', user]), meter: 8 });
    expect(r.source).toBe('corpus');
    expect(r.notice).toContain('қосылмаған');
    expect(api.calls.length).toBe(0);
  });
  test('ошибка сервера ИИ → офлайн-корпус и причина', async () => {
    const api = fakeApi({ fail: 'Нет соединения с API' });
    const r = await new Rival({ api, random: () => 0.5 }).reply({ history: H(['user', user]), meter: 8 });
    expect(r.source).toBe('corpus');
    expect(r.notice).toContain('Нет соединения');
  });
  test('соперник начинает айтыс: opening и без рифмы-цели', async () => {
    const api = fakeApi({ replies: [['Халқыма сәлем жолдаймын', 'Сөйлейін енді тартынбай']] });
    const r = await new Rival({ api }).reply({ history: [], meter: 8, opening: true });
    const call = api.calls[0][1];
    expect(call.opening).toBe(true);
    expect(call.rhyme).toBe(null);
    expect(r.lines.length).toBe(2);
  });
  test('рифмы прошлых ответов передаются в avoid', async () => {
    const api = fakeApi({ replies: [['Мен де келдім аянбай', 'Сөйлейін енді тартынбай']] });
    await new Rival({ api }).reply({ history: H(['rival', 'Жауабым дайын, ойланбай'], ['user', user]), meter: 8 });
    expect(api.calls[0][1].avoid).toContain('ойланбай');
  });
});

describe('ai.api', () => {
  test('сетевая ошибка → понятное сообщение', async () => {
    const api = new KuiApi({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
    let err;
    try { await api.generate({}); } catch (e) { err = e; }
    expect(err.code).toBe('network');
    expect(err.message).toContain('Küi сервері қолжетімсіз');
  });
  test('ошибка API передаёт код и текст сервера', async () => {
    const api = new KuiApi({ fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ error: { code: 'rate_limited', message: 'Слишком много запросов' } }) }) });
    let err;
    try { await api.generate({}); } catch (e) { err = e; }
    expect(err.code).toBe('rate_limited');
    expect(err.status).toBe(429);
  });
  test('health без сервера → offline, без исключения', async () => {
    const api = new KuiApi({ fetchImpl: async () => { throw new TypeError('x'); } });
    const h = await api.health();
    expect(h.offline).toBe(true);
    expect(h.ai.available).toBe(false);
  });
});
