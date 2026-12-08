// Ритмическая сессия: метроном с упреждающим планировщиком, сбор атак с микрофона
// (или из демо-записи), компенсация задержки, итоговая оценка.

import { schedule, parsePattern } from './patterns.js';
import { evaluateSession } from './evaluate.js';
import { playClick, addPluck, addNoise, rng } from '../audio/synth.js';
import { detectOnsets } from '../audio/onset.js';

const LOOKAHEAD = 0.12; // с: насколько вперёд планируем щелчки
const TICK_MS = 25;

/**
 * Демо-игрок: синтезирует ЗВУК щипков с человеческими ошибками; этот звук потом
 * проходит через тот же детектор атак, что и микрофон.
 */
export function renderDemoPlayer(sched, sr, { seed = Date.now() % 100000, timingSd = 0.018, bias = 0.008, missRate = 0.06, extraRate = 0.04, restRate = 0.08 } = {}) {
  const r = rng(seed);
  const gauss = () => (r() + r() + r() + r() - 2) * 0.866; // ≈ N(0,1)
  const begin = sched.start - 0.3;
  const dur = sched.end - begin + 1.2;
  const buf = new Float32Array(Math.round(dur * sr));
  const truth = [];
  for (const e of sched.events) {
    if (e.kind === 'rest') {
      if (r() < restRate) { const t = e.t + gauss() * timingSd; addPluck(buf, sr, t - begin, 0.3, 196, r); truth.push({ t, type: 'rest' }); }
      continue;
    }
    if (r() < missRate) { truth.push({ t: e.t, type: 'miss' }); continue; }
    const t = e.t + bias + gauss() * timingSd;
    const amp = e.kind === 'A' ? 0.55 + r() * 0.15 : 0.18 + r() * 0.08;
    addPluck(buf, sr, t - begin, amp, e.kind === 'A' ? 147 : 196, r);
    truth.push({ t, type: 'hit' });
    if (r() < extraRate) { addPluck(buf, sr, t + 0.06 + r() * 0.04 - begin, 0.15, 220, r); truth.push({ t: t + 0.08, type: 'extra' }); }
  }
  addNoise(buf, 0.002, r);
  return { buf, begin, truth };
}

export class RhythmSession {
  /**
   * @param {object} o
   * @param {import('../audio/engine.js').AudioEngine} o.engine
   * @param {object} o.pattern @param {number} o.bpm @param {number} [o.bars]
   * @param {number} [o.tol] допуск, с @param {boolean} [o.metronome] @param {boolean} [o.headphones]
   * @param {number} [o.latency] с, вычитается из времени атак @param {number} [o.gateDb]
   * @param {(s:RhythmSession, ev?:object)=>void} [o.onUpdate] @param {(result:object)=>void} [o.onEnd]
   */
  constructor(o) {
    this.o = { bars: 4, tol: 0.07, metronome: true, headphones: true, latency: 0, ...o };
    this.engine = o.engine;
    this.onsets = [];
    this.rejected = 0;
    this.level = 0;
    this.phase = 'idle';
    this.nodes = [];
    this.timer = null;
  }

  get stepsPerBar() { return parsePattern(this.o.pattern).length; }

  async start(mode = 'mic') {
    this.mode = mode;
    const ctx = this.engine.context();
    this.sched = schedule(this.o.pattern, { bpm: this.o.bpm, bars: this.o.bars, t0: ctx.currentTime + 0.4, countInBars: 1 });
    this.clickIdx = 0;
    if (mode === 'mic') {
      await this.engine.startDetector({ gateDb: this.o.gateDb ?? -55 }, (m) => this._onMessage(m));
    } else {
      const demo = renderDemoPlayer(this.sched, ctx.sampleRate);
      this.demoTruth = demo.truth;
      const audio = ctx.createBuffer(1, demo.buf.length, ctx.sampleRate);
      audio.getChannelData(0).set(demo.buf);
      const src = ctx.createBufferSource();
      src.buffer = audio;
      src.connect(ctx.destination);
      src.start(demo.begin);
      this.nodes.push(src);
      // тот же детектор, что и для микрофона; атаки выдаются по мере воспроизведения
      this.demoQueue = detectOnsets(demo.buf, ctx.sampleRate, {}, demo.begin);
    }
    this.phase = 'countin';
    this.timer = setInterval(() => this._tick(), TICK_MS);
    this._tick();
  }

  _onMessage(m) {
    if (m.type === 'level') { this.level = m.rms; return; }
    if (m.type !== 'onset') return;
    const t = m.time - this.o.latency;
    // Щелчок метронома из динамиков: узкополосный звук около времени щелчка
    if (this.o.metronome && !this.o.headphones) {
      const near = this.sched.clicks.some((c) => Math.abs(t - c.t) < 0.03);
      if (near && m.flatness < 0.12) { this.rejected++; return; }
    }
    this._add({ ...m, time: t, raw: m.time });
  }

  _add(onset) {
    if (onset.time < this.sched.start - 0.5) return; // удары во время вступления не считаем
    this.onsets.push(onset);
    const near = this.sched.events.filter((e) => e.kind !== 'rest').reduce((b, e) => (!b || Math.abs(e.t - onset.time) < Math.abs(b.t - onset.time) ? e : b), null);
    const live = near ? { dt: onset.time - near.t, event: near } : null;
    this.o.onUpdate && this.o.onUpdate(this, { type: 'onset', onset, live });
  }

  _tick() {
    const ctx = this.engine.ctx;
    const now = ctx.currentTime;
    if (this.o.metronome) {
      while (this.clickIdx < this.sched.clicks.length && this.sched.clicks[this.clickIdx].t < now + LOOKAHEAD) {
        const c = this.sched.clicks[this.clickIdx++];
        if (c.t >= now - 0.01) {
          const n = playClick(ctx, c.t, c.accent);
          n.onended = () => { n._done = true; };
          this.nodes.push(n);
        }
      }
    }
    if (this.demoQueue) {
      while (this.demoQueue.length && this.demoQueue[0].time + 0.05 <= now) this._add(this.demoQueue.shift());
    }
    this.nodes = this.nodes.filter((n) => !n._done);
    this.phase = now < this.sched.start ? 'countin' : now <= this.sched.end ? 'play' : 'tail';
    this.o.onUpdate && this.o.onUpdate(this, { type: 'tick', now });
    if (now > this.sched.end + 0.35) this.finish();
  }

  /** Остановить: щелчки и демо-звук глушатся сразу; оцениваются только сыгранные доли. */
  stop() { this.finish(true); }

  finish(early = false) {
    if (this.phase === 'done' || this.phase === 'idle') return;
    clearInterval(this.timer);
    const ctx = this.engine.ctx;
    const now = ctx.currentTime;
    for (const n of this.nodes) { try { n.stop(); } catch { /* уже остановлен */ } }
    this.nodes = [];
    if (this.mode === 'mic') this.engine.stopMic();
    this.phase = 'done';
    const result = evaluateSession({
      events: this.sched.events, onsets: this.onsets, tol: this.o.tol, stepDur: this.sched.stepDur,
      bpm: this.o.bpm, stopTime: early ? now : Infinity, stepsPerBar: this.stepsPerBar,
    });
    result.mode = this.mode;
    result.rejectedEcho = this.rejected;
    result.stoppedEarly = early && now < this.sched.end;
    this.result = result;
    this.o.onEnd && this.o.onEnd(result, this);
  }
}
