/**
 * Визуал существа «Слушатель»: высокий сутулый силуэт с длинными руками и
 * вытянутым наростом вместо головы. Почти чёрный — в темноте читается только
 * движение; целиком проявляется лишь точками импульса.
 */
import * as THREE from 'three';
import type { CreatureBrain } from './creatureBrain';
import type { Box3 } from '../level/world';

export class CreatureView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly glint: THREE.Mesh;
  private walkPhase = 0;
  private readonly debugMesh: THREE.Mesh;

  constructor() {
    const skin = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.85, metalness: 0.05 });
    const limb = (len: number, r: number) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 8), skin);
      m.position.y = -len / 2;
      return m;
    };
    // ноги
    for (const [leg, x] of [
      [this.legL, -0.13],
      [this.legR, 0.13],
    ] as const) {
      leg.position.set(x, 1.05, 0);
      leg.add(limb(1.0, 0.07));
      this.root.add(leg);
    }
    // корпус (наклонён вперёд)
    this.body.position.set(0, 1.05, 0);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.85, 4, 10), skin);
    torso.position.y = 0.5;
    torso.scale.set(1, 1, 0.75);
    this.body.add(torso);
    this.body.rotation.x = -0.35;
    this.root.add(this.body);
    // руки — до колен
    for (const [arm, x] of [
      [this.armL, -0.28],
      [this.armR, 0.28],
    ] as const) {
      arm.position.set(x, 0.95, 0);
      const upper = limb(1.25, 0.05);
      arm.add(upper);
      const hand = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 5), skin);
      hand.position.y = -1.45;
      hand.rotation.x = Math.PI;
      arm.add(hand);
      this.body.add(arm);
    }
    // «голова»: вытянутый нарост, направленный вперёд-вниз
    this.head.position.set(0, 1.05, -0.05);
    const growth = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 4, 10), skin);
    growth.rotation.x = -1.2;
    growth.position.set(0, 0.06, -0.18);
    this.head.add(growth);
    this.body.add(this.head);
    // едва заметный красный отблеск (только когда оно рядом и смотрит на игрока)
    this.glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0x5a0a06, transparent: true, opacity: 0.0 }),
    );
    this.glint.position.set(0, 0.0, -0.42);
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

  setDebug(on: boolean): void {
    this.debugMesh.visible = on;
  }

  /** Бокс для лучей импульса (по нему точки ложатся на силуэт). */
  bounds(brain: CreatureBrain): Box3 {
    return { minX: brain.x - 0.28, maxX: brain.x + 0.28, minZ: brain.z - 0.28, maxZ: brain.z + 0.28, minY: 0, maxY: 2.25 };
  }

  update(brain: CreatureBrain, dt: number, time: number, distToPlayer: number): void {
    this.root.position.set(brain.x, 0, brain.z);
    this.root.rotation.y = brain.yaw;
    const sp = brain.speed;
    this.walkPhase += dt * sp * 3.4;
    const swing = Math.min(1, sp / 2.5);
    const ph = this.walkPhase;
    this.legL.rotation.x = Math.sin(ph) * 0.55 * swing;
    this.legR.rotation.x = -Math.sin(ph) * 0.55 * swing;
    this.armL.rotation.x = -Math.sin(ph) * 0.35 * swing + 0.1;
    this.armR.rotation.x = Math.sin(ph) * 0.35 * swing + 0.1;
    // неровная, «неправильная» походка: рывки плеч и головы
    this.body.rotation.z = Math.sin(ph * 0.5) * 0.08 * swing;
    this.body.position.y = 1.05 + Math.abs(Math.sin(ph)) * 0.05 * swing;
    const searching = brain.state === 'search' || brain.state === 'listen';
    const twitch = searching ? Math.sin(time * 9) * Math.sin(time * 2.3) * 0.25 : 0;
    this.head.rotation.y = twitch;
    this.head.rotation.x = searching ? -0.25 + Math.sin(time * 1.7) * 0.15 : 0;
    const glow = brain.state === 'dormant' ? 0 : Math.max(0, 1 - distToPlayer / 7) * (brain.seesPlayer ? 1 : 0.4);
    (this.glint.material as THREE.MeshBasicMaterial).opacity = glow;
  }
}
