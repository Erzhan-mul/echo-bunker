/**
 * Визуал импульса: точки на реальных поверхностях (пересечения лучей) и
 * обрывки контуров, видимые из точки импульса. Препятствия уважаются дважды:
 * лучи останавливаются на первой поверхности, а точки рисуются с проверкой глубины.
 * Импульс игрока — холодный голубой, чужой отклик — приглушённый красный.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Box3, LevelWorld } from '../level/world';
import { buildEdges, type EdgeSeg } from './edges';
import { SurfaceWaves } from './surfaceWaves';
import { Traces } from './traces';

export enum ScanKind {
  Player = 0,
  Echo = 1,
}

export interface ScanEmitOptions {
  x: number;
  y: number;
  z: number;
  kind: ScanKind;
  time: number;
  rays: number;
  range: number;
  waveSpeed: number;
  hold: number;
  fade: number;
  edgeRange: number;
  /** доля контурных кусков, которые проявятся (остальные — пропуски) */
  edgeFill: number;
  extraBox?: Box3 | null;
  /** Текущая поза существа. Используется только вместе с extraBox. */
  focusObject?: THREE.Object3D;
  /** дополнительные лучи, нацеленные в extraBox (силуэт существа проявляется точками, если он на виду) */
  focusRays?: number;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const SIGNAL = /* glsl */ `
  attribute float aBirth;
  attribute float aKind;
  attribute vec3 aLife; // hold, fade, strength
  uniform float uTime;
  uniform float uReduced;
  uniform float uResidual;
  uniform float uResidualTime;
  varying float vI;
  varying float vKind;
  varying float vFront;
  void sampleSignal() {
    float age = uTime - aBirth;
    float rise = smoothstep(0.0, mix(0.035, 0.32, uReduced), age);
    float fall = age - aLife.x;
    float level = mix(1.0, uResidual, smoothstep(0.0, max(aLife.y, 0.001), fall));
    float tail = 1.0 - smoothstep(0.0, uResidualTime, fall - aLife.y);
    vI = rise * level * tail * aLife.z;
    vFront = (1.0 - uReduced) * (1.0 - smoothstep(0.0, 0.34, age));
    vKind = aKind;
  }
`;

const POINT_VERT = /* glsl */ `
  ${SIGNAL}
  uniform float uPixel;
  void main() {
    sampleSignal();
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = clamp(25.0 / max(0.3, -mv.z), 8.5, 21.0);
    gl_PointSize = size * (1.0 + 0.36 * vFront) * uPixel;
    if (vI < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const POINT_FRAG = /* glsl */ `
  varying float vI;
  varying float vKind;
  varying float vFront;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = dot(c, c);
    float halo = exp2(-6.0 * d) * 0.26 + exp2(-23.0 * d) * 0.32;
    float bead = 1.0 - smoothstep(0.005, 0.041, d);
    vec3 color = mix(vec3(0.08, 0.78, 1.0), vec3(1.0, 0.10, 0.02), vKind);
    vec3 core = mix(vec3(0.73, 0.98, 1.0), vec3(1.0, 0.42, 0.13), vKind);
    gl_FragColor = vec4((core * bead + color * halo * (1.0 + vFront)) * vI, 1.0);
  }
