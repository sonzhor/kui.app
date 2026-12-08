// Пользователи: локальные профили на устройстве. Это не аккаунты с паролем:
// перенос между устройствами — через секретный ключ синхронизации (sync.js).

export const DEFAULT_SETTINGS = {
  meter: 8,
  lines: 2,
  theme: 'light',      // по умолчанию светлая тема; тёмную включают кнопкой
  tol: 0.07,
  latency: null,       // {value, method:'loopback'|'tap'|'manual', at, device}
  gateDb: -55,
  headphones: true,
  metronome: true,
  useJudge: true,
};

const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);

export class Profiles {
  constructor(storage, now = () => Date.now()) {
    this.s = storage;
    this.now = now;
    if (!this.list().length) this.create('Ақын');
  }

  list() { return this.s.get('profiles', []); }

  active() {
    const id = this.s.get('activeProfile');
    const list = this.list();
    return list.find((p) => p.id === id) || list[0] || null;
  }

  create(name) {
    const n = cleanName(name) || 'Ақын';
    const p = { id: uid(), name: n, createdAt: this.now(), settings: { ...DEFAULT_SETTINGS } };
    this.s.set('profiles', [...this.list(), p]);
    this.s.set('activeProfile', p.id);
    return p;
  }

  switch(id) {
    if (!this.list().some((p) => p.id === id)) throw new Error('Профиль табылмады');
    this.s.set('activeProfile', id);
  }

  rename(id, name) {
    const n = cleanName(name);
    if (!n) throw new Error('Есім бос болмауы керек');
    this._update(id, (p) => ({ ...p, name: n }));
  }

  remove(id) {
    const list = this.list().filter((p) => p.id !== id);
    if (!list.length) throw new Error('Жалғыз профильді жоюға болмайды');
    this.s.set('profiles', list);
    this.s.remove('progress.' + id);
    if (this.s.get('activeProfile') === id) this.s.set('activeProfile', list[0].id);
  }

  settings() { return { ...DEFAULT_SETTINGS, ...(this.active()?.settings || {}) }; }

  updateSettings(patch) {
    const a = this.active();
    this._update(a.id, (p) => ({ ...p, settings: { ...DEFAULT_SETTINGS, ...p.settings, ...patch } }));
    return this.settings();
  }

  setSyncKey(key) { const a = this.active(); this._update(a.id, (p) => ({ ...p, syncKey: key })); }

  _update(id, fn) { this.s.set('profiles', this.list().map((p) => (p.id === id ? fn(p) : p))); }
}
