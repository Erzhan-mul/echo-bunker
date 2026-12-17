/**
 * Игра целиком: фазы (меню → игра ⇄ пауза → победа/проигрыш), игровой цикл,
 * сценарные события (первый импульс → чужой ответ), щиток, дверь, подсказки.
 * Перезапуск полностью чистит звук, таймеры, точки импульса и состояние врага.
 */
import * as THREE from 'three';
import { AudioEngine } from '../audio/audioEngine';
import { CONFIG } from '../config';
import { CreatureBrain } from '../creature/creatureBrain';
import { CreatureView } from '../creature/creatureView';
import { buildLevel, type LevelVisuals } from '../level/levelBuilder';
import type { CellRef, Face } from '../level/mapData';
import { LevelWorld } from '../level/world';
import { Input } from '../player/input';
import { PlayerController } from '../player/playerController';
import { ScanKind, ScanSystem } from '../scan/scanSystem';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { UI } from '../ui/ui';
import { Scheduler } from './scheduler';
import { Decoy } from './decoy';
import { approachThreat, beatInterval, targetThreat } from './tension';
import { grainDataUrl } from '../render/textures';

export type Phase = 'menu' | 'playing' | 'paused' | 'won' | 'lost';

interface Interactable {
  id: 'door' | 'panel' | 'hatch';
  x: number;
  z: number;
  /** точка, куда «смотрит» игрок, проверяя направление взгляда */
  fx: number;
  fz: number;
}

const EYE = CONFIG.player.eyeHeight;

export class Game {
  phase: Phase = 'menu';
  readonly world = new LevelWorld();
  readonly settings: Settings = loadSettings();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly visuals: LevelVisuals;
  readonly scan: ScanSystem;
  readonly brain: CreatureBrain;
  private readonly creatureView = new CreatureView();
  readonly player: PlayerController;
  readonly input: Input;
  readonly audio = new AudioEngine(this.world);
  private readonly ui: UI;
  private readonly scheduler = new Scheduler();
  readonly decoy = new Decoy();
  private readonly nut = new THREE.Mesh(
    new THREE.TorusGeometry(.026, .012, 5, 6),
    new THREE.MeshStandardMaterial({ color: 0xcbb792, roughness: .27, metalness: .68, emissive: 0x514226 }),
  );
  private readonly playerLight: THREE.PointLight;
  private readonly echoLight: THREE.PointLight;
  private readonly debugMarker: THREE.Mesh;
  private readonly debugPath: THREE.Line;
  private readonly interactables: Interactable[];
  private readonly canvas: HTMLCanvasElement;

  // ---- состояние попытки ----
  runTime = 0;
  pulseCooldown = 0;
  pulses = 0;
  firstPulseDone = false;
  answered = false;
  powered = false;
  private doorOpenAt = -1;
  private echoLightAt = -1e9;
  private moved = 0;
  private pulseHintShown = false;
  private lastStepCaption = -1e9;
  private nearestFocus: Interactable | null = null;
  /** момент (performance.now), когда показать экран конца; -1 — не нужно */
  private endScreenAt = -1;
  private pendingEnd: { won: boolean } | null = null;
  private lastFrame = performance.now();
  private fpsAcc = 0;
  private fpsFrames = 0;
  fps = 0;
  /** для автотестов: заморозить существо */
  creatureFrozen = false;
  private hadLock = false;
  // «напряжение»: сердцебиение и красная виньетка, когда существо близко
  private threat = 0;
  /** Текущий уровень «напряжения» 0…1 (для отладки и автопрогона). */
  get tension(): number {
    return this.threat;
  }
  private threatTarget = 0;
  private threatSampleAt = 0;
  private lastBeatAt = -1e9;
  private titleTime = 0;
  private lastRender = -Infinity;
  private slowSeconds = 0;
  private resolutionScale = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color(0x081116);
    this.scene.fog = new THREE.FogExp2(0x081116, CONFIG.render.fogDensity);
    this.camera = new THREE.PerspectiveCamera(CONFIG.render.fov, 1, 0.05, 80);
    this.camera.rotation.order = 'YXZ';

