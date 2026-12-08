// Аудиодвижок: один AudioContext, микрофон, узел-детектор атак.
// Отвечает за то, чтобы микрофон выключался (гас индикатор) и узлы не копились.

const WORKLET_URL = new URL('./onset-worklet.js', import.meta.url);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.node = null;
    this.sink = null;
    this.workletReady = null;
    this.listeners = new Set();
  }

  context() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) throw new Error('Браузер Web Audio API-ді қолдамайды.');
      this.ctx = new AC({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  /** Задержки, о которых сообщает браузер (не всегда точны: нужна калибровка). */
  latencyInfo() {
    const c = this.ctx;
    const track = this.stream && this.stream.getAudioTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    return {
      base: c ? c.baseLatency || 0 : 0,
      output: c ? c.outputLatency || 0 : 0,
      input: typeof settings.latency === 'number' ? settings.latency : null,
      sampleRate: c ? c.sampleRate : null,
      device: track ? track.label : '',
    };
  }

  async startMic() {
    if (this.stream) return this.stream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Микрофон қолжетімсіз: Küi-ді http://localhost немесе https арқылы ашыңыз.');
    }
    try {
      // Без шумоподавления и автоусиления: они съедают атаки и выравнивают громкость акцентов.
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      const msg = e && e.name === 'NotAllowedError' ? 'Микрофонға рұқсат берілмеген. Оны сайт баптауларында рұқсат етіңіз.'
        : e && e.name === 'NotFoundError' ? 'Микрофон табылмады.' : 'Микрофонды қосу мүмкін болмады.';
      throw new Error(msg);
    }
    const c = this.context();
    this.source = c.createMediaStreamSource(this.stream);
    return this.stream;
  }

  /** Подключить детектор атак к микрофону. onMessage получает {type:'onset'|'level'|'recorded', ...}. */
  async startDetector(options = {}, onMessage) {
    await this.startMic();
    const c = this.context();
    if (!c.audioWorklet) throw new Error('Браузер AudioWorklet-ті қолдамайды: браузерді жаңартыңыз.');
    if (!this.workletReady) this.workletReady = c.audioWorklet.addModule(WORKLET_URL.href);
    await this.workletReady;
    this.stopDetector();
    this.node = new AudioWorkletNode(c, 'kui-onset', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: options });
    this.node.port.onmessage = (e) => onMessage && onMessage(e.data);
    this.sink = c.createGain();
    this.sink.gain.value = 0; // узел должен быть в графе, но в динамики ничего не идёт
    this.source.connect(this.node);
    this.node.connect(this.sink).connect(c.destination);
    return this.node;
  }

  configure(options) { if (this.node) this.node.port.postMessage({ type: 'config', options }); }

  /** Записать N секунд с микрофона (для калибровки шума). */
  record(seconds) {
    return new Promise((resolve, reject) => {
      if (!this.node) return reject(new Error('Детектор іске қосылмаған'));
      const prev = this.node.port.onmessage;
      const timer = setTimeout(() => { this.node.port.onmessage = prev; reject(new Error('Жазба аяқталмады')); }, (seconds + 3) * 1000);
      this.node.port.onmessage = (e) => {
        if (e.data && e.data.type === 'recorded') { clearTimeout(timer); this.node.port.onmessage = prev; resolve(e.data); } else if (prev) prev(e);
      };
      this.node.port.postMessage({ type: 'record', seconds });
    });
  }

  stopDetector() {
    if (this.node) {
      try { this.source && this.source.disconnect(this.node); } catch { /* уже отключён */ }
      this.node.port.onmessage = null;
      this.node.disconnect();
      this.node = null;
    }
    if (this.sink) { this.sink.disconnect(); this.sink = null; }
  }

  /** Полностью выключить микрофон (индикатор в браузере гаснет). */
  stopMic() {
    this.stopDetector();
    if (this.source) { this.source.disconnect(); this.source = null; }
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
  }
}

export const engine = new AudioEngine();
