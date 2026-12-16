/**
 * Весь звук синтезируется через Web Audio — никаких записей.
 * Позиционные звуки (ответ, шаги существа) идут через HRTF-панорамирование,
 * а если между игроком и источником стена — приглушаются фильтром.
 * AudioContext создаётся только после клика «Играть» (политика автозапуска браузеров).
 */
import { rng } from '../render/textures';

interface Positional {
  x: number;
  y: number;
  z: number;
  occluded: boolean;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noiseBuf!: AudioBuffer;
  private ambientStarted = false;
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private volume = 0.8;
  private muted = false;

  /** Вызывать из обработчика клика. */
  async init(): Promise<void> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this.makeImpulse(2.8);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.55;
      this.reverbSend.connect(this.reverb).connect(this.master);
      this.noiseBuf = this.makeNoise(2);
      this.applyVolume();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
    this.startAmbient();
  }

  get ready(): boolean {
    return !!this.ctx;
  }

  setVolume(v: number): void {
    this.volume = v;
    this.applyVolume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** Пауза: всё время звука останавливается вместе с игрой. */
  suspend(): void {
    void this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    void this.ctx?.resume().catch(() => undefined);
  }

  /** Перезапуск: обрываем все одноразовые звуки (фон остаётся). */
  stopAll(): void {
    for (const v of this.voices) {
      try {
        v.stop();
      } catch {
        /* уже остановлен */
      }
    }
    this.voices.clear();
  }

  setListener(x: number, y: number, z: number, fx: number, fz: number): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(0, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
      (l as unknown as { setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }).setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  // ------------------------------------------------------------------ helpers
  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const r = rng(42);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    return buf;
  }

  private makeImpulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const r = rng(7);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // ранние отражения бетонного коридора + длинный хвост
        const early = i < ctx.sampleRate * 0.08 && r() > 0.985 ? 0.8 : 0;
        d[i] = ((r() * 2 - 1) * Math.pow(1 - t, 3.2) + early * (1 - t)) * 0.6;
      }
    }
    return buf;
  }

  private track<T extends AudioScheduledSourceNode>(n: T): T {
    this.voices.add(n);
    n.onended = () => this.voices.delete(n);
    return n;
  }

  private dest(pos: Positional | null, wet = 0.3): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    let out: AudioNode = g;
    if (pos) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = pos.occluded ? 420 : 8000;
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = 2;
      pan.maxDistance = 60;
      pan.rolloffFactor = 1.2;
      pan.positionX.value = pos.x;
      pan.positionY.value = pos.y;
      pan.positionZ.value = pos.z;
      g.connect(lp).connect(pan);
      out = pan;
    }
    out.connect(this.sfx);
    const send = ctx.createGain();
    send.gain.value = wet;
    out.connect(send).connect(this.reverbSend);
    return g;
  }

  private noiseSource(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    return this.track(s);
  }

  // ------------------------------------------------------------------ фон
  private startAmbient(): void {
    if (this.ambientStarted || !this.ctx) return;
    this.ambientStarted = true;
    const ctx = this.ctx;
    // низкий гул вентиляции: шум через узкий фильтр + медленная модуляция
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    lp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.32;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 60;
    lfo.connect(lfoG).connect(lp.frequency);
    n.connect(lp).connect(g).connect(this.master);
    n.start();
    lfo.start();
    // сетевой гул 50 Гц
    const hum = ctx.createOscillator();
    hum.frequency.value = 50;
    const hum2 = ctx.createOscillator();
    hum2.frequency.value = 100.4;
    const hg = ctx.createGain();
    hg.gain.value = 0.018;
    hum.connect(hg);
    hum2.connect(hg);
    hg.connect(this.master);
    hum.start();
    hum2.start();
  }

  /** Далёкий металлический скрип — фон, на игру не влияет. */
  creak(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = this.track(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t);
    o.frequency.linearRampToValueAtTime(140, t + 1.4);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.3);
    g.gain.linearRampToValueAtTime(0, t + 1.4);
    o.connect(bp).connect(g).connect(this.dest(pos, 0.8));
    o.start(t);
    o.stop(t + 1.5);
  }

  // ------------------------------------------------------------------ игрок
  /** Собственный импульс: короткий «звенящий» щелчок с эхом. */
  pulse(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(null, 0.9);
    for (const [f0, f1, a] of [
      [1320, 880, 0.32],
      [2640, 1500, 0.08],
    ] as const) {
      const o = this.track(ctx.createOscillator());
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.6);
    }
    const n = this.noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.12, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    n.connect(hp).connect(ng).connect(out);
    n.start(t);
    n.stop(t + 0.05);
  }

  /** Импульс ещё восстанавливается. */
  pulseDenied(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = this.track(ctx.createOscillator());
    o.type = 'triangle';
    o.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(g).connect(this.dest(null, 0));
    o.start(t);
    o.stop(t + 0.1);
  }

  playerStep(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500 + Math.random() * 200;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.035, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.connect(bp).connect(g).connect(this.dest(null, 0.15));
    n.start(t, Math.random());
    n.stop(t + 0.1);
  }

  /** Удар сердца «лаб-даб»: два глухих низких толчка. level 0…1. */
  heartbeat(level: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(null, 0.04);
    for (const [dt, amp, f0] of [
      [0, 1, 62],
      [0.17, 0.6, 52],
    ] as const) {
      const o = this.track(ctx.createOscillator());
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + dt);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + dt + 0.14);
      const g = ctx.createGain();
      const peak = 0.05 + 0.38 * level * amp;
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(peak, t + dt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.2);
      o.connect(g).connect(out);
      o.start(t + dt);
      o.stop(t + dt + 0.22);
    }
  }

  // ------------------------------------------------------------------ существо
  /** Чужой ответ: «неправильная» копия импульса — ниже, с заиканием и щелчками. */
  echoAnswer(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(pos, 0.8);
    for (const delay of [0, 0.42]) {
      const o = this.track(ctx.createOscillator());
      o.type = 'triangle';
      o.frequency.setValueAtTime(700, t + delay);
      o.frequency.exponentialRampToValueAtTime(330, t + delay + 0.5);
      const o2 = this.track(ctx.createOscillator());
      o2.type = 'sine';
      o2.frequency.setValueAtTime(707, t + delay);
      o2.frequency.exponentialRampToValueAtTime(318, t + delay + 0.5);
      // «заикание» — амплитудная модуляция прямоугольником
      const trem = this.track(ctx.createOscillator());
      trem.type = 'square';
      trem.frequency.value = 17;
      const tremG = ctx.createGain();
      tremG.gain.value = 0.5;
      const g = ctx.createGain();
      const lvl = delay === 0 ? 0.3 : 0.14;
      g.gain.setValueAtTime(0, t + delay);
      g.gain.linearRampToValueAtTime(lvl, t + delay + 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.75);
      const am = ctx.createGain();
      am.gain.value = 0.5;
      trem.connect(tremG).connect(am.gain);
      o.connect(am);
      o2.connect(am);
      am.connect(g).connect(out);
      for (const s of [o, o2, trem]) {
        s.start(t + delay);
        s.stop(t + delay + 0.8);
      }
    }
    this.clicks(pos, 5, 0.28, 0.85);
  }

  /** Серия сухих щелчков — так существо «ощупывает» пространство. */
  clicks(pos: Positional, count = 4, level = 0.2, delay = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(pos, 0.6);
    for (let i = 0; i < count; i++) {
      const tt = t + delay + i * (0.07 + i * 0.012);
      const n = this.noiseSource();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200 - i * 150;
      bp.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, tt);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 0.025);
      n.connect(bp).connect(g).connect(out);
      n.start(tt, i * 0.1);
      n.stop(tt + 0.03);
    }
  }

  creatureStep(pos: Positional, heavy: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(pos, 0.45);
    const o = this.track(ctx.createOscillator());
    o.type = 'sine';
    o.frequency.setValueAtTime(85, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0, t);
    g.gain.linearRampToValueAtTime(0.55 * heavy, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.25);
    const n = this.noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.3 * heavy, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    n.connect(lp).connect(ng).connect(out);
    n.start(t, Math.random());
    n.stop(t + 0.14);
    // скрежет когтя по бетону иногда
    if (Math.random() < 0.3) {
      const s = this.noiseSource();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200;
      bp.Q.value = 3;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0, t + 0.05);
      sg.gain.linearRampToValueAtTime(0.05 * heavy, t + 0.09);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      s.connect(bp).connect(sg).connect(out);
      s.start(t + 0.05, Math.random());
      s.stop(t + 0.32);
    }
  }

  /** Резкий звук: существо заметило игрока. */
  spotted(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(pos, 0.5);
    const o = this.track(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(240, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.6);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(bp).connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.75);
  }

  caught(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(null, 0.6);
    const n = this.noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(200, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    n.connect(lp).connect(g).connect(out);
    n.start(t);
    n.stop(t + 1.5);
    const o = this.track(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 1.3);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.3, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    o.connect(og).connect(out);
    o.start(t);
    o.stop(t + 1.5);
  }

  // ------------------------------------------------------------------ окружение
  /** Щиток: тяжёлый щелчок рубильника, реле и нарастающий гул. */
  panel(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(pos, 0.7);
    const n = this.noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    n.connect(lp).connect(g).connect(out);
    n.start(t);
    n.stop(t + 0.2);
    for (let i = 0; i < 4; i++) {
      const tt = t + 0.25 + i * 0.11;
      const c = this.noiseSource();
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.18, tt);
      cg.gain.exponentialRampToValueAtTime(0.001, tt + 0.02);
      c.connect(cg).connect(out);
      c.start(tt, i * 0.2);
      c.stop(tt + 0.03);
    }
    const hum = this.track(ctx.createOscillator());
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(45, t + 0.4);
    hum.frequency.exponentialRampToValueAtTime(100, t + 2.0);
    const hl = ctx.createBiquadFilter();
    hl.type = 'lowpass';
    hl.frequency.value = 400;
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0, t + 0.4);
    hg.gain.linearRampToValueAtTime(0.16, t + 1.4);
    hg.gain.linearRampToValueAtTime(0, t + 3.0);
    hum.connect(hl).connect(hg).connect(out);
    hum.start(t + 0.4);
    hum.stop(t + 3.1);
  }

  /** Далёкий сигнал готовности двери (после включения щитка). */
  doorReadyBeep(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 1.2;
    const out = this.dest(pos, 0.9);
    for (let i = 0; i < 2; i++) {
      const o = this.track(ctx.createOscillator());
      o.type = 'square';
      o.frequency.value = 880;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + i * 0.3);
      g.gain.linearRampToValueAtTime(0.08, t + i * 0.3 + 0.01);
      g.gain.linearRampToValueAtTime(0, t + i * 0.3 + 0.15);
      o.connect(g).connect(out);
      o.start(t + i * 0.3);
      o.stop(t + i * 0.3 + 0.18);
    }
  }

  doorDenied(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = this.track(ctx.createOscillator());
    o.type = 'square';
    o.frequency.value = 140;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.setValueAtTime(0.09, t + 0.25);
    g.gain.linearRampToValueAtTime(0, t + 0.3);
    o.connect(lp).connect(g).connect(this.dest(null, 0.3));
    o.start(t);
    o.stop(t + 0.32);
  }

  doorOpen(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.dest(null, 0.6);
    const n = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.linearRampToValueAtTime(2500, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.3);
    g.gain.linearRampToValueAtTime(0, t + 1.8);
    n.connect(bp).connect(g).connect(out);
    n.start(t);
    n.stop(t + 1.9);
  }
}
