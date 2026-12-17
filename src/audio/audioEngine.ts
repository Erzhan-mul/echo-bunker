/**
 * Весь звук синтезируется через Web Audio — никаких записей.
 * Позиционные звуки (ответ, шаги существа) идут через HRTF-панорамирование,
 * а если между игроком и источником стена — приглушаются фильтром.
 * AudioContext создаётся только после клика «Играть» (политика автозапуска браузеров).
 */
import { CONFIG } from '../config';
import type { LevelWorld } from '../level/world';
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
  // Ветка фона отдельная: при угрозе вентиляция стихает, но шаги и дыхание остаются.
  private room!: GainNode;
  private ambient!: GainNode;
  private machinery!: GainNode;
  private focus!: GainNode;
  private lastThreat = -1;
  private nextDrop = 0;
  private nextBreath = 0;
  private left = false;
  private finished = false;
  private x = 0;
  private z = 0;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private reverbUsed = false;
  private noiseBuf!: AudioBuffer;
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private volume = 0.8;
  private muted = false;

  constructor(private readonly world?: LevelWorld) {}

  /** Вызывать из обработчика клика. */
  async init(): Promise<void> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -13;
      comp.knee.value = 9;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;
      // Громкость после компрессора. При запуске с выключенным звуком тишина с первого сэмпла.
      this.master.gain.value = this.muted ? 0 : this.volume;
      comp.connect(this.master).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(comp);
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this.makeImpulse(2.6);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.65;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 165;
      this.reverbSend.connect(hp).connect(this.reverb).connect(this.sfx);
      this.noiseBuf = this.makeNoise(4);
      this.startAmbient();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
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
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.012);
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
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.finished = false;
    this.left = false;
    this.nextDrop = t + 2.8;
    this.nextBreath = t;
    this.lastThreat = -1;
    this.room.gain.cancelScheduledValues(t).setTargetAtTime(1, t, 0.4);
    this.ambient.gain.cancelScheduledValues(t).setValueAtTime(1, t);
    this.focus.gain.cancelScheduledValues(t).setValueAtTime(1, t);
    this.machinery.gain.cancelScheduledValues(t).setValueAtTime(0, t);
    // Старый хвост реверберации не должен звучать поверх нового забега.
    if (this.reverbUsed) {
      const impulse = this.reverb.buffer;
      this.reverb.buffer = null;
      this.reverb.buffer = impulse;
      this.reverbUsed = false;
    }
  }

  setListener(x: number, y: number, z: number, fx: number, fz: number, threat = 0): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    this.x = x;
    this.z = z;
    if (!this.finished) this.updateAmbient(t, threat);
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
      // Отдельные отражения, затем рассеянный хвост, теряющий верхние частоты.
      for (const [delay, level] of [[0.013, 5], [0.031, -4], [0.067, 3], [0.101, -2]]) {
        d[Math.round((delay + c * 0.002) * ctx.sampleRate)] = level;
      }
      let diffuse = 0;
      for (let i = Math.floor(ctx.sampleRate * 0.035); i < len; i++) {
        const t = i / len;
        diffuse += (r() * 2 - 1 - diffuse) * (0.58 - t * 0.52);
        d[i] += diffuse * (1 - t) ** 3.8;
      }
    }
    return buf;
  }

  private track<T extends AudioScheduledSourceNode>(n: T): T {
    this.voices.add(n);
    n.onended = () => this.voices.delete(n);
    return n;
  }

  private dest(pos: Positional | null, wet = 0.3, reach = 2.5): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    let out: AudioNode = g;
    if (pos) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = pos.occluded ? 850 : 9200;
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = reach;
      pan.maxDistance = 60;
      pan.rolloffFactor = 0.95;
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
    this.reverbUsed = true;
    return g;
  }

  /** Короткая атака без щелчка на границе буфера, затем плавное затухание. */
  private envelope(out: AudioNode, t: number, peak: number, attack: number, duration: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(peak * 0.002, t + duration);
    g.connect(out);
    return g;
  }

  private tone(out: AudioNode, t: number, from: number, to: number, peak: number, duration: number, attack = 0.005, type: OscillatorType = 'sine'): void {
    const osc = this.track(this.ctx!.createOscillator());
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration * 0.64);
    osc.connect(this.envelope(out, t, peak, attack, duration));
    osc.start(t);
    osc.stop(t + duration);
  }

  /** Полосовой шум с движущимся резонансом. */
  private rustle(out: AudioNode, t: number, from: number, to: number, peak: number, duration: number, attack = 0.003, q = 1): void {
    const ctx = this.ctx!;
    const noise = this.track(ctx.createBufferSource());
    noise.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + duration);
    noise.connect(bp).connect(this.envelope(out, t, peak, attack, duration));
    noise.start(t, Math.random() * (this.noiseBuf.duration - duration));
    noise.stop(t + duration);
  }

  // ------------------------------------------------------------------ фон
  private startAmbient(): void {
    const ctx = this.ctx!;
    this.room = ctx.createGain();
    this.room.gain.value = 0;
    this.room.connect(this.sfx);
    this.focus = ctx.createGain();
    this.ambient = ctx.createGain();
    this.ambient.connect(this.focus).connect(this.room);
    // Два независимых потока воздуха по краям стереополя.
    for (const side of [-1, 1]) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      n.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 190 + 28 * side;
      bp.Q.value = 2.2;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.052 + side * 0.011;
      const depth = ctx.createGain();
      depth.gain.value = 90;
      lfo.connect(depth).connect(bp.frequency);
      const level = ctx.createGain();
      level.gain.value = 0.14;
      const pan = ctx.createStereoPanner();
      pan.pan.value = 0.65 * side;
      n.connect(bp).connect(level).connect(pan).connect(this.ambient);
      n.start(0, 1 + side);
      lfo.start();
    }
    // Фоновый рокот. Сетевые гармоники вступают только после включения щитка.
    this.machinery = ctx.createGain();
    this.machinery.gain.value = 0;
    this.machinery.connect(this.ambient);
    for (const [hz, gain, bus] of [
      [43, 0.009, this.ambient], [43.36, 0.007, this.ambient],
      [50, 0.012, this.machinery], [100.4, 0.008, this.machinery], [150, 0.004, this.machinery],
    ] as const) {
      const hum = ctx.createOscillator();
      hum.frequency.value = hz;
      const level = ctx.createGain();
      level.gain.value = gain;
      hum.connect(level).connect(bus);
      hum.start();
    }
    this.room.gain.setTargetAtTime(1, ctx.currentTime, 0.45);
    this.nextDrop = ctx.currentTime + 2.8;
  }

  /** Вблизи существа гул отступает, становится слышно дыхание игрока. */
  private updateAmbient(t: number, threat: number): void {
    if (Math.abs(threat - this.lastThreat) > 0.025) {
      this.ambient.gain.setTargetAtTime(1 - 0.76 * threat, t, 0.15);
      this.lastThreat = threat;
    }
    if (threat > 0.35 && t >= this.nextBreath) {
      this.nextBreath = t + 3.6 - 1.7 * threat + 0.25 * Math.random();
      this.rustle(this.room, t, 620, 1270, 0.06 * threat, 0.75, 0.24, 1.8);
      this.rustle(this.room, t + 0.54, 960, 370, 0.095 * threat, 1.14, 0.19, 1.4);
    }
    if (t >= this.nextDrop && threat < 0.15 && this.world) {
      this.nextDrop = t + 5 + Math.random() * 9;
      // Конденсат капает под ближайшей видимой трубой.
      let nearest: Positional | undefined;
      let distance = 9;
      for (const pipe of this.world.data.pipes) {
        for (const cell of pipe.cells) {
          const fr = this.world.grid.faceFrame(cell, pipe.face);
          const x = fr.x + fr.nx * 0.2;
          const z = fr.z + fr.nz * 0.2;
          const d = Math.hypot(x - this.x, z - this.z);
          if (d < distance && this.world.visible(this.x, this.z, x, z)) {
            nearest = { x, y: 0.1, z, occluded: false };
            distance = d;
          }
        }
      }
      if (!nearest) return;
      const out = this.dest(nearest, 0.95);
      const f = 540 + Math.random() * 250;
      this.tone(out, t, f, f * 2.3, 0.045, 0.16, 0.009);
      this.rustle(out, t, 3700, 1100, 0.078, 0.13);
      this.tone(out, t + 0.14, f * 2, f * 3, 0.012, 0.07);
    }
  }

  /** На короткое время освобождаем место для сигнала, сохраняя слышимость шагов. */
  private duck(t: number, duration: number): void {
    const g = this.focus.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.27, t, 0.04);
    g.setTargetAtTime(1, t + duration, 0.55);
    this.nextDrop = Math.max(this.nextDrop, t + duration + 1.5);
  }

  /** Далёкий металлический скрип — фон, на игру не влияет. */
  creak(pos: Positional): void {
    if (!this.ctx || this.finished || this.lastThreat > 0.22) return;
    const t = this.ctx.currentTime;
    const out = this.dest(pos, 0.9, 4);
    const f = 160 + Math.random() * 80;
    this.rustle(out, t, f * 3, f, 0.27, 2.3, 0.55, 13);
    this.tone(out, t, f, f * 0.72, 0.048, 2.1, 0.64, 'triangle');
    this.tone(out, t + 0.23, f * 2.16, f * 1.62, 0.022, 1.9, 0.46);
  }

  // ------------------------------------------------------------------ игрок
  pulse(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.duck(t, 0.9);
    const out = this.dest(null, 0.76);
    this.tone(out, t, 143, 48, 0.12, 0.31);
    this.tone(out, t, 1250, 830, 0.18, 0.39);
    this.tone(out, t, 2520, 1790, 0.045, 0.22);
    this.rustle(out, t, 4200, 1900, 0.21, 0.08, 0.001);

    // Отражение совпадает с моментом, когда видимая волна достигает границы.
    // На длинной развилке ближние и дальние стены откликаются в разное время.
    if (!this.world) return;
    const { range, waveSpeed } = CONFIG.pulse;
    const y = CONFIG.player.eyeHeight - 0.1;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const hit = this.world.raycast(this.x, y, this.z, dx, 0, dz, range);
      if (!hit) continue;
      const echo = this.dest({ x: hit.x, y, z: hit.z, occluded: false }, 0.85, 4);
      const at = t + hit.t / waveSpeed;
      const f = 1140 - hit.t * 15;
      this.tone(echo, at, f, f * 0.87, 0.042, 0.35, 0.016);
      this.rustle(echo, at, 2700, 950, 0.056, 0.27, 0.02);
    }
  }

  pulseDenied(): void {
    if (this.ctx) this.tone(this.sfx, this.ctx.currentTime, 220, 200, 0.05, 0.08, 0.002, 'triangle');
  }

  /** Пятка, перекат подошвы и хруст пыли. Лёгкое смещение между ногами. */
  playerStep(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const pan = this.ctx.createStereoPanner();
    this.left = !this.left;
    pan.pan.value = this.left ? -0.12 : 0.12;
    pan.connect(this.dest(null, 0.25));
    const f = 0.91 + 0.18 * Math.random();
    this.tone(pan, t, 142 * f, 67 * f, 0.048, 0.15);
    this.rustle(pan, t, 620 * f, 220, 0.19, 0.13);
    this.rustle(pan, t + 0.06, 1660 * f, 690, 0.067, 0.19, 0.024);
  }

  /** Два глухих толчка и обертон, различимый на небольших динамиках. */
  heartbeat(level: number): void {
    if (!this.ctx || this.finished) return;
    const t = this.ctx.currentTime;
    const out = this.dest(null, 0.04);
    for (const [dt, amp, f] of [[0, 1, 76], [0.17, 0.63, 65]]) {
      const peak = (0.029 + 0.24 * level) * amp;
      this.tone(out, t + dt, f, f * 0.6, peak, 0.23, 0.014);
      this.tone(out, t + dt, f * 2, f, peak * 0.24, 0.17, 0.011);
    }
  }

  // ------------------------------------------------------------------ существо
  /** Чужой голос ломается на два неровных выдоха, затем слышны щелчки. */
  echoAnswer(pos: Positional): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.duck(t, 1.45);
    const out = this.dest(pos, 0.77, 6);
    this.rustle(out, t, 430, 1330, 0.36, 0.63, 0.16);
    for (const [dt, f, peak] of [[0.035, 553, 0.21], [0.45, 373, 0.15]]) {
      const start = t + dt;
      const throat = ctx.createGain();
      throat.gain.value = 0.62;
      const flutter = this.track(ctx.createOscillator());
      flutter.frequency.setValueAtTime(27, start);
      flutter.frequency.exponentialRampToValueAtTime(8, start + 0.62);
      const depth = ctx.createGain();
      depth.gain.value = 0.38;
      flutter.connect(depth).connect(throat.gain);
      flutter.start(start);
      flutter.stop(start + 0.87);
      throat.connect(out);
      this.tone(throat, start, f, f * 0.48, peak, 0.87, 0.14, 'triangle');
      this.tone(throat, start, f * 1.035, f * 0.45, peak * 0.65, 0.75, 0.12);
      this.tone(throat, start, f * 0.38, 81, peak * 0.7, 0.85, 0.15);
    }
    this.clicks(pos, 5, 0.28, 0.86);
  }

  clicks(pos: Positional, count = 4, level = 0.2, delay = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.dest(pos, 0.56, 4.5);
    for (let i = 0; i < count; i++) {
      const at = t + delay + i * (0.07 + i * 0.012);
      const f = 2150 - i * 140;
      this.rustle(out, at, f, f * 0.73, level * 1.3, 0.04, 0.001, 4);
      this.tone(out, at, f * 0.33, 350, level * 0.46, 0.069, 0.001);
    }
  }

  /** Тяжёлый двойной удар, волочение когтей на бетоне. */
  creatureStep(pos: Positional, heavy: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.dest(pos, 0.45);
    const f = 0.89 + Math.random() * 0.22;
    this.tone(out, t, 97 * f, 38, 0.36 * heavy, 0.36, 0.008);
    this.rustle(out, t, 450, 190, 0.46 * heavy, 0.32, 0.007);
    this.tone(out, t + 0.069, 174 * f, 70, 0.094 * heavy, 0.25);
    this.rustle(out, t + 0.071, 1180, 430, 0.23 * heavy, 0.2);
    if (Math.random() < 0.4) this.rustle(out, t + 0.12, 2560, 720, 0.14 * heavy, 0.44, 0.066, 3);
  }

  spotted(pos: Positional): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.duck(t, 0.74);
    const out = this.dest(pos, 0.52, 3.5);
    this.rustle(out, t, 1800, 480, 0.38, 0.8, 0.051);
    this.tone(out, t, 222, 78, 0.15, 0.77, 0.04, 'sawtooth');
    this.tone(out, t + 0.022, 478, 174, 0.085, 0.73, 0.064, 'triangle');
  }

  caught(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.finished = true;
    this.room.gain.setTargetAtTime(0, t, 0.055);
    const out = this.dest(null, 0.45);
    this.rustle(out, t, 3400, 130, 0.45, 1.4, 0.012);
    this.tone(out, t, 135, 35, 0.24, 1.3, 0.021, 'triangle');
    this.tone(out, t + 0.044, 423, 77, 0.1, 1.1, 0.08);
  }

  // ------------------------------------------------------------------ окружение
  metalImpact(pos: Positional, index: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.dest(pos, .78, 5);
    const energy = .4 ** index;
    this.rustle(out, t, 5300, 1500, .33 * energy, .075, .001);
    for (const [f, gain, duration] of [[1340, .12, .46], [2184, .08, .31], [3879, .05, .17]]) {
      this.tone(out, t, f, f * .993, gain * energy, duration, .001);
    }
  }

  panel(pos: Positional): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.dest(pos, 0.59);
    this.duck(t, 1.9);
    this.tone(out, t, 233, 75, 0.16, 0.29);
    this.rustle(out, t, 1800, 390, 0.53, 0.18);
    for (const dt of [0.21, 0.31, 0.5, 0.59]) {
      this.rustle(out, t + dt, 3570, 1440, 0.25, 0.055, 0.001);
      this.tone(out, t + dt, 374, 288, 0.064, 0.1);
    }
    this.tone(out, t + 0.4, 47, 100, 0.084, 2.8, 0.79, 'triangle');
    this.machinery.gain.setTargetAtTime(1, t + 0.54, 0.85);
  }

  /** Два сигнала над гулом щитка. Их должно быть слышно с другого конца сектора. */
  doorReadyBeep(pos: Positional): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 1.2;
    const out = this.dest(pos, 0.75, 12);
    for (const dt of [0, 0.32]) {
      this.tone(out, t + dt, 740, 740, 0.135, 0.3, 0.016, 'triangle');
    }
  }

  doorDenied(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.dest(null);
    this.tone(out, t, 164, 138, 0.073, 0.48, 0.013, 'triangle');
    this.rustle(out, t, 1600, 800, 0.18, 0.11);
  }

  /** Затвор, гидравлика и удар о верхний ограничитель через 1,4 секунды. */
  doorOpen(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.finished = true;
    this.room.gain.setTargetAtTime(0, t, 0.48);
    const out = this.dest(null, 0.58);
    this.tone(out, t, 170, 64, 0.16, 0.28);
    this.rustle(out, t, 2800, 380, 0.35, 0.31);
    this.rustle(out, t + 0.07, 490, 2600, 0.21, 1.86, 0.76);
    this.tone(out, t + 0.061, 62, 112, 0.08, 1.88, 0.98, 'triangle');
    this.tone(out, t + 1.39, 104, 41, 0.17, 0.63, 0.011);
    this.rustle(out, t + 1.39, 860, 310, 0.32, 0.38);
  }
}