    // свет: «угольная» база + адаптация глаз рядом с игроком
    this.scene.add(new THREE.HemisphereLight(0x87a8bb, 0x242323, CONFIG.render.ambient));
    this.playerLight = new THREE.PointLight(0xb4d2d8, CONFIG.render.playerLight, CONFIG.render.playerLightDistance, 1.8);
    this.scene.add(this.playerLight);
    this.echoLight = new THREE.PointLight(0xb3200f, 0, 7, 1.6);
    this.scene.add(this.echoLight);

    this.visuals = buildLevel(this.world);
    this.scene.add(this.visuals.root);
    this.scan = new ScanSystem(this.world);
    this.scene.add(this.scan.group);

    const d = this.world.data;
    this.brain = new CreatureBrain(this.world.grid, this.world.collider, {
      start: d.creatureStart.cell,
      yaw: d.creatureStart.yaw,
      patrol: d.patrol,
    });
    this.scene.add(this.creatureView.root);
    this.creatureView.root.traverse(node => {
      if (node instanceof THREE.Mesh && !node.material.transparent) node.castShadow = true;
    });
    this.scene.add(this.nut);

    // отладка: маркер последнего шума и путь существа
    this.debugMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.45, 24),
      new THREE.MeshBasicMaterial({ color: 0xff3020, side: THREE.DoubleSide, depthTest: false, transparent: true }),
    );
    this.debugMarker.rotation.x = -Math.PI / 2;
    this.debugMarker.renderOrder = 21;
    this.debugMarker.visible = false;
    this.scene.add(this.debugMarker);
    this.debugPath = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffa040, depthTest: false, transparent: true }),
    );
    this.debugPath.renderOrder = 21;
    this.debugPath.visible = false;
    this.debugPath.frustumCulled = false;
    this.scene.add(this.debugPath);

    this.player = new PlayerController(this.world.collider);
    this.player.onStep = () => this.audio.playerStep();
    this.input = new Input(canvas);

    const face = (cell: CellRef, f: Face, out = 0.75): Interactable => {
      const fr = this.world.grid.faceFrame(cell, f);
      return { id: 'door', x: fr.x + fr.nx * out, z: fr.z + fr.nz * out, fx: fr.x, fz: fr.z };
    };
    this.interactables = [
      { ...face(d.door.cell, d.door.face), id: 'door' },
      { ...face(d.panel.cell, d.panel.face), id: 'panel' },
      { ...face(d.rubbleHatch.cell, d.rubbleHatch.face, 1.1), id: 'hatch' },
    ];

    this.ui = new UI(this.settings, {
      play: () => void this.play(),
      resume: () => this.resume(),
      restart: () => this.restart(),
      toMenu: () => this.toMenu(),
      settingsChanged: (s) => this.applySettings(s),
      noticeClicked: () => this.input.requestLock(),
    });
    document.getElementById('grain')!.style.backgroundImage = `url(${grainDataUrl()})`;

    this.input.onLockChange((locked) => {
      if (locked) {
        this.hadLock = true;
        this.ui.setNotice(null);
      } else if (this.phase === 'playing') {
        this.pause();
      }
    });
    this.input.onLockError(() => {
      if (this.phase === 'playing') this.showLockNotice();
    });
    canvas.addEventListener('click', () => {
      if (this.phase === 'playing' && !this.input.locked) this.input.requestLock();
    });
    window.addEventListener('keydown', (e) => {
      // Обычно Esc снимает захват мыши и пауза ставится по pointerlockchange;
      // если же браузер передал Esc странице — ставим паузу сами (pause() идемпотентна).
      if (e.code === 'Escape' && this.phase === 'playing') this.pause();
      if (e.code === 'F3') {
        e.preventDefault();
        this.applySettings({ ...this.settings, debug: !this.settings.debug });
        this.ui.syncSettings(this.settings);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'playing') this.pause();
    });
    window.addEventListener('resize', () => this.resize());

    this.applySettings(this.settings);
    this.resetRun();
    this.resize();
    this.ui.show('menu');
    this.ui.setHudVisible(false);
    this.ui.setLoading(null);
    requestAnimationFrame(() => this.frame());
  }

  // ======================================================== фазы
  async play(): Promise<void> {
    // звук и захват мыши разрешены только после клика пользователя
    this.input.requestLock();
    await this.audio.init();
    this.applySettings(this.settings);
    this.resetRun();
    this.startPlaying();
  }

  private startPlaying(): void {
    this.phase = 'playing';
    this.ui.show('none');
    this.ui.setHudVisible(true);
    this.input.clear();
    this.audio.resume();
    this.lastFrame = performance.now();
    this.scheduler.after(1.5, () => {
      if (!this.input.locked && this.phase === 'playing') this.showLockNotice();
    });
  }

  private showLockNotice(): void {
    this.ui.setNotice(
      'Мышь не захвачена. <b>Щёлкните по экрану</b>, чтобы попробовать снова.<br><small>Обзор работает и стрелками ← → ↑ ↓.</small>',
    );
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.input.clear();
    this.input.releaseLock();
    this.audio.suspend();
    this.ui.setPrompt(null);
    this.ui.show('pause');
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.input.requestLock();
    this.startPlaying();
  }

  restart(): void {
    this.input.requestLock();
    void this.audio.init();
    this.resetRun();
    this.startPlaying();
  }

  toMenu(): void {
    this.phase = 'menu';
    this.input.releaseLock();
    this.audio.suspend();
    this.resetRun();
    this.ui.setHudVisible(false);
    this.ui.setNotice(null);
    this.ui.show('menu');
  }

  /** Полный сброс попытки без перезагрузки страницы. */
  resetRun(): void {
    this.audio.stopAll();
    this.scheduler.clear();
    this.scan.clear();
    this.brain.reset();
    this.decoy.reset();
    this.nut.visible = false;
    this.ui.setDecoy(false);
    const d = this.world.data;
    const s = this.world.grid.cellCenter(d.start.cell);
    this.player.reset(s.x, s.z, d.start.yaw);
    this.visuals.setPowered(false);
    this.creatureView.update(this.brain, 1, 0, 26);
    this.runTime = 0;
    this.pulseCooldown = 0;
    this.pulses = 0;
    this.firstPulseDone = false;
    this.answered = false;
    this.powered = false;
    this.doorOpenAt = -1;
    this.echoLightAt = -1e9;
    this.echoLight.intensity = 0;
    this.echoLight.color.setHex(0xe93314);
    this.moved = 0;
    this.pulseHintShown = false;
    this.lastStepCaption = -1e9;
    this.nearestFocus = null;
    this.endScreenAt = -1;
    this.pendingEnd = null;
    this.creatureFrozen = false;
    this.threat = 0;
    this.threatTarget = 0;
    this.threatSampleAt = 0;
    this.lastBeatAt = -1e9;
    this.input.clear();
    this.ui.resetTransient();
    this.ui.setNotice(null);
    this.ui.setObjective('Найти щитовую и включить питание');
    this.ui.setPulse(1);
    this.scheduler.after(.8, () => {
      if (!this.firstPulseDone && !this.answered && this.moved < 1) {
        this.ui.showHint('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — идти &nbsp;·&nbsp; мышь — смотреть', 6);
      }
    });
    this.scheduler.after(7, () => this.showPulseHint());
    // фоновые скрипы — только атмосфера, на прохождение не влияют
    const creaks: [number, number, number][] = [
      [19, 30, 3],
      [41, 44, 9],
      [63, 6, 2],
      [88, 24, 11],
    ];
    for (const [t, x, z] of creaks)
      this.scheduler.after(t, () => this.audio.creak({ x, y: 2.6, z, occluded: true }));
  }

  private showPulseHint(): void {
    if (this.pulseHintShown || this.firstPulseDone) return;
    this.pulseHintShown = true;
    this.ui.showHint('<kbd>Q</kbd> — звуковой импульс: на миг покажет стены вокруг', 7);
  }

  private endRun(won: boolean): void {
    if (this.phase !== 'playing') return;
    this.phase = won ? 'won' : 'lost';
    this.input.clear();
    this.input.releaseLock();
    this.ui.setPrompt(null);
    this.ui.setNotice(null);
    this.ui.setHudVisible(false);
    this.pendingEnd = { won };
    if (won) this.ui.setDanger(0);
    if (!won) {
      this.audio.caught();
      this.ui.setFlash(!this.settings.reducedEffects);
    }
    this.endScreenAt = performance.now() + (won ? 200 : 1300);
  }

  private showEndScreen(won: boolean): void {
    const t = this.runTime;
    const time = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const stats = `Время: ${time} · Импульсов: ${this.pulses}`;
    this.ui.setHudVisible(false);
    if (won)
      this.ui.showEnd(
        'Вы выбрались',
        'Аварийный выход открыт. Снаружи тихо. Может, там просто некому ответить.',
        stats,
      );
    else
      this.ui.showEnd('Оно нашло вас', 'Оно идёт на звук. Импульс показывает дорогу, но и вас тоже.', stats);
  }

  applySettings(s: Settings): void {
    Object.assign(this.settings, s);
    saveSettings(this.settings);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);
    this.renderer.toneMappingExposure = 1.04 * this.settings.exposure;
    this.renderer.shadowMap.enabled = !s.reducedEffects;
    document.body.classList.toggle('reduced', this.settings.reducedEffects);
    this.creatureView.setDebug(this.settings.debug);
    this.debugMarker.visible = false;
    this.debugPath.visible = this.settings.debug;
    if (!this.settings.debug) this.ui.setDebug(null);
    this.resize();
    if (this.phase === 'paused') this.visuals.update(this.runTime, s.reducedEffects, this.threat);
  }

  private resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const maxPr = this.settings.reducedEffects ? CONFIG.render.maxPixelRatioReduced : CONFIG.render.maxPixelRatio;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPr) * this.resolutionScale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.lastRender = -Infinity;
  }

  // ======================================================== цикл
  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    // Меню не тратит ресурсы на сотни одинаковых кадров в секунду.
    if (this.phase === 'menu' && now - this.lastRender < (this.settings.reducedEffects ? 250 : 1000 / 48)) return;
    if ((this.phase === 'paused' || (this.endScreenAt < 0 && (this.phase === 'lost' || this.phase === 'won')))
      && this.lastRender !== -Infinity) return;
    this.lastRender = now;
    const elapsed = (now - this.lastFrame) / 1000;
    const realDt = Math.min(0.1, elapsed);
    this.lastFrame = now;
    this.fpsAcc += elapsed;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      if (this.phase === 'playing' && !document.hidden) {
        this.slowSeconds = this.fps < 27 ? this.slowSeconds + this.fpsAcc : 0;
        if (this.slowSeconds > 1.4 && this.resolutionScale > .5) {
          this.resolutionScale = Math.max(.5, this.resolutionScale * .76);
          this.resize();
          this.slowSeconds = 0;
        }
      }
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    if (this.phase === 'playing') this.update(Math.min(0.05, realDt));
    if (this.endScreenAt > 0 && now >= this.endScreenAt && this.pendingEnd) {
      this.endScreenAt = -1;
      this.showEndScreen(this.pendingEnd.won);
      this.pendingEnd = null;
    }
    if (this.phase === 'menu') this.titleShot(realDt);
    else this.syncCamera();
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  update(dt: number): void {
    this.runTime += dt;
    this.scheduler.update(this.runTime);
    const p = this.player;
    const px0 = p.x;
    const pz0 = p.z;
    if (this.doorOpenAt < 0) p.update(dt, this.input, this.settings);
    const forward = p.forward();
    this.audio.setListener(p.x, EYE, p.z, forward.x, forward.z, this.threat);
    this.moved += Math.hypot(p.x - px0, p.z - pz0);
    if (!this.pulseHintShown && this.moved > 2.5 && this.runTime > 3) this.showPulseHint();

    // ---- импульс ----
    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);
    if (this.input.consume('KeyQ') && this.doorOpenAt < 0) {
      if (this.pulseCooldown <= 0) this.doPulse();
      else this.audio.pulseDenied();
    }
    this.ui.setPulse(1 - this.pulseCooldown / CONFIG.pulse.cooldown);

    // ---- пробуждение, если игрок зашёл в техкоридор без импульса ----
    const pc = this.world.grid.worldToCell(p.x, p.z);
    if (!this.firstPulseDone && !this.answered && pc.x >= CONFIG.echo.wakeTriggerX) this.triggerAnswer(null);
    if (this.doorOpenAt < 0) this.updateDecoy(dt);

    // ---- взаимодействие ----
    this.updateInteraction();

    // ---- существо ----
    if (!this.creatureFrozen && this.doorOpenAt < 0) {
      const ev = this.brain.update(dt, p.x, p.z);
      const occluded = !this.world.visible(p.x, p.z, this.brain.x, this.brain.z);
      const cpos = { x: this.brain.x, y: 0.2, z: this.brain.z, occluded };
      const dist = Math.hypot(p.x - this.brain.x, p.z - this.brain.z);
      if (ev.footstep) {
        const heavy = this.brain.hunting ? 1 : this.brain.state === 'investigate' ? 0.85 : 0.65;
        this.audio.creatureStep(cpos, heavy);
        if (dist < 11 && this.runTime - this.lastStepCaption > 4.5) {
          this.lastStepCaption = this.runTime;
          this.ui.showCaption(`${this.dirArrow(this.brain.x, this.brain.z)} шаги ${this.dirWord(this.brain.x, this.brain.z)}`, 'threat', 2.2);
        }
      }
      if (ev.spotted) {
        this.creatureView.flare(this.runTime);
        this.audio.spotted({ ...cpos, y: 2 });
        this.ui.showCaption('Оно вас заметило! Уходите за поворот', 'threat', 3);
      }
      if (ev.searchPing) {
        this.creatureView.flare(this.runTime);
        this.audio.clicks({ ...cpos, y: 2 }, 4, 0.22);
        this.emitEcho(this.brain.x, this.brain.z, 90, 5, 0.6);
        if (dist < 14) this.ui.showCaption(`${this.dirArrow(this.brain.x, this.brain.z)} щелчки: оно ищет`, 'threat', 2);
      }
      if (ev.caught) this.endRun(false);
    }
    this.creatureView.update(this.brain, this.creatureFrozen ? 0 : dt, this.runTime, Math.hypot(p.x - this.brain.x, p.z - this.brain.z));

    this.updateTension(dt);

    // ---- дверь открывается ----
    if (this.doorOpenAt >= 0) {
      const k = Math.min(1, (this.runTime - this.doorOpenAt) / 1.4);
      this.visuals.doorLeaf.position.y = 1.125 + THREE.MathUtils.smoothstep(k, 0, 1) * 2.1;
      if (k >= 1) this.endRun(true);
    }

    // ---- свет ----
    const ea = this.runTime - this.echoLightAt;
    this.echoLight.intensity = ea < 0 || ea > 2.6 ? 0 : 3.2 * Math.sin(Math.min(1, ea / 2.6) * Math.PI) ** 1.5;
    if (this.doorOpenAt >= 0) {
      const door = this.world.grid.faceFrame(this.world.data.door.cell, this.world.data.door.face);
      this.echoLight.position.set(door.x - door.nx, 2.5, door.z - door.nz);
      this.echoLight.color.setHex(0xc6eeff);
      this.echoLight.intensity = 9 * THREE.MathUtils.smoothstep(this.runTime - this.doorOpenAt, 0, 1.4);
    }
    this.visuals.update(this.runTime, this.settings.reducedEffects, this.threat);
    this.ui.tick(dt);
    this.updateDebug();
  }

  /** Сердцебиение и виньетка: чем ближе существо по коридорам, тем чаще и заметнее. */
  private updateTension(dt: number): void {
    const T = CONFIG.tension;
    const b = this.brain;
    if (this.runTime >= this.threatSampleAt) {
      this.threatSampleAt = this.runTime + T.sampleInterval;
      const g = this.world.grid;
      const d =
        b.state === 'dormant' || this.creatureFrozen
          ? Infinity
          : g.pathDistance(g.worldToCell(b.x, b.z), g.worldToCell(this.player.x, this.player.z));
      this.threatTarget = targetThreat(d, b.state, b.seesPlayer);
    }
    this.threat = approachThreat(this.threat, this.threatTarget, dt);
    const interval = beatInterval(this.threat);
    if (interval !== null && this.runTime - this.lastBeatAt >= interval) {
      this.lastBeatAt = this.runTime;
      this.audio.heartbeat(this.threat);
    }
    // в режиме уменьшенных эффектов виньетка не пульсирует, только плавно меняется
    const beat = this.settings.reducedEffects ? 0 : Math.max(0, 1 - (this.runTime - this.lastBeatAt) / 0.35);
    this.ui.setDanger(this.threat * T.vignetteMax * (0.78 + 0.22 * beat));
  }

  private doPulse(): void {
    const p = this.player;
    this.pulses++;
    this.pulseCooldown = CONFIG.pulse.cooldown;
    this.audio.pulse();
    this.ui.hideHint();
    const P = CONFIG.pulse;
    this.scan.emit({
      x: p.x,
      y: EYE - 0.1,
      z: p.z,
      kind: ScanKind.Player,
      time: this.runTime,
      rays: this.settings.reducedEffects ? P.raysReduced : P.rays,
      range: P.range,
      waveSpeed: P.waveSpeed,
      hold: P.holdTime,
      fade: P.fadeTime,
      edgeRange: P.edgeRange,
      edgeFill: 0.72,
      extraBox: this.creatureView.bounds(this.brain),
      focusObject: this.creatureView.root,
      focusRays: this.settings.reducedEffects ? 70 : 140,
    });
    const nx = p.x;
    const nz = p.z;
    if (!this.firstPulseDone && !this.answered) {
      this.firstPulseDone = true;
      this.scheduler.after(CONFIG.echo.answerDelay, () => this.triggerAnswer({ x: nx, z: nz }));
      return;
    }
    this.firstPulseDone = true;
    const heard = this.brain.hearNoise(nx, nz, P.noiseRadius);
    if (heard) {
      this.scheduler.after(0.5, () => {
        const occluded = !this.world.visible(this.player.x, this.player.z, this.brain.x, this.brain.z);
        this.audio.clicks({ x: this.brain.x, y: 2, z: this.brain.z, occluded }, 3, 0.25);
        this.ui.showCaption(`${this.dirArrow(this.brain.x, this.brain.z)} щелчки ${this.dirWord(this.brain.x, this.brain.z)}: оно услышало`, 'threat', 2.6);
      });
    }
  }

  /** Чужой отклик: красный след и звук из технического коридора. */
  private triggerAnswer(noise: { x: number; z: number } | null): void {
    if (this.answered) return;
    this.answered = true;
    this.ui.hideHint();
    this.ui.setDecoy(true);
    this.visuals.wake(this.runTime);
    const b = this.brain;
    b.wake();
    if (noise) b.hearNoise(noise.x, noise.z, Infinity, true);
    const occluded = !this.world.visible(this.player.x, this.player.z, b.x, b.z);
    this.audio.echoAnswer({ x: b.x, y: 1.8, z: b.z, occluded });
    this.emitEcho(b.x, b.z, CONFIG.echo.rays, CONFIG.echo.range, 1);
    this.ui.showCaption(`${this.dirArrow(b.x, b.z)} чужой отклик ${this.dirWord(b.x, b.z)}`, 'threat', 3.4);
    this.ui.setObjective('Включить питание выхода в щитовой', true);
    if (noise)
      this.scheduler.after(2.6, () =>
        this.ui.showHint('Оно идёт на звук. Уйдите с места импульса и спрячьтесь за углом', 7),
      );
  }

  private emitEcho(x: number, z: number, rays: number, range: number, strength: number): void {
    const E = CONFIG.echo;
    this.scan.emit({
      x,
      y: 1.7,
      z,
      kind: ScanKind.Echo,
      time: this.runTime,
      rays: Math.round(rays * (this.settings.reducedEffects ? 0.7 : 1)),
      range,
      waveSpeed: E.waveSpeed,
      hold: E.holdTime * strength,
      fade: E.fadeTime,
      edgeRange: range * 0.9,
      edgeFill: 0.5,
      extraBox: null,
    });
    if (strength >= 1) {
      this.echoLightAt = this.runTime;
      this.echoLight.position.set(x, 0.4, z);
    }
  }

  // ======================================================== взаимодействие
  private updateDecoy(dt: number) {
    const p = this.player;
    const d = this.decoy;
    if (this.input.consume('KeyR') && !d.used) {
      if (!this.answered) {
        this.ui.showHint('Приберегите гайку до первого чужого отклика', 2.4);
        return;
      }
      d.throw(p.x, p.z, p.yaw, p.pitch);
      this.ui.setDecoy(false);
      this.ui.hideHint();
      this.nut.visible = true;
    }
    if (!d.flying) return;
    d.step(this.world, dt, index => {
      const occluded = !this.world.visible(p.x, p.z, d.x, d.z);
      this.audio.metalImpact({ x: d.x, y: d.y, z: d.z, occluded }, index);
      if (index > 0) return;
      if (this.brain.seesPlayer) {
        this.ui.showCaption('Оно видит вас. Спрячьтесь за углом', 'threat', 2);
        return;
      }
      const heard = this.brain.hearNoise(d.x, d.z, CONFIG.decoy.noiseRadius);
      this.ui.showCaption(`${this.dirArrow(d.x, d.z)} звон ${this.dirWord(d.x, d.z)}`, 'info', 1.7);
      if (heard) this.creatureView.flare(this.runTime);
    });
    this.nut.position.set(d.x, d.y, d.z);
    if (d.flying) this.nut.rotation.set(this.runTime * 19, this.runTime * 13, 0);
    else this.nut.rotation.set(Math.PI / 2, 0, 0);
  }

  private updateInteraction(): void {
    const p = this.player;
    const f = p.forward();
    let focus: Interactable | null = null;
    for (const it of this.interactables) {
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      const lim = it.id === 'hatch' ? 1.4 : CONFIG.player.interactDistance;
      if (d > lim) continue;
      const vx = it.fx - p.x;
      const vz = it.fz - p.z;
      const vl = Math.hypot(vx, vz) || 1;
      if ((vx * f.x + vz * f.z) / vl < 0.45) continue;
      focus = it;
    }
    this.nearestFocus = focus;
    if (!focus) {
      this.ui.setPrompt(null);
      return;
    }
    if (focus.id === 'hatch') {
      this.ui.setPrompt('Люк завален обломками. Назад не пройти');
      return;
    }
    if (focus.id === 'panel') {
      this.ui.setPrompt(this.powered ? 'Питание выхода подано' : '<kbd>E</kbd> включить питание выхода');
      if (!this.powered && this.input.consume('KeyE')) this.activatePanel();
      return;
    }
    // дверь
    if (this.doorOpenAt >= 0) {
      this.ui.setPrompt(null);
      return;
    }
    this.ui.setPrompt(this.powered ? '<kbd>E</kbd> открыть аварийный выход' : '<kbd>E</kbd> дверь · нет питания');
    if (this.input.consume('KeyE')) {
      if (this.powered) {
        this.doorOpenAt = this.runTime;
        this.audio.doorOpen();
      } else {
        this.audio.doorDenied();
        this.ui.showCaption('Нет питания. Щиток выхода — в технической части, справа от развилки', 'info', 4);
        this.ui.setObjective('Включить питание выхода: щитовая в техническом коридоре', !this.answered);
      }
    }
  }

  private activatePanel(): void {
    this.powered = true;
    this.visuals.setPowered(true, this.runTime);
    const pf = this.world.grid.faceFrame(this.world.data.panel.cell, this.world.data.panel.face);
    const df = this.world.grid.faceFrame(this.world.data.door.cell, this.world.data.door.face);
    this.audio.panel({ x: pf.x, y: 1.5, z: pf.z, occluded: false });
    this.audio.doorReadyBeep({ x: df.x, y: 2, z: df.z, occluded: true });
    // щиток шумит на весь уровень
    if (this.brain.state === 'dormant') {
      this.triggerAnswer(null);
    }
    this.brain.hearNoise(pf.x + pf.nx * 0.8, pf.z + pf.nz * 0.8, CONFIG.panel.noiseRadius, true);
    this.ui.showCaption('Гул щитка. Вдалеке отозвался замок', 'info', 3.5);
    this.ui.setObjective('Вернуться к выходу по зелёным огням', true);
    this.scheduler.after(3.2, () =>
      this.ui.showHint('Слушатель идёт к щитку. Вернитесь к выходу другим путём', 7),
    );
  }

  // ======================================================== камера, отладка
  /** Тот же коридор и та же модель. Меню не двигает противника в симуляции. */
  private titleShot(dt: number): void {
    const reduced = this.settings.reducedEffects;
    if (!reduced) this.titleTime += dt;
    const t = this.titleTime;
    const cam = this.camera;
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const offset = w > h ? .176 : .105;
    cam.fov = 62;
    cam.setViewOffset(w, h, -offset * w, 0, w, h);
    cam.position.set(16.87 + .08 * Math.sin(t * .26), 1.19 + .019 * Math.sin(t * .45), 9.18);
    cam.rotation.set(.008, -Math.PI / 2, 0, 'YXZ');
    this.creatureView.update({
      x: 21.26, z: 9.07, yaw: Math.PI / 2 - .09, state: 'listen',
      speed: 0, hunting: false, seesPlayer: false,
    }, reduced ? 1 : dt, t * .43, 4.4);
    this.playerLight.position.set(17.4, 2.21, 8.7);
    this.playerLight.color.setHex(0x82d7ff);
    this.playerLight.intensity = 3.5;
    this.echoLight.position.set(22.3, .99, 9);
    this.echoLight.color.setHex(0xff4021);
    this.echoLight.intensity = 4.7;
    this.visuals.update(t, reduced, 0, true);
  }

  private syncCamera(): void {
    if (this.camera.view?.enabled) {
      this.camera.fov = CONFIG.render.fov;
      this.camera.clearViewOffset();
      this.playerLight.color.setHex(0xb4d2d8);
      this.playerLight.intensity = CONFIG.render.playerLight;
    }
    const p = this.player;
    const bobOn = !this.settings.reducedEffects && this.phase === 'playing';
    const bobY = bobOn ? Math.sin(p.bob) * 0.035 : 0;
    let shake = 0;
    if (this.phase === 'lost' && this.pendingEnd && !this.settings.reducedEffects) shake = 0.012;
    this.camera.position.set(p.x + (Math.random() - 0.5) * shake, EYE + bobY + (Math.random() - 0.5) * shake, p.z);
    this.camera.rotation.y = p.yaw;
    this.camera.rotation.x = p.pitch;
    if (this.phase === 'lost' && !this.settings.reducedEffects) {
      const k = this.pendingEnd ? THREE.MathUtils.smoothstep(1.3 - (this.endScreenAt - performance.now()) / 1000, 0, .3) : 1;
      const yaw = Math.atan2(p.x - this.brain.x, p.z - this.brain.z);
      this.camera.rotation.y += k * Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
      this.camera.rotation.x *= 1 - k;
    }
    const f = p.forward();
    this.playerLight.position.set(p.x + f.x * 0.3, EYE + 0.2, p.z + f.z * 0.3);
    this.scan.setTime(this.runTime, this.renderer.getPixelRatio(), this.settings.reducedEffects);
  }

  private updateDebug(): void {
    if (!this.settings.debug) {
      this.debugMarker.visible = false;
      return;
    }
    const b = this.brain;
    const n = b.lastNoise;
    this.debugMarker.visible = !!n;
    if (n) this.debugMarker.position.set(n.x, 0.03, n.z);
    const pts = [new THREE.Vector3(b.x, 0.1, b.z), ...b.path.slice(b.pathI).map((q) => new THREE.Vector3(q.x, 0.1, q.z))];
    this.debugPath.geometry.dispose();
    this.debugPath.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.ui.setDebug(
      [
        `фаза:       ${this.phase}   ${this.fps.toFixed(0)} fps`,
        `существо:   ${b.state}${b.hunting ? ' (охота)' : ''}${b.seesPlayer ? ' · ВИДИТ' : ''}`,
        `  позиция:  ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`,
        `  шум:      ${n ? `${n.x.toFixed(1)}, ${n.z.toFixed(1)}` : '—'}`,
        `  путь:     ${Math.max(0, b.path.length - b.pathI)} узл.`,
        `игрок:      ${this.player.x.toFixed(1)}, ${this.player.z.toFixed(1)}`,
        `импульс:    ${this.pulseCooldown > 0 ? this.pulseCooldown.toFixed(1) + ' c' : 'готов'} · всего ${this.pulses}`,
        `питание:    ${this.powered ? 'да' : 'нет'}   время ${this.runTime.toFixed(1)} c`,
      ].join('\n'),
    );
  }

  /** Направление на источник относительно взгляда игрока. */
  private relAngle(x: number, z: number): number {
    const p = this.player;
    const vx = x - p.x;
    const vz = z - p.z;
    const rx = Math.cos(p.yaw);
    const rz = -Math.sin(p.yaw);
    const f = p.forward();
    return Math.atan2(vx * rx + vz * rz, vx * f.x + vz * f.z);
  }

  private dirWord(x: number, z: number): string {
    const a = (this.relAngle(x, z) * 180) / Math.PI;
    if (Math.abs(a) <= 35) return 'впереди';
    if (Math.abs(a) >= 145) return 'сзади';
    return a > 0 ? 'справа' : 'слева';
  }

  private dirArrow(x: number, z: number): string {
    const a = (this.relAngle(x, z) * 180) / Math.PI;
    if (Math.abs(a) <= 35) return '▲';
    if (Math.abs(a) >= 145) return '▼';
    return a > 0 ? '►' : '◄';
  }

  // ======================================================== для автотестов
  get focus(): string | null {
    return this.nearestFocus?.id ?? null;
  }

  get hadPointerLock(): boolean {
    return this.hadLock;
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }
}
