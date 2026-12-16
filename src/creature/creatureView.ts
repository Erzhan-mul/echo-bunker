/**
 * Визуал существа «Слушатель».
 *
 * Высокий истощённый силуэт: узкая талия и рёбра, выступающий хребет и лопатки,
 * ноги с «обратным» коленом, длинные руки с локтем и четырьмя тонкими пальцами.
 * Вместо лица — вытянутый нарост из двух половин; на охоте он раскрывается,
 * а внутри тускло светится красным. По тёмной коже идут прожилки, которые
 * разгораются, когда существо прислушивается, щёлкает или видит игрока.
 *
 * Всё построено из простых примитивов и процедурной текстуры — без моделей и файлов.
 * Вперёд у модели — направление −Z (как у камеры при yaw = 0).
 */
import * as THREE from 'three';
import type { CreatureBrain } from './creatureBrain';
import type { Box3 } from '../level/world';
import { creatureSkin } from '../render/textures';

/** Профиль груди (радиус от высоты), из него строится корпус и рёбра. */
const CHEST: [number, number][] = [
  [0.05, 0],
  [0.055, 0.1],
  [0.07, 0.2],
  [0.13, 0.34],
  [0.16, 0.5],
  [0.155, 0.64],
  [0.13, 0.75],
  [0.07, 0.85],
  [0.0, 0.87],
];
const CHEST_DEPTH = 0.62; // грудь сплющена спереди-назад

function chestRadius(y: number): number {
  for (let i = 1; i < CHEST.length; i++) {
    const [r1, y1] = CHEST[i];
    const [r0, y0] = CHEST[i - 1];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

interface Arm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  wrist: THREE.Group;
  fingers: THREE.Group[];
  side: 1 | -1;
}

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
}

export class CreatureView {
  readonly root = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly podL = new THREE.Group();
  private readonly podR = new THREE.Group();
  private readonly arms: Arm[] = [];
  private readonly legs: Leg[] = [];
  private readonly skin: THREE.MeshStandardMaterial;
  private readonly inner: THREE.MeshBasicMaterial;
  private readonly glint: THREE.Mesh;
  private readonly debugMesh: THREE.Mesh;
  private walkPhase = 0;
  private flareAt = -1e9;
  private open = 0;

