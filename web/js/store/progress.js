// Прогресс: история занятий, навыки (освоение 0–100, опыт), статистика по дням.

export const SKILLS = {
  meter: { name: 'Буын', hint: 'жол өлшемі' },
  rhyme: { name: 'Ұйқас', hint: 'жол соңының үндесуі' },
  improv: { name: 'Суырыпсалма', hint: 'дайындықсыз айту' },
  rhythm: { name: 'Ырғақ', hint: 'ырғақ дәлдігі' },
  tempo: { name: 'Қарқын', hint: 'бірқалыпты екпін' },
};

export const LEVELS = [
  { id: 'beginner', name: 'Бастауыш', min: 0 },
  { id: 'intermediate', name: 'Орта', min: 45 },
  { id: 'advanced', name: 'Жоғары', min: 75 },
];

const HISTORY_CAP = 1000;
const ALPHA = 0.25; // вес нового результата в «освоении»
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export { dayKey };

function emptyState() {
  return { skills: Object.fromEntries(Object.keys(SKILLS).map((k) => [k, { mastery: 0, xp: 0, count: 0, recent: [] }])), history: [], best: {}, daily: {} };
}

export class Progress {
  constructor(storage, profileId, now = () => Date.now()) {
    this.s = storage;
    this.key = 'progress.' + profileId;
    this.now = now;
    const st = this.s.get(this.key, null);
    this.state = st && st.skills ? { ...emptyState(), ...st, skills: { ...emptyState().skills, ...st.skills } } : emptyState();
  }

  save() { this.s.set(this.key, this.state); }

  /**
   * @param {{type:string, title:string, skills:Object<string, number>, detail?:object}} ev
   *   skills — оценки 0..1 по навыкам, затронутым занятием
   */
  record(ev) {
    const at = this.now();
    const entry = { at, type: ev.type, title: String(ev.title || '').slice(0, 120), skills: {}, detail: ev.detail || null };
    for (const [k, v] of Object.entries(ev.skills || {})) {
      if (!SKILLS[k] || typeof v !== 'number' || Number.isNaN(v)) continue;
      const score = Math.max(0, Math.min(1, v));
      const sk = this.state.skills[k];
      sk.mastery = sk.count === 0 ? score * 100 * 0.6 : sk.mastery * (1 - ALPHA) + score * 100 * ALPHA;
      sk.mastery = Math.round(sk.mastery * 10) / 10;
      sk.xp += Math.round(score * 10);
      sk.count += 1;
      sk.recent = [...sk.recent, Math.round(score * 100)].slice(-10);
      entry.skills[k] = Math.round(score * 100);
    }
    if (ev.best) {
      const { key, value } = ev.best;
      if (!(this.state.best[key] >= value)) this.state.best[key] = value;
    }
    this.state.history = [...this.state.history, entry].slice(-HISTORY_CAP);
    this.save();
    return entry;
  }

  skills() {
    return Object.entries(SKILLS).map(([id, meta]) => {
      const sk = this.state.skills[id];
      const r = sk.recent;
      const last = r.slice(-3), prev = r.slice(-6, -3);
      const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
      const trend = last.length && prev.length ? Math.round(avg(last) - avg(prev)) : null;
      return { id, ...meta, mastery: Math.round(sk.mastery), xp: sk.xp, count: sk.count, trend };
    });
  }

  /** Уровень: среднее освоение навыков, по которым было хотя бы 3 занятия. */
  level() {
    const sk = this.skills().filter((s) => s.count >= 3);
    const avg = sk.length ? sk.reduce((a, s) => a + s.mastery, 0) / sk.length : 0;
    const lv = [...LEVELS].reverse().find((l) => avg >= l.min && (l.id === 'beginner' || sk.length >= 2)) || LEVELS[0];
    const next = LEVELS[LEVELS.indexOf(lv) + 1] || null;
    return { ...lv, average: Math.round(avg), next, toNext: next ? Math.max(0, Math.round(next.min - avg)) : 0 };
  }

  history(limit = 50) { return this.state.history.slice(-limit).reverse(); }

  best(key) { return this.state.best[key] ?? null; }

  /** Занятия по дням за последние n дней и серия дней подряд. */
  stats(days = 14) {
    const now = this.now();
    const byDay = new Map();
    for (const h of this.state.history) byDay.set(dayKey(h.at), (byDay.get(dayKey(h.at)) || 0) + 1);
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const k = dayKey(now - i * 86400000);
      series.push({ day: k, count: byDay.get(k) || 0 });
    }
    let streak = 0;
    for (let i = 0; ; i++) {
      const k = dayKey(now - i * 86400000);
      if (byDay.get(k)) streak++;
      else if (i === 0) continue; // сегодня ещё не занимались — серия не обрывается
      else break;
      if (i > 3650) break;
    }
    return { series, streak, total: this.state.history.length, days: byDay.size };
  }

  dailyDone(day) { return this.state.daily[day] || []; }

  dailyXP() {
    if (Number.isFinite(this.state.dailyXP)) return this.state.dailyXP;
    return Object.values(this.state.daily || {}).reduce((sum, ids) =>
      sum + (Array.isArray(ids) ? new Set(ids).size * 20 : 0), 0);
  }

  markDaily(day, taskId) {
    const done = new Set(this.dailyDone(day));
    if (done.has(taskId)) return;
    this.state.dailyXP = this.dailyXP() + 20;
    done.add(taskId);
    this.state.daily = { ...this.state.daily, [day]: [...done] };
    // храним только последние 60 дней
    const keys = Object.keys(this.state.daily).sort().slice(-60);
    this.state.daily = Object.fromEntries(keys.map((k) => [k, this.state.daily[k]]));
    this.save();
  }

  export() { return JSON.parse(JSON.stringify(this.state)); }

  import(data) {
    if (!data || typeof data !== 'object' || !data.skills || !Array.isArray(data.history)) throw new Error('Жетістік деректерінің пішімі қате');
    const base = emptyState();
    this.state = { ...base, ...data, skills: { ...base.skills, ...data.skills }, history: data.history.slice(-HISTORY_CAP) };
    this.save();
  }
}
