// Хранилище: localStorage с префиксом, версией схемы и миграциями.
// Backend подменяется (память) в тестах и в браузерах с запретом localStorage.

export const SCHEMA_VERSION = 2;
const PREFIX = 'kui.v2.';

export function memoryBackend(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

function defaultBackend() {
  try {
    const ls = globalThis.localStorage;
    const t = '__kui_test__';
    ls.setItem(t, '1');
    ls.removeItem(t);
    return { backend: ls, persistent: true };
  } catch {
    return { backend: memoryBackend(), persistent: false };
  }
}

export class Storage {
  constructor(backend) {
    if (backend) { this.backend = backend; this.persistent = true; } else Object.assign(this, defaultBackend());
    this.listeners = new Set();
  }

  get(key, fallback = null) {
    try {
      const raw = this.backend.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback; // повреждённые данные не роняют приложение
    }
  }

  set(key, value) {
    try {
      this.backend.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) {
      // QuotaExceededError: сообщаем подписчикам, данные в памяти остаются
      this.listeners.forEach((fn) => fn({ type: 'error', key, error: e }));
      return false;
    }
    this.listeners.forEach((fn) => fn({ type: 'set', key }));
    return true;
  }

  remove(key) { this.backend.removeItem(PREFIX + key); }

  keys() {
    const out = [];
    for (let i = 0; i < this.backend.length; i++) {
      const k = this.backend.key(i);
      if (k && k.startsWith(PREFIX)) out.push(k.slice(PREFIX.length));
    }
    return out;
  }

  /** Старые ключи прототипа (kui_best_<рисунок>) → записи в истории. Возвращает перенесённое. */
  migrateLegacy() {
    if (this.get('migrated', false)) return [];
    const legacyNames = ['konyr', 'kuishi', 'shabys'];
    const found = [];
    for (let i = 0; i < 3; i++) {
      const raw = this.backend.getItem('kui_best_' + i);
      if (raw !== null && !Number.isNaN(+raw)) found.push({ pattern: legacyNames[i], best: +raw });
    }
    this.set('migrated', true);
    this.set('schema', SCHEMA_VERSION);
    return found;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}
