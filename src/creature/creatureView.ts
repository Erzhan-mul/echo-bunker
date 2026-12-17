/**
 * Слушатель. Скелет и вся геометрия собираются при старте. Ось взгляда −Z.
 * По раскрытию раковин и цвету гортани видны намерения даже при выключенном звуке.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Box3 } from '../level/world';
import { creatureSkin } from '../render/textures';
import type { CreatureBrain } from './creatureBrain';
import { ANKLE_HEIGHT, LEG_SEGMENT, auricle, buildArm, buildLeg, limb, ribCage, throat } from './anatomy';
import { Tissue } from './tissue';

type Pose = Pick<CreatureBrain, 'x' | 'z' | 'yaw' | 'state' | 'speed' | 'hunting' | 'seesPlayer'>;
const SIDES = [-1, 1] as const;
const STEP = CONFIG.creature.stepLength;

/** Неподвижная сетка тени лежит у пола. Освещение уровня и карта теней не нужны. */
function contactShadows(root: THREE.Group) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const falloff = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  falloff.addColorStop(0, 'rgba(0,0,0,0.85)');
  falloff.addColorStop(0.58, 'rgba(0,0,0,0.36)');
  falloff.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = falloff;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  function shadow(w: number, h: number) {
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(plane, mat);
    mesh.scale.set(w, 1, h);
    mesh.position.set(0, 0.009, -0.07);
    root.add(mesh);
    return mesh;
  }
  shadow(1.16, 1.67).material.opacity = 0.52;
  return [shadow(0.36, 0.57), shadow(0.36, 0.57)];
}

export class CreatureView {
  readonly root = new THREE.Group();
  private readonly hips = limb(this.root, 0, 1.044, 0);
  private readonly spine = limb(this.hips, 0, 0, 0);
  private readonly neck = limb(this.spine, 0, 0.735, 0.032);
  private readonly head = limb(this.neck, 0, 0.013, -0.17);
  private readonly pods = SIDES.map(() => limb(this.head, 0, 0, 0));
  private readonly shadows = contactShadows(this.root);
  private readonly arms: ReturnType<typeof buildArm>[];
  private readonly legs: ReturnType<typeof buildLeg>[];
  private readonly skin: THREE.MeshStandardMaterial;
  private readonly blood = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private readonly debugMesh: THREE.Mesh;
  private walkPhase = 0;
  private walkAmount = 0;
  private flareAt = -Infinity;
  private lastTime = Infinity;
  private open = 0;

