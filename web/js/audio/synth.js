// Синтез звуков: щелчок метронома, щипок струны (Карплус–Стронг), шум.
// Используется для метронома, эталона, демо-режима и тестов детектора.

/** Детерминированный генератор случайных чисел (для воспроизводимых тестов). */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/**
 * Добавить в буфер щипок струны домбры (Карплус–Стронг: шум → линия задержки с усреднением).
 * @param {Float32Array} out @param {number} sr @param {number} t начало, с
 * @param {number} amp 0..1 @param {number} freq Гц @param {() => number} rand
 */
export function addPluck(out, sr, t, amp, freq = 147, rand = Math.random, dur = 0.6) {
  const start = Math.round(t * sr);
  const period = Math.max(2, Math.round(sr / freq));
  const line = new Float32Array(period).map(() => rand() * 2 - 1);
  const n = Math.min(out.length - start, Math.round(dur * sr));
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const a = line[idx], b = line[(idx + 1) % period];
    const y = 0.996 * 0.5 * (a + b);
    line[idx] = y;
    idx = (idx + 1) % period;
    if (start + i >= 0) out[start + i] += amp * a * (i < 24 ? i / 24 : 1);
  }
}

/** Щелчок метронома: короткий синус с огибающей (узкополосный, низкая плоскостность спектра). */
export function addClick(out, sr, t, amp = 0.5, freq = 1500) {
  const start = Math.round(t * sr), n = Math.round(0.03 * sr);
  for (let i = 0; i < n && start + i < out.length; i++) {
    if (start + i < 0) continue;
    const env = Math.min(1, i / (0.001 * sr)) * Math.exp(-i / (0.006 * sr));
    out[start + i] += amp * env * Math.sin((2 * Math.PI * freq * i) / sr);
  }
}

export function addNoise(out, level, rand = Math.random) {
  for (let i = 0; i < out.length; i++) out[i] += level * (rand() * 2 - 1);
}

/** Щелчок метронома в реальном времени. */
export function playClick(ctx, t, accent, dest = ctx.destination) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.3 : 0.15, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.07);
  return o;
}

/** Щипок в реальном времени (через буфер Карплуса–Стронга). */
export function playPluck(ctx, t, amp, freq = 147, dest = ctx.destination) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.round(sr * 0.7), sr);
  addPluck(buf.getChannelData(0), sr, 0, amp, freq);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(dest);
  src.start(t);
  return src;
}
