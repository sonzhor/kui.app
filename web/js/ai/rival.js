// Соперник по айтысу: генерация через сервер (LLM) → проверка → повторная генерация.
// Без доступного ИИ — офлайн-корпус с явной пометкой.

import { validateReply } from './validator.js';
import { corpusReply } from './corpus.js';
import { analyzeLine } from '../lang/analyze.js';

export const MAX_ATTEMPTS = 3;

export class Rival {
  /**
   * @param {{api: import('./api.js').KuiApi, maxAttempts?: number, useJudge?: boolean, random?: () => number}} opts
   */
  constructor({ api, maxAttempts = MAX_ATTEMPTS, useJudge = true, random = Math.random }) {
    this.api = api;
    this.maxAttempts = maxAttempts;
    this.useJudge = useJudge;
    this.random = random;
  }

  async mode() {
    const h = await this.api.health();
    return h.ai && h.ai.available ? { mode: 'ai', model: h.ai.model, provider: h.ai.provider } : { mode: 'offline', detail: h.ai ? h.ai.detail : '' };
  }

  /**
   * @param {object} p
   * @param {Array<{role:'user'|'rival', text:string}>} p.history вся история (последняя реплика — пользователя, если не opening)
   * @param {number} p.meter
   * @param {2|4} [p.lines]
   * @param {string} [p.level]
   * @param {string} [p.topic]
   * @param {boolean} [p.opening] соперник начинает
   * @param {(e:{attempt:number, phase:string})=>void} [p.onProgress]
   */
  async reply({ history, meter, lines = 2, level = 'intermediate', topic = '', opening = false, onProgress = () => {} }) {
    const lastUser = [...history].reverse().find((h) => h.role === 'user');
    const targetLine = opening || !lastUser ? null : lastUser.text;
    const m = await this.mode();
    if (m.mode === 'ai') {
      try {
        return await this._aiReply({ history, meter, lines, level, topic, opening, targetLine, onProgress, model: m.model, provider: m.provider });
      } catch (e) {
        const off = this._corpusReply({ history, meter, lines, targetLine });
        off.notice = [`ЖИ қолжетімсіз (${e.message}). Жауап офлайн жинақтан алынды.`, off.notice].filter(Boolean).join(' ');
        return off;
      }
    }
    const off = this._corpusReply({ history, meter, lines, targetLine });
    off.notice = ['ЖИ-қарсылас қосылмаған: жауап офлайн жинақтан өлшемі мен ұйқасы бойынша таңдалды, репликаңыздың мағынасы ескерілмейді.', off.notice].filter(Boolean).join(' ');
    return off;
  }

  async _aiReply({ history, meter, lines, level, topic, opening, targetLine, onProgress, model, provider }) {
    const target = targetLine ? analyzeLine(targetLine) : null;
    const avoid = history.filter((h) => h.role === 'rival').slice(-8).map((h) => analyzeLine(h.text).rhymeWord).filter(Boolean);
    const attempts = [];
    let feedback = [];
    let best = null;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      onProgress({ attempt, phase: 'generate' });
      const out = await this.api.generate({
        history: history.slice(-16).map((h) => ({ role: h.role, text: h.text.slice(0, 300) })),
        meter, lines, level, topic, opening: opening && !targetLine,
        rhyme: target ? { word: target.rhymeWord, key: target.rhymeKey } : null,
        feedback: feedback.slice(0, 8).map((f) => f.slice(0, 300)),
        avoid: [...new Set(avoid)].slice(0, 30),
      });
      let v = validateReply({ lines: out.lines, meter, targetLine, history, expectLines: lines });
      // Судью зовём только для формально верного ответа: экономим запросы.
      const formalOk = v.checks.length && v.checks.filter((c) => c.id !== 'coherence').every((c) => c.ok);
      let judge = null;
      if (this.useJudge && formalOk && targetLine) {
        onProgress({ attempt, phase: 'judge' });
        try {
          judge = await this.api.judge({ context: [targetLine], reply: out.lines });
          v = validateReply({ lines: out.lines, meter, targetLine, history, judge, expectLines: lines });
        } catch { /* без судьи связность остаётся «не проверена» */ }
      }
      const rec = { lines: out.lines, gist: out.gist, link: out.link, validation: v, judge };
      attempts.push(rec);
      if (!best || v.score > best.validation.score) best = rec;
      if (v.ok) break;
      feedback = v.feedback;
    }
    const final = attempts.find((a) => a.validation.ok) || best;
    return {
      source: 'ai', provider, model,
      lines: final.lines, gist: final.gist, link: final.link,
      validation: final.validation,
      attempts: attempts.length,
      degraded: !final.validation.ok,
      notice: final.validation.ok ? '' : `Модель ${attempts.length} әрекетте талапты толық орындай алмады: ең жақсы нұсқа көрсетілді, қателері белгіленді.`,
    };
  }

  _corpusReply({ history, meter, lines, targetLine }) {
    const r = corpusReply({ meter, lines, targetLine, history, random: this.random });
    if (!r.lines.length) {
      return { source: 'corpus', lines: [], validation: null, degraded: true, attempts: 0, notice: r.reason };
    }
    const validation = validateReply({ lines: r.lines, meter, targetLine, history, expectLines: lines });
    return { source: 'corpus', lines: r.lines, validation, degraded: !r.complete || !validation.ok, attempts: 1, notice: r.reason || '' };
  }
}