`;

const LINE_VERT = /* glsl */ `
  ${SIGNAL}
  void main() {
    sampleSignal();
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LINE_FRAG = /* glsl */ `
  varying float vI;
  varying float vKind;
  varying float vFront;
  void main() {
    if (vI < 0.003) discard;
    vec3 cyan = vec3(0.22, 0.81, 0.94);
    vec3 red = vec3(0.99, 0.17, 0.04);
    gl_FragColor = vec4(mix(cyan, red, vKind) * vI * (0.78 + vFront), 1.0);
  }
`;

export class ScanSystem {
  readonly group = new THREE.Group();
  private readonly waves: SurfaceWaves;
  private readonly traces: Traces;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly birth: Float32Array;
  private readonly kind: Float32Array;
  private readonly life: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private cursor = 0;
  private readonly edges: EdgeSeg[];
  private readonly ePos: Float32Array;
  private readonly eBirth: Float32Array;
  private readonly eKind: Float32Array;
  private readonly eLife: Float32Array;
  private readonly eGeo: THREE.BufferGeometry;
  private readonly pointMat: THREE.ShaderMaterial;
  private readonly lineMat: THREE.ShaderMaterial;
  private pulseIndex = 0;
  /** Для тестов: точки последнего испускания (мировые координаты + источник). */
  lastEmit: { ox: number; oy: number; oz: number; points: number[] } | null = null;

  constructor(private readonly world: LevelWorld) {
    this.traces = new Traces(world, this.group);
    this.waves = new SurfaceWaves(world, this.group);
    const P = CONFIG.pulse;
    this.capacity = (P.rays + 160) * P.pointBuffer + CONFIG.echo.rays * 3;
    this.pos = new Float32Array(this.capacity * 3);
    this.birth = new Float32Array(this.capacity).fill(-1e6);
    this.kind = new Float32Array(this.capacity);
    this.life = new Float32Array(this.capacity * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aBirth', new THREE.BufferAttribute(this.birth, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(26, 1.5, 8), 100);

    const uniforms = {
      uTime: { value: 0 },
      uPixel: { value: 1 },
      uReduced: { value: 0 },
      uResidual: { value: P.residualLevel },
      uResidualTime: { value: P.residualTime },
    };
    this.pointMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(this.geo, this.pointMat);
    points.frustumCulled = false;
    points.renderOrder = 10;
    this.group.add(points);

    this.edges = buildEdges(world.grid, world.wallHeight);
    const n = this.edges.length;
    this.ePos = new Float32Array(n * 6);
    this.eBirth = new Float32Array(n * 2).fill(-1e6);
    this.eKind = new Float32Array(n * 2);
    this.eLife = new Float32Array(n * 6);
    this.edges.forEach((e, i) => {
      this.ePos.set([e.ax, e.ay, e.az, e.bx, e.by, e.bz], i * 6);
    });
    this.eGeo = new THREE.BufferGeometry();
    this.eGeo.setAttribute('position', new THREE.BufferAttribute(this.ePos, 3));
    this.eGeo.setAttribute('aBirth', new THREE.BufferAttribute(this.eBirth, 1).setUsage(THREE.DynamicDrawUsage));
    this.eGeo.setAttribute('aKind', new THREE.BufferAttribute(this.eKind, 1).setUsage(THREE.DynamicDrawUsage));
    this.eGeo.setAttribute('aLife', new THREE.BufferAttribute(this.eLife, 3).setUsage(THREE.DynamicDrawUsage));
    this.lineMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(this.eGeo, this.lineMat);
    lines.frustumCulled = false;
    lines.renderOrder = 9;
    this.group.add(lines);
  }

  get edgeCount(): number {
    return this.edges.length;
  }

  setTime(t: number, pixelRatio: number, reduced: boolean): void {
    this.waves.setTime(t, reduced);
    this.traces.setTime(t, reduced);
    this.pointMat.uniforms.uTime.value = t;
    this.pointMat.uniforms.uPixel.value = pixelRatio;
    this.pointMat.uniforms.uReduced.value = reduced ? 1 : 0;
  }

  /** Полная очистка (перезапуск попытки). */
  clear(): void {
    this.waves.clear();
    this.traces.clear();
    this.birth.fill(-1e6);
    this.eBirth.fill(-1e6);
    this.cursor = 0;
    this.pulseIndex = 0;
    this.lastEmit = null;
    this.markDirty();
  }

  emit(o: ScanEmitOptions): number {
    this.waves.emit(o);
    if (o.kind === ScanKind.Player) this.traces.emit(o);
    const pts: number[] = [];
    const rot = this.pulseIndex++ * 0.61;
    const add = (px: number, py: number, pz: number, d: number, strength: number) => {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      this.pos[idx * 3] = px;
      this.pos[idx * 3 + 1] = py;
      this.pos[idx * 3 + 2] = pz;
      this.birth[idx] = o.time + d / o.waveSpeed;
      this.kind[idx] = o.kind;
      this.life[idx * 3] = o.hold;
      this.life[idx * 3 + 1] = o.fade;
      this.life[idx * 3 + 2] = strength * (1 - 0.55 * (d / o.range));
      pts.push(px, py, pz);
    };
    for (let i = 0; i < o.rays; i++) {
      // спираль Фибоначчи по сфере, слегка срезанная сверху и снизу
      const u = (i + 0.5) / o.rays;
      const dy = -0.78 + u * 1.42;
      const r = Math.sqrt(1 - dy * dy);
      const th = i * GOLDEN + rot;
      const dx = Math.cos(th) * r;
      const dz = Math.sin(th) * r;
      const hit = this.world.raycast(o.x, o.y, o.z, dx, dy, dz, o.range, o.extraBox);
      if (!hit || (hit.kind === 2 && o.focusObject && o.focusRays)) continue;
      const back = 0.025;
      add(hit.x - dx * back, hit.y - dy * back, hit.z - dz * back, hit.t, hit.kind === 2 ? 1.25 : 1);
    }
    // Фиксируем именно ту позу, в которой импульс застал Слушателя. После
    // его шага остаётся призрачный силуэт, а не прямоугольник коллайдера.
    const fb = o.extraBox;
    if (fb && o.focusRays && o.focusObject) {
      const cx = (fb.minX + fb.maxX) / 2;
      const cz = (fb.minZ + fb.maxZ) / 2;
      if (Math.hypot(cx - o.x, cz - o.z) < o.range + 1) {
        samplePose(o.focusObject, o.focusRays, this.pulseIndex, (p) => {
          const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
          const d = Math.hypot(dx, dy, dz);
          if (d > o.range || d < 0.025) return;
          if (this.world.raycast(o.x, o.y, o.z, dx / d, dy / d, dz / d, d)) return;
          add(p.x - dx * 0.018 / d, p.y - dy * 0.018 / d, p.z - dz * 0.018 / d, d, 1.22);
        });
      }
    } else if (fb && o.focusRays) {
      for (let i = 0; i < o.focusRays; i++) {
        const tx = fb.minX + (fb.maxX - fb.minX) * hash01(i * 7 + this.pulseIndex * 131);
        const ty = fb.minY + (fb.maxY - fb.minY) * hash01(i * 13 + 5 + this.pulseIndex * 17);
        const tz = fb.minZ + (fb.maxZ - fb.minZ) * hash01(i * 29 + 11 + this.pulseIndex * 3);
        let dx = tx - o.x;
        let dy = ty - o.y;
        let dz = tz - o.z;
        const l = Math.hypot(dx, dy, dz);
        if (l > o.range || l < 1e-3) continue;
        dx /= l;
        dy /= l;
        dz /= l;
        const hit = this.world.raycast(o.x, o.y, o.z, dx, dy, dz, o.range, fb);
        if (!hit || hit.kind !== 2) continue; // перекрыто — точку не ставим
        add(hit.x - dx * 0.025, hit.y - dy * 0.025, hit.z - dz * 0.025, hit.t, 1.25);
      }
    }
    // контуры: только видимые из точки импульса куски, с пропусками
    const seed = this.pulseIndex * 7919;
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const dx = e.px - o.x;
      const dy = e.py - o.y;
      const dz = e.pz - o.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > o.edgeRange) continue;
      if (hash01(i * 31 + seed) > o.edgeFill) continue;
      if (this.world.raycast(o.x, o.y, o.z, dx / d, dy / d, dz / d, d, o.extraBox)) continue;
      const strength = e.weight * (1 - 0.7 * (d / o.edgeRange));
      for (let k = 0; k < 2; k++) {
        const j = i * 6 + k * 3;
        const dist = Math.hypot(this.ePos[j] - o.x, this.ePos[j + 1] - o.y, this.ePos[j + 2] - o.z);
        this.eBirth[i * 2 + k] = o.time + dist / o.waveSpeed;
        this.eKind[i * 2 + k] = o.kind;
        this.eLife[(i * 2 + k) * 3] = o.hold;
        this.eLife[(i * 2 + k) * 3 + 1] = o.fade;
        this.eLife[(i * 2 + k) * 3 + 2] = strength;
      }
    }
    this.lastEmit = { ox: o.x, oy: o.y, oz: o.z, points: pts };
    this.markDirty();
    return pts.length / 3;
  }

  /** Сколько точек сейчас видимо (для отладки/тестов). */
  activeCount(time: number): number {
    let n = 0;
    const tail = CONFIG.pulse.residualTime;
    for (let i = 0; i < this.capacity; i++) {
      const age = time - this.birth[i];
      if (age >= 0 && age < this.life[i * 3] + this.life[i * 3 + 1] + tail) n++;
    }
    return n;
  }

  private markDirty(): void {
    for (const g of [this.geo, this.eGeo])
      for (const name of ['position', 'aBirth', 'aKind', 'aLife']) {
        const a = g.getAttribute(name) as THREE.BufferAttribute;
        a.needsUpdate = true;
      }
  }
}

