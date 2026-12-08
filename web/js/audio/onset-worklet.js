// AudioWorkletProcessor: детектор атак в аудиопотоке.
// Время атаки считается по номеру отсчёта (currentFrame), то есть в часах AudioContext,
// без дрожания requestAnimationFrame. Задержку ввода вычитает основной поток (калибровка).

import { OnsetDetector } from './onset.js';

class OnsetProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.det = new OnsetDetector({ sampleRate, ...opts });
    this.meterEvery = Math.round(sampleRate * (opts.meterSec || 0.05)); // период сообщений об уровне
    this.meterAcc = 0; this.meterN = 0; this.meterPeak = 0;
    this.record = null; // запись тишины для калибровки шума
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'config') this.det.configure(m.options || {});
      if (m.type === 'record') this.record = { left: Math.round(m.seconds * sampleRate), chunks: [] };
    };
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const t = currentFrame / sampleRate;
    const onsets = this.det.process(ch, t);
    for (const o of onsets) this.port.postMessage({ type: 'onset', ...o });
    for (let i = 0; i < ch.length; i++) { const x = ch[i]; this.meterAcc += x * x; if (Math.abs(x) > this.meterPeak) this.meterPeak = Math.abs(x); }
    this.meterN += ch.length;
    if (this.meterN >= this.meterEvery) {
      this.port.postMessage({ type: 'level', rms: Math.sqrt(this.meterAcc / this.meterN), peak: this.meterPeak, time: t });
      this.meterAcc = 0; this.meterN = 0; this.meterPeak = 0;
    }
    if (this.record) {
      this.record.chunks.push(ch.slice());
      this.record.left -= ch.length;
      if (this.record.left <= 0) {
        const total = this.record.chunks.reduce((a, c) => a + c.length, 0);
        const all = new Float32Array(total);
        let off = 0;
        for (const c of this.record.chunks) { all.set(c, off); off += c.length; }
        this.port.postMessage({ type: 'recorded', samples: all, sampleRate }, [all.buffer]);
        this.record = null;
      }
    }
    return true;
  }
}

registerProcessor('kui-onset', OnsetProcessor);
