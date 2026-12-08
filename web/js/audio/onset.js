// Детектор музыкальных атак (onset detection) без зависимостей.
// Работает одинаково в AudioWorklet (реальное время) и офлайн (тесты, демо).
//
// Метод (Bello et al., 2005; Böck & Widmer, 2013 — упрощённо):
//   окно Ханна 1024, шаг 256 → |FFT| → логарифмическое сжатие log(1 + γ|X|)
//   → спектральный поток (сумма положительных приростов) в полосе 150 Гц – 6 кГц
//   → адаптивный порог: медиана + k·MAD за последние ~0,5 с + δ
//   → локальный максимум с заглядыванием вперёд на 2 кадра, минимальный интервал между атаками,
//     шумовой порог по уровню (калибруется).
// После атаки 50 мс измеряется пиковый уровень (для акцента) и спектральная
// плоскостность/центроид (отличить щелчок метронома от щипка струны).

/** Итеративное БПФ по основанию 2 (на месте). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2], ai = im[i + k + len / 2];
        const tr = ar * cr - ai * ci, ti = ar * ci + ai * cr;
        re[i + k + len / 2] = re[i + k] - tr; im[i + k + len / 2] = im[i + k] - ti;
        re[i + k] += tr; im[i + k] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

function median(arr) {
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const DEFAULTS = {
  frameSize: 1024,
  hop: 256,
  fmin: 150,
  fmax: 6000,
  gamma: 100,
  k: 2.0,           // множитель MAD
  delta: 0.6,       // абсолютная добавка к порогу (в единицах потока)
  windowSec: 0.5,   // окно адаптивного порога
  minIoi: 0.06,     // минимум между атаками, с
  gateDb: -55,      // уровень кадра ниже — тишина (калибруется по шуму)
  minRiseDb: 3,     // атака = рост энергии: пик выше минимума за 30 мс до него
  relDelta: 0.08,   // порог не ниже 8 % от недавнего максимума потока
  lookahead: 2,     // кадров
  accentWindow: 0.05,
};

export class OnsetDetector {
  constructor(opts = {}) {
    this.sr = opts.sampleRate || 48000;
    this.o = { ...DEFAULTS, ...opts };
    const N = this.o.frameSize;
    this.win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    this.buf = new Float32Array(N);
    this.filled = 0;          // сколько новых отсчётов с прошлого кадра
    this.total = 0;           // всего отсчётов принято
    this.re = new Float64Array(N);
    this.im = new Float64Array(N);
    this.prevMag = null;
    this.b0 = Math.max(1, Math.floor((this.o.fmin * N) / this.sr));
    this.b1 = Math.min(N / 2 - 1, Math.ceil((this.o.fmax * N) / this.sr));
    this.histLen = Math.max(8, Math.round((this.o.windowSec * this.sr) / this.o.hop));
    this.frames = [];         // {t, flux, db, centroid, flatness}
    this.lastOnset = -1e9;
    this.pending = [];        // атаки, ждущие измерения уровня
    this.t0 = null;
  }

  configure(opts) { Object.assign(this.o, opts); }

  _frame(endSample) {
    const N = this.o.frameSize;
    let energy = 0;
    for (let i = 0; i < N; i++) {
      const x = this.buf[i];
      energy += x * x;
      this.re[i] = x * this.win[i];
      this.im[i] = 0;
    }
    fft(this.re, this.im);
    const half = N / 2;
    const mag = new Float32Array(half);
    let flux = 0, num = 0, den = 0, logSum = 0, linSum = 0, cnt = 0;
    for (let b = 1; b < half; b++) {
      const m = Math.hypot(this.re[b], this.im[b]);
      const c = Math.log1p(this.o.gamma * m);
      mag[b] = c;
      if (b >= this.b0 && b <= this.b1) {
        if (this.prevMag) { const d = c - this.prevMag[b]; if (d > 0) flux += d; }
        num += b * m; den += m;
        logSum += Math.log(m + 1e-12); linSum += m; cnt++;
      }
    }
    this.prevMag = mag;
    const rms = Math.sqrt(energy / N);
    const db = 20 * Math.log10(rms + 1e-9);
    const centroid = den > 0 ? ((num / den) * this.sr) / N : 0;
    const flatness = linSum > 0 ? Math.exp(logSum / cnt) / (linSum / cnt) : 0;
    // время кадра: центр окна
    const t = this.t0 + (endSample - N / 2) / this.sr;
    return { t, flux, db, rms, centroid, flatness };
  }

  /**
   * @param {Float32Array} samples
   * @param {number} startTime время первого отсчёта, с (часы AudioContext)
   * @returns {Array<{time:number, strength:number, level:number, centroid:number, flatness:number}>}
   */
  process(samples, startTime) {
    if (this.t0 === null) this.t0 = startTime - this.total / this.sr;
    const out = [];
    const N = this.o.frameSize, hop = this.o.hop;
    let i = 0;
    while (i < samples.length) {
      const take = Math.min(hop - this.filled, samples.length - i);
      this.buf.copyWithin(0, take);
      this.buf.set(samples.subarray(i, i + take), N - take);
      this.filled += take; this.total += take; i += take;
      if (this.filled === hop) {
        this.filled = 0;
        const f = this._frame(this.total);
        this.frames.push(f);
        if (this.frames.length > this.histLen + 16) this.frames.shift();
        this._pick(out);
        this._measurePending(f, out);
      }
    }
    return out;
  }

  _pick(out) {
    const L = this.o.lookahead, F = this.frames;
    const c = F.length - 1 - L;
    if (c < 1) return;
    const cur = F[c];
    for (let j = Math.max(0, c - L); j <= c + L; j++) {
      if (j !== c && F[j].flux > cur.flux) return;
      if (j < c && F[j].flux === cur.flux) return;
    }
    const hist = F.slice(Math.max(0, c - this.histLen), c).map((f) => f.flux);
    if (hist.length < 4) return;
    const med = median(hist);
    const mad = median(hist.map((x) => Math.abs(x - med)));
    // недавний максимум потока с затуханием ~2 с: громкий удар поднимает порог для хвоста
    this.peakFlux = Math.max((this.peakFlux || 0) * Math.pow(0.5, this.o.hop / this.sr / 0.7), F[F.length - 1].flux);
    const thr = med + this.o.k * mad + Math.max(this.o.delta, this.o.relDelta * this.peakFlux);
    if (cur.flux <= thr) return;
    const peakDb = Math.max(...F.slice(c, F.length).map((f) => f.db));
    if (peakDb < this.o.gateDb) return;
    const before = F.slice(Math.max(0, c - 6), c).map((f) => f.db);
    if (before.length && peakDb - Math.min(...before) < this.o.minRiseDb) return;
    if (cur.t - this.lastOnset < this.o.minIoi) return;
    this.lastOnset = cur.t;
    this.pending.push({ time: cur.t, strength: cur.flux - thr, level: -Infinity, centroid: cur.centroid, flatness: cur.flatness, until: cur.t + this.o.accentWindow });
  }

  _measurePending(f, out) {
    for (const p of this.pending) {
      if (f.t >= p.time - 0.002) p.level = Math.max(p.level, f.db);
    }
    while (this.pending.length && f.t >= this.pending[0].until) {
      const p = this.pending.shift();
      delete p.until;
      out.push(p);
    }
  }

  /** Сбросить хвост (в конце офлайн-анализа). */
  flush() {
    const out = this.pending.map((p) => { const q = { ...p }; delete q.until; return q; });
    this.pending = [];
    return out;
  }
}

/** Офлайн-анализ целого буфера (для тестов, демо и калибровки по записи). */
export function detectOnsets(samples, sampleRate, opts = {}, startTime = 0) {
  const d = new OnsetDetector({ sampleRate, ...opts });
  const chunk = 128;
  const res = [];
  for (let i = 0; i < samples.length; i += chunk) res.push(...d.process(samples.subarray(i, i + chunk), startTime + i / sampleRate));
  res.push(...d.flush());
  return res;
}