  constructor() {
    const tex = creatureSkin();
    this.skin = new THREE.MeshStandardMaterial({
      color: 0x6e6669, // множитель к тёмной текстуре: итог почти чёрный
      map: tex.map,
      bumpMap: tex.bump,
      bumpScale: 3.5,
      roughness: 0.55, // слегка влажный блик ловит свет лампы
      metalness: 0.04,
      emissive: new THREE.Color(0xb0180a),
      emissiveMap: tex.veins,
      emissiveIntensity: 0,
    });
    this.inner = new THREE.MeshBasicMaterial({ color: 0x000000 });

    this.buildLegs();
    this.buildTorso();
    this.buildHead();
    this.buildArms();

    // едва заметный красный отблеск в глубине нароста
    this.glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0x7a0e08, transparent: true, opacity: 0 }),
    );
    this.glint.position.set(0, 0.2, 0);
    this.head.add(this.glint);

    // отладочный каркас (виден только в режиме отладки)
    this.debugMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 2.3, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff3020, wireframe: true, transparent: true, opacity: 0.6, depthTest: false }),
    );
    this.debugMesh.position.y = 1.15;
    this.debugMesh.visible = false;
    this.debugMesh.renderOrder = 20;
    this.root.add(this.debugMesh);
  }

  // ------------------------------------------------------------------ сборка

  /** Сегмент конечности, свисающий вниз от точки крепления. */
  private bone(len: number, r0: number, r1: number, seg = 7): THREE.Mesh {
    const g = new THREE.CylinderGeometry(r1, r0, len, seg, 3);
    g.translate(0, -len / 2, 0);
    // утолщение в середине — «жилистая» мышца, а не труба
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = -p.getY(i) / len;
      const k = 1 + Math.sin(t * Math.PI) * 0.25;
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return new THREE.Mesh(g, this.skin);
  }

  private joint(r: number): THREE.Mesh {
    return new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), this.skin);
  }

  private buildLegs(): void {
    this.hips.position.y = 0.93;
    this.root.add(this.hips);
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), this.skin);
    pelvis.scale.set(0.95, 0.55, 0.7);
    this.hips.add(pelvis);
    for (const side of [-1, 1] as const) {
      const hip = new THREE.Group();
      hip.position.set(0.12 * side, -0.02, 0);
      hip.rotation.z = 0.06 * side;
      hip.add(this.bone(0.52, 0.052, 0.034));
      const knee = new THREE.Group();
      knee.position.y = -0.52;
      knee.add(this.joint(0.04));
      knee.add(this.bone(0.5, 0.034, 0.022));
      const ankle = new THREE.Group();
      ankle.position.y = -0.5;
      ankle.add(this.joint(0.035));
      // длинная стопа на «пальцах»: вытянута вперёд
      const foot = this.bone(0.2, 0.032, 0.014, 6);
      foot.rotation.x = Math.PI / 2 + 0.25;
      ankle.add(foot);
      knee.add(ankle);
      hip.add(knee);
      this.hips.add(hip);
      this.legs.push({ hip, knee, ankle });
    }
  }

  private buildTorso(): void {
    this.hips.add(this.spine);
    const chest = new THREE.Group();
    chest.scale.z = CHEST_DEPTH;
    this.spine.add(chest);
    const profile = CHEST.map(([r, y]) => new THREE.Vector2(r, y));
    chest.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 14), this.skin));
    // рёбра: парные дуги от спины к груди, с просветом посередине (грудина);
    // шаг и наклон чуть разные — чтобы не выглядело пружиной
    const ribYs = [0.37, 0.44, 0.505, 0.565, 0.62];
    for (const [i, y] of ribYs.entries()) {
      const R = chestRadius(y) + 0.004;
      for (const side of [1, -1]) {
        const droop = new THREE.Group(); // передний конец ребра ниже заднего
        droop.position.y = y;
        droop.rotation.x = 0.18 + i * 0.03;
        const turn = new THREE.Group();
        turn.rotation.y = side > 0 ? -0.55 : Math.PI - 1.3;
        const rib = new THREE.Mesh(new THREE.TorusGeometry(R, 0.01 + (i % 2) * 0.002, 4, 12, 1.85 - i * 0.04), this.skin);
        rib.rotation.x = -Math.PI / 2;
        turn.add(rib);
        droop.add(turn);
        chest.add(droop);
      }
    }
    // позвонки вдоль спины
    for (let i = 0; i < 11; i++) {
      const y = 0.04 + i * 0.075;
      const knob = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 5), this.skin);
      knob.rotation.x = Math.PI / 2 + 0.3;
      knob.position.set(0, y, chestRadius(y) + 0.012);
      chest.add(knob);
    }
    // лопатки — плоские выпуклости на спине
    for (const side of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), this.skin);
      blade.scale.set(0.075, 0.12, 0.035);
      blade.position.set(0.085 * side, 0.6, chestRadius(0.6) - 0.01);
      blade.rotation.z = 0.35 * side;
      chest.add(blade);
    }
    // ключицы
    for (const side of [-1, 1]) {
      const clav = this.bone(0.2, 0.022, 0.018, 5);
      clav.rotation.z = (Math.PI / 2 - 0.25) * side;
      clav.position.set(0, 0.76, -0.05);
      this.spine.add(clav);
    }
  }

  private buildHead(): void {
    // шея из трёх позвонков, изогнута вперёд
    this.neck.position.set(0, 0.82, -0.02);
    this.spine.add(this.neck);
    for (let i = 0; i < 3; i++) {
      const seg = this.joint(0.042 - i * 0.004);
      seg.scale.y = 1.4;
      seg.position.y = 0.05 + i * 0.075;
      this.neck.add(seg);
    }
    this.head.position.y = 0.24;
    this.neck.add(this.head);
    // нарост: две половины-«створки», шарнир у основания
    const prof = [
      [0.035, 0],
      [0.085, 0.07],
      [0.1, 0.18],
      [0.085, 0.32],
      [0.05, 0.45],
      [0.015, 0.55],
      [0.0, 0.58],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const podGeo = (start: number) => {
      const g = new THREE.LatheGeometry(prof, 7, start, Math.PI);
      // продольные гребни
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getX(i), p.getZ(i));
        const k = 1 + Math.max(0, Math.cos(a * 6)) * 0.08;
        p.setX(i, p.getX(i) * k * 0.85);
        p.setZ(i, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return g;
    };
    this.podR.add(new THREE.Mesh(podGeo(0), this.skin));
    this.podL.add(new THREE.Mesh(podGeo(Math.PI), this.skin));
    // половины видны с обеих сторон (на случай, когда раскрыты)
    for (const pod of [this.podL, this.podR]) (pod.children[0] as THREE.Mesh).material = this.skin;
    this.skin.side = THREE.DoubleSide;
    this.head.add(this.podL, this.podR);
    // внутренность: тусклое красное «нутро», видно только когда нарост раскрыт
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.035, 0.36, 6), this.inner);
    core.position.y = 0.24;
    this.head.add(core);
    // нарост смотрит вперёд-вниз
    this.head.rotation.x = -Math.PI / 2 + 0.45;
  }

  private buildArms(): void {
    for (const side of [-1, 1] as const) {
      const shoulder = new THREE.Group();
      shoulder.position.set(0.215 * side, 0.74, -0.02);
      shoulder.add(this.joint(0.05));
      shoulder.add(this.bone(0.55, 0.05, 0.035));
      const elbow = new THREE.Group();
      elbow.position.y = -0.55;
      elbow.add(this.joint(0.037));
      elbow.add(this.bone(0.58, 0.035, 0.022));
      const wrist = new THREE.Group();
      wrist.position.y = -0.58;
      const palm = this.joint(1);
      palm.scale.set(0.045, 0.07, 0.022);
      palm.position.y = -0.05;
      wrist.add(palm);
      const fingers: THREE.Group[] = [];
      for (let f = 0; f < 4; f++) {
        const fg = new THREE.Group();
        fg.position.set((f - 1.5) * 0.022, -0.1, (f === 0 || f === 3 ? 0.006 : -0.004));
        fg.rotation.z = (f - 1.5) * 0.12;
        const len = f === 0 || f === 3 ? 0.22 : 0.28;
        const finger = new THREE.Mesh(new THREE.ConeGeometry(0.011, len, 4), this.skin);
        finger.rotation.x = Math.PI;
        finger.position.y = -len / 2;
        fg.add(finger);
        wrist.add(fg);
        fingers.push(fg);
      }
      elbow.add(wrist);
      shoulder.add(elbow);
      this.spine.add(shoulder);
      this.arms.push({ shoulder, elbow, wrist, fingers, side });
    }
  }

  // ------------------------------------------------------------------ API

  setDebug(on: boolean): void {
    this.debugMesh.visible = on;
  }

  /** Вспышка прожилок (щелчки поиска, «заметило»). */
  flare(time: number): void {
    this.flareAt = time;
  }

  /** Бокс для лучей импульса (по нему точки ложатся на силуэт). */
  bounds(brain: CreatureBrain): Box3 {
    return { minX: brain.x - 0.28, maxX: brain.x + 0.28, minZ: brain.z - 0.28, maxZ: brain.z + 0.28, minY: 0, maxY: 2.2 };
  }

  update(brain: CreatureBrain, dt: number, time: number, distToPlayer: number): void {
    this.root.position.set(brain.x, 0, brain.z);
    this.root.rotation.y = brain.yaw;
    const st = brain.state;
    const dormant = st === 'dormant';
    const listening = st === 'listen';
    const searching = st === 'search';
    const hunting = brain.hunting || brain.seesPlayer;

    // Сбои походки: время от времени шаг «застревает», потом догоняет рывком.
    // Детерминированно от времени — без Math.random.
    const sp = brain.speed;
    const jitter = Math.sin(time * 0.9) * Math.sin(time * 2.7);
    const glitch = sp > 0.2 && jitter > 0.82;
    const stride = glitch ? 0.15 : jitter > 0.6 ? 1.8 : 1;
    this.walkPhase += dt * sp * 3.4 * stride;
    const swing = Math.min(1, sp / 2.5);
    const ph = this.walkPhase;

    const k = 1 - Math.exp(-dt * (listening ? 22 : 9));
    const lerp = (a: number, b: number) => a + (b - a) * k;

    // ---- поза корпуса
    const crouch = hunting ? 1 : listening ? 0.35 : 0;
    const lean = hunting ? -0.7 : listening ? -0.2 : -0.38;
    this.spine.rotation.x = lerp(this.spine.rotation.x, lean);
    this.spine.rotation.z = Math.sin(ph * 0.5) * 0.07 * swing + (glitch ? 0.06 : 0);
    // дыхание: грудь чуть расширяется
    this.spine.scale.x = 1 + Math.sin(time * (hunting ? 5 : 1.6)) * 0.015;
    this.hips.position.y = lerp(this.hips.position.y, 0.93 - crouch * 0.12) + Math.abs(Math.sin(ph)) * 0.04 * swing * k;

    // ---- ноги: колено «обратное» (голень уходит назад)
    for (const [i, leg] of this.legs.entries()) {
      const s = Math.sin(ph + i * Math.PI);
      const lift = Math.max(0, Math.cos(ph + i * Math.PI)); // нога в переносе сгибается сильнее
      // бедро уходит назад, голень — вперёд: колено «смотрит» назад, как у птицы
      leg.hip.rotation.x = -0.35 - crouch * 0.25 + s * 0.45 * swing;
      leg.knee.rotation.x = 0.9 + crouch * 0.45 + lift * 0.55 * swing;
      leg.ankle.rotation.x = -0.6 - crouch * 0.2 - lift * 0.3 * swing;
    }

    // ---- руки
    for (const arm of this.arms) {
      const s = Math.sin(ph + (arm.side > 0 ? 0 : Math.PI));
      const reach = hunting ? 0.85 : listening ? 0.45 : 0.32; // руки вперёд
      const sway = hunting ? 0.12 : 0.3;
      arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, reach - s * sway * swing);
      arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, (0.1 + (hunting ? 0.18 : 0)) * arm.side);
      arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, (hunting ? 0.55 : listening ? 0.7 : 0.25) + Math.max(0, s) * 0.2 * swing);
      // пальцы: медленно сжимаются-разжимаются, на охоте растопырены; мелкая дрожь
      for (const [f, fg] of arm.fingers.entries()) {
        const curl = hunting ? 0.15 : listening ? 0.9 + Math.sin(time * 6 + f) * 0.25 : 0.45 + Math.sin(time * 1.3 + f * 0.7) * 0.15;
        fg.rotation.x = lerp(fg.rotation.x, curl + Math.sin(time * 17 + f * 2.1) * 0.03);
      }
      arm.wrist.rotation.x = lerp(arm.wrist.rotation.x, hunting ? -0.3 : 0.1);
    }

    // ---- голова: наклоны набок при прислушивании, рывки при поиске
    let tilt = 0;
    let turn = 0;
    let pitch = 0;
    if (listening) {
      const step = Math.floor(time * 1.6);
      tilt = (step % 2 === 0 ? 1 : -1) * 0.55;
      turn = Math.sin(step * 12.9898) * 0.35;
      pitch = 0.15;
    } else if (searching) {
      turn = Math.sin(time * 9) * Math.sin(time * 2.3) * 0.4;
      tilt = Math.sin(time * 3.1) * 0.2;
      pitch = -0.1 + Math.sin(time * 1.7) * 0.15;
    } else if (hunting) {
      pitch = 0.45; // нарост поднят прямо на игрока
    }
    this.neck.rotation.x = lerp(this.neck.rotation.x, -0.75 + pitch);
    this.neck.rotation.y = lerp(this.neck.rotation.y, turn);
    this.neck.rotation.z = lerp(this.neck.rotation.z, tilt);

    // ---- нарост раскрывается: чуть-чуть при поиске, широко на охоте
    const flare = Math.max(0, 1 - (time - this.flareAt) / 0.9);
    const targetOpen = dormant ? 0 : hunting ? 0.42 + Math.sin(time * 14) * 0.04 : listening ? 0.12 : 0.03 + flare * 0.2;
    this.open += (targetOpen - this.open) * (1 - Math.exp(-dt * 7));
    this.podR.rotation.z = -this.open;
    this.podL.rotation.z = this.open;
    const innerGlow = Math.min(1, this.open * 2.2);
    this.inner.color.setRGB(0.028 * innerGlow, 0.0015 * innerGlow, 0.001 * innerGlow);

    // ---- прожилки: спят — темно; иначе тлеют, разгораются при прислушивании и охоте
    const base = dormant ? 0 : hunting ? 0.36 : listening ? 0.26 : 0.1;
    const flicker = 0.85 + Math.sin(time * 7.3) * 0.1 + Math.sin(time * 19.1) * 0.05;
    this.skin.emissiveIntensity = (base + flare * 0.7) * flicker;

    const glow = dormant ? 0 : Math.max(0, 1 - distToPlayer / 7) * (brain.seesPlayer ? 1 : 0.4);
    (this.glint.material as THREE.MeshBasicMaterial).opacity = Math.max(glow, innerGlow * 0.6);
  }
}
