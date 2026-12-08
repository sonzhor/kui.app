// Клиент серверного API. Ключи ИИ хранятся только на сервере.

export class ApiError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MESSAGES = {
  network: 'Küi сервері қолжетімсіз. Оны README нұсқаулығы бойынша іске қосыңыз (start.bat / start.sh).',
  timeout: 'Сервер ұзақ уақыт жауап бермей тұр. Қайталап көріңіз.',
};

export class KuiApi {
  constructor({ base = '', fetchImpl = (...a) => fetch(...a), timeoutMs = 90000 } = {}) {
    this.base = base;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this._health = null;
  }

  async request(path, body, { method = body ? 'POST' : 'GET', timeoutMs = this.timeoutMs } = {}) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await this.fetch(this.base + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl ? ctrl.signal : undefined,
        credentials: 'same-origin',
      });
    } catch (e) {
      throw new ApiError(e && e.name === 'AbortError' ? 'timeout' : 'network', e && e.name === 'AbortError' ? MESSAGES.timeout : MESSAGES.network);
    } finally {
      if (timer) clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch { /* не JSON */ }
    if (!res.ok) {
      const err = (data && data.error) || {};
      throw new ApiError(err.code || 'http_' + res.status, err.message || `Сервер қатесі (${res.status})`, res.status);
    }
    return data;
  }

  /** Состояние сервера и ИИ; кэшируется на 30 с. */
  async health({ force = false } = {}) {
    if (!force && this._health && Date.now() - this._health.at < 30000) return this._health.data;
    try {
      const data = await this.request('/api/health', null, { timeoutMs: 5000 });
      this._health = { at: Date.now(), data };
      return data;
    } catch (e) {
      const data = { ok: false, ai: { available: false, detail: e.message }, sync: false, offline: true };
      this._health = { at: Date.now(), data };
      return data;
    }
  }

  generate(payload) { return this.request('/api/rival/generate', payload); }
  judge(payload) { return this.request('/api/rival/judge', payload, { timeoutMs: 45000 }); }
  syncPush(key, data) { return this.request('/api/sync/push', { key, data }, { timeoutMs: 15000 }); }
  syncPull(key) { return this.request('/api/sync/pull', { key }, { timeoutMs: 15000 }); }
}