/** Выборка на треугольниках в текущей позе. Сложность O(меши + точки),
 * без перебора всех треугольников для каждого луча. */
function samplePose(root: THREE.Object3D, count: number, seed: number, visit: (p: THREE.Vector3) => void) {
  root.updateWorldMatrix(true, true);
  const parts: { mesh: THREE.Mesh; end: number }[] = [];
  const size = new THREE.Vector3();
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  let total = 0;
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh.material.transparent) return;
    const geo = mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    geo.boundingBox!.getSize(size).multiply(mesh.scale);
    // Приближаем площадь по габаритам части тела, чтобы руки и ноги не
    // терялись на фоне мелких деталей с большим числом треугольников.
    total += size.x * size.y + size.y * size.z + size.z * size.x;
    parts.push({ mesh, end: total });
  });
  if (total <= 0) return;
  let j = 0;
  for (let i = 0; i < count; i++) {
    while (parts[j].end < (i + 0.5) / count * total) j++;
    const mesh = parts[j].mesh;
    const { index, attributes } = mesh.geometry;
    const pos = attributes.position;
    const n = seed * 1237 + i * 3;
    const offset = 3 * Math.floor(hash01(n) * (index?.count ?? pos.count) / 3);
    const a = Math.sqrt(hash01(n + 1));
    const b = a * hash01(n + 2);
    p.set(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      v.fromBufferAttribute(pos, index ? index.getX(offset + k) : offset + k);
      p.addScaledVector(v, k === 0 ? 1 - a : k === 1 ? a - b : b);
    }
    visit(p.applyMatrix4(mesh.matrixWorld));
  }
}

function hash01(n: number): number {
  let x = (n ^ 61) ^ (n >>> 16);
  x = Math.imul(x, 9);
  x ^= x >>> 4;
  x = Math.imul(x, 0x27d4eb2d);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}