  constructor() {
    const tex = creatureSkin();
    this.skin = new THREE.MeshStandardMaterial({
      map: tex.map,
      vertexColors: true,
      color: 0xe8efff,
      bumpMap: tex.bump,
      bumpScale: 0.46,
      roughness: 0.44,
      metalness: 0.06,
      emissive: new THREE.Color(0xe02d0d),
      emissiveMap: tex.veins,
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
    });
    this.blood.map = tex.bump;
    const pelvis = new Tissue();
    pelvis.sweep([
      [0, -0.112, 0.005, 0], [0, -0.069, 0, 0.097, 0.07],
      [0, 0.013, 0, 0.141, 0.098], [0, 0.102, 0.016, 0.074, 0.057],
    ], 12);
    pelvis.attach(this.hips, this.skin);
    ribCage(this.spine, this.skin, this.blood);
    throat(this.neck, this.head, this.skin, this.blood);
    SIDES.forEach((s, i) => auricle(this.pods[i], s, this.skin, this.blood));
    this.arms = SIDES.map((s) => buildArm(this.spine, s, this.skin));
    this.legs = SIDES.map((s) => buildLeg(this.hips, s, this.skin));

    this.debugMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(CONFIG.creature.radius, CONFIG.creature.radius, 2.3, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff3020, wireframe: true, transparent: true, opacity: 0.6, depthTest: false }),
    );
    this.debugMesh.position.y = 1.15;
    this.debugMesh.visible = false;
    this.debugMesh.renderOrder = 20;
    this.root.add(this.debugMesh);
  }

  setDebug(on: boolean): void {
    this.debugMesh.visible = on;
  }

  flare(time: number): void {
    this.flareAt = time;
  }

  bounds(brain: CreatureBrain): Box3 {
    return { minX: brain.x - 0.28, maxX: brain.x + 0.28, minZ: brain.z - 0.28, maxZ: brain.z + 0.28, minY: 0, maxY: 2.2 };
  }

  /** Первая половина цикла — опора. Стопа отстаёт ровно на пройденную длину шага.
   * Обратная кинематика равных звеньев даёт сгиб колена назад без провала под пол. */
  private step(index: number): void {
    const leg = this.legs[index];
    const phase = (this.walkPhase + index) % 2;
    const lift = Math.max(0, phase - 1);
    const height = Math.sin(lift * Math.PI) ** 2 * 0.19 * this.walkAmount;
    const swing = phase - 0.5 - 2 * lift * lift * (3 - 2 * lift);
    const z = 0.035 + swing * STEP * this.walkAmount;
    const x = leg.side * (0.076 + height * 0.46);
    const down = this.hips.position.y + leg.hip.position.y - ANKLE_HEIGHT - height;
    const vertical = Math.hypot(down, x);
    const half = Math.acos(Math.min(1, Math.hypot(vertical, z) / (2 * LEG_SEGMENT)));
    leg.hip.rotation.x = Math.atan2(-z, vertical) - half;
    leg.hip.rotation.z = Math.atan2(x, down);
    leg.knee.rotation.x = 2 * half;
    leg.ankle.rotation.x = -leg.hip.rotation.x - 2 * half - height * 2.5;
    leg.ankle.rotation.z = -leg.hip.rotation.z;
    const shadow = this.shadows[index];
    shadow.position.x = leg.hip.position.x + x;
    shadow.position.z = z - 0.127;
    shadow.material.opacity = Math.exp(-height * 15);
  }

  update(brain: Pose, dt: number, time: number, distToPlayer: number): void {
    this.root.position.set(brain.x, 0, brain.z);
    this.root.rotation.y = brain.yaw;
    const reset = time < this.lastTime;
    if (reset) {
      this.walkPhase = this.walkAmount = this.open = 0;
      if (this.flareAt > time) this.flareAt = -Infinity;
    }
    this.lastTime = time;
    const dormant = brain.state === 'dormant';
    const listening = brain.state === 'listen';
    const searching = brain.state === 'search';
    const hunting = brain.hunting || brain.seesPlayer;
    const response = reset ? 1 : 1 - Math.exp(-dt * (listening ? 21 : 10));
    const ease = (from: number, to: number) => from + (to - from) * response;
    const flare = Math.max(0, 1 - Math.abs(time - this.flareAt) / 0.74) ** 2;
    const breath = Math.sin(time * (hunting ? 5.6 : 1.68));
    const twitch = Math.max(0, Math.sin(time * 2.33)) ** 24 * Math.sin(time * 30);

    // Пятка касается пола в момент звука шага из CreatureBrain.
    this.walkPhase = (this.walkPhase + dt * brain.speed / STEP) % 2;
    this.walkAmount = ease(this.walkAmount, Math.min(1, brain.speed / 1.2));
    const swing = Math.cos(this.walkPhase * Math.PI) * this.walkAmount;
    const roll = Math.sin(this.walkPhase * Math.PI) * this.walkAmount;
    const height = hunting ? 0.888 : dormant ? 0.966 : listening ? 1.082 : 1.025;
    this.hips.position.y = ease(this.hips.position.y, height + 0.064 * roll * roll);
    this.step(0);
    this.step(1);

    this.spine.rotation.x = ease(this.spine.rotation.x, (hunting ? -0.458 : listening ? -0.146 : -0.314) + 0.013 * breath);
    this.spine.rotation.z = -0.06 * roll + 0.017 * breath;
    this.spine.rotation.y = -0.14 * swing;
    this.spine.scale.x = 1 + 0.023 * breath;
    this.spine.scale.z = 1 + 0.041 * breath;

    for (const arm of this.arms) {
      const s = arm.side;
      const lead = swing * s;
      const reach = hunting ? 0.435 : listening ? 0.18 : 0.08;
      arm.shoulder.rotation.x = ease(arm.shoulder.rotation.x, reach + 0.33 * lead + 0.067 * s);
      arm.shoulder.rotation.z = ease(arm.shoulder.rotation.z, s * (hunting ? 0.36 : 0.24) + 0.046 * breath);
      arm.elbow.rotation.x = ease(arm.elbow.rotation.x, (hunting ? 0.55 : listening ? 0.58 : 0.43) + 0.15 * lead);
      arm.elbow.rotation.z = -0.265 * s;
      arm.wrist.rotation.x = ease(arm.wrist.rotation.x, hunting ? -0.16 : -0.34 + 0.068 * breath);
      arm.wrist.rotation.y = s * (hunting ? -0.58 : -0.81);
      for (let i = 0; i < arm.fingers.length; i++) {
        const finger = arm.fingers[i];
        const flex = Math.sin(time * (listening ? 4.9 : 1.9) + 0.71 * i + s);
        finger.rotation.x = ease(finger.rotation.x, (hunting ? 0.135 : 0.39) + 0.19 * flex + 0.14 * twitch);
        finger.rotation.z = ease(finger.rotation.z, (i - 1.5) * s * (hunting ? 0.32 : 0.142) + 0.047 * flex);
      }
    }

    // Замирает ухом к звуку, затем мелкими движениями ловит отражения.
    const tilt = listening ? 0.405 + 0.082 * breath : searching ? Math.sin(time * 3.3) * 0.24 : 0.05 * breath;
    const yaw = searching ? Math.sin(time * 6.6) * 0.32 : listening ? 0.102 * breath : -0.03 * roll;
    this.neck.rotation.y = ease(this.neck.rotation.y, yaw + (dormant ? 0 : 0.088 * twitch));
    this.neck.rotation.z = ease(this.neck.rotation.z, tilt);
    this.head.rotation.x = ease(this.head.rotation.x, hunting ? 0.53 : dormant ? -0.48 : listening ? 0.17 : 0.123);
    this.head.rotation.z = ease(this.head.rotation.z, (listening ? 0.139 : 0.016) * twitch);
    const target = dormant ? 0 : hunting ? 0.53 + 0.033 * breath : listening ? 0.252 : searching ? 0.142 : 0.062;
    this.open = ease(this.open, target + flare * 0.093);
    for (let i = 0; i < this.pods.length; i++) {
      const s = SIDES[i];
      const open = this.open * (1 + s * 0.059 * breath);
      this.pods[i].rotation.z = -s * open;
      this.pods[i].rotation.y = -s * open * 0.62;
    }
    const heat = dormant ? 0 : hunting ? 1 : listening ? 0.61 : searching ? 0.47 : 0.23;
    const glow = (heat + 0.63 * flare) * (0.96 + 0.04 * breath);
    this.skin.emissiveIntensity = glow * 0.3;
    const factor = glow * (1.19 + 0.54 * Math.min(1, distToPlayer / 3));
    this.blood.color.setRGB(factor, factor * 0.055, factor * 0.018);
  }
}
