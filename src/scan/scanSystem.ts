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
  /** дополнительные лучи, нацеленные в extraBox (силуэт существа проявляется точками, если он на виду) */
  focusRays?: number;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const POINT_VERT = /* glsl */ `
  attribute float aBirth;
  attribute float aKind;
  attribute vec3 aLife; // hold, fade, strength
  uniform float uTime;
  uniform float uPixel;
  uniform float uReduced;
  uniform float uResidual;
  uniform float uResidualTime;
  varying float vI;
  varying float vKind;
  void main() {
    float age = uTime - aBirth;
    float fadeIn = mix(0.05, 0.28, uReduced);
    float i = 0.0;
    if (age >= 0.0) {
      float hold = aLife.x;
      float fade = aLife.y;
      if (age < fadeIn) i = age / fadeIn;
      else if (age < hold) i = 1.0;
      else if (age < hold + fade) i = mix(1.0, uResidual, smoothstep(0.0, 1.0, (age - hold) / fade));
      else i = uResidual * (1.0 - clamp((age - hold - fade) / uResidualTime, 0.0, 1.0));
      // короткая вспышка фронта волны (в режиме уменьшенных эффектов отключена)
      i += (1.0 - uReduced) * 0.6 * exp(-age * 14.0) * step(0.0, age);
    }
    vI = i * aLife.z;
    vKind = aKind;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = clamp(9.0 / max(0.3, -mv.z), 1.8, 6.0) * uPixel;
    gl_PointSize = vI > 0.003 ? size : 0.0;
  }
`;

const POINT_FRAG = /* glsl */ `
  varying float vI;
  varying float vKind;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.1, d);
    vec3 cyan = vec3(0.42, 0.92, 1.0);
    vec3 red = vec3(0.75, 0.10, 0.06);
    vec3 col = mix(cyan, red, vKind);
    gl_FragColor = vec4(col * vI * soft, 1.0);
  }
`;

const LINE_VERT = /* glsl */ `
  attribute float aBirth;
  attribute float aKind;
  attribute vec3 aLife;
  uniform float uTime;
  uniform float uReduced;
  uniform float uResidual;
  uniform float uResidualTime;
  varying float vI;
  varying float vKind;
  void main() {
    float age = uTime - aBirth;
    float fadeIn = mix(0.08, 0.35, uReduced);
    float i = 0.0;
    if (age >= 0.0) {
      float hold = aLife.x;
      float fade = aLife.y;
      if (age < fadeIn) i = age / fadeIn;
      else if (age < hold) i = 1.0;
      else if (age < hold + fade) i = mix(1.0, uResidual * 0.7, smoothstep(0.0, 1.0, (age - hold) / fade));
      else i = uResidual * 0.7 * (1.0 - clamp((age - hold - fade) / uResidualTime, 0.0, 1.0));
    }
    vI = i * aLife.z;
    vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LINE_FRAG = /* glsl */ `
  varying float vI;
  varying float vKind;
  void main() {
    if (vI < 0.003) discard;
    vec3 cyan = vec3(0.30, 0.85, 0.95);
    vec3 red = vec3(0.65, 0.08, 0.05);
    gl_FragColor = vec4(mix(cyan, red, vKind) * vI, 1.0);
  }
`;

export class ScanSystem {
  readonly group = new THREE.Group();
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
    this.pointMat.uniforms.uTime.value = t;
    this.pointMat.uniforms.uPixel.value = pixelRatio;
    this.pointMat.uniforms.uReduced.value = reduced ? 1 : 0;
  }

  /** Полная очистка (перезапуск попытки). */
  clear(): void {
    this.birth.fill(-1e6);
    this.eBirth.fill(-1e6);
    this.cursor = 0;
    this.pulseIndex = 0;
    this.lastEmit = null;
    this.markDirty();
  }

  emit(o: ScanEmitOptions): number {
    const pts: number[] = [];
    const rot = this.pulseIndex++ * 0.61;
    let made = 0;
    for (let i = 0; i < o.rays; i++) {
      // спираль Фибоначчи по сфере, слегка срезанная сверху и снизу
      const u = (i + 0.5) / o.rays;
      const dy = -0.78 + u * 1.42;
      const r = Math.sqrt(1 - dy * dy);
      const th = i * GOLDEN + rot;
      const dx = Math.cos(th) * r;
      const dz = Math.sin(th) * r;
      const hit = this.world.raycast(o.x, o.y, o.z, dx, dy, dz, o.range, o.extraBox);
      if (!hit) continue;
      const back = 0.025;
      const px = hit.x - dx * back;
      const py = hit.y - dy * back;
      const pz = hit.z - dz * back;
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      this.pos[idx * 3] = px;
      this.pos[idx * 3 + 1] = py;
      this.pos[idx * 3 + 2] = pz;
      this.birth[idx] = o.time + hit.t / o.waveSpeed;
      this.kind[idx] = o.kind;
      const fall = 1 - 0.55 * (hit.t / o.range);
      this.life[idx * 3] = o.hold;
      this.life[idx * 3 + 1] = o.fade;
      this.life[idx * 3 + 2] = fall * (hit.kind === 2 ? 1.25 : 1);
      pts.push(px, py, pz);
      made++;
    }
    // прицельные лучи в бокс существа — обычные лучи, стены их тоже перекрывают
    const fb = o.extraBox;
    if (fb && o.focusRays) {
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
        const idx = this.cursor;
        this.cursor = (this.cursor + 1) % this.capacity;
        const px = hit.x - dx * 0.025;
        const py = hit.y - dy * 0.025;
        const pz = hit.z - dz * 0.025;
        this.pos[idx * 3] = px;
        this.pos[idx * 3 + 1] = py;
        this.pos[idx * 3 + 2] = pz;
        this.birth[idx] = o.time + hit.t / o.waveSpeed;
        this.kind[idx] = o.kind;
        this.life[idx * 3] = o.hold;
        this.life[idx * 3 + 1] = o.fade;
        this.life[idx * 3 + 2] = 1.2 * (1 - 0.5 * (hit.t / o.range));
        pts.push(px, py, pz);
        made++;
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
      if (!this.world.visible(o.x, o.z, e.px, e.pz)) continue;
      const b = o.time + d / o.waveSpeed;
      const strength = e.weight * (1 - 0.7 * (d / o.edgeRange));
      for (let k = 0; k < 2; k++) {
        this.eBirth[i * 2 + k] = b;
        this.eKind[i * 2 + k] = o.kind;
        this.eLife[(i * 2 + k) * 3] = o.hold;
        this.eLife[(i * 2 + k) * 3 + 1] = o.fade;
        this.eLife[(i * 2 + k) * 3 + 2] = strength;
      }
    }
    this.lastEmit = { ox: o.x, oy: o.y, oz: o.z, points: pts };
    this.markDirty();
    return made;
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

function hash01(n: number): number {
  let x = (n ^ 61) ^ (n >>> 16);
  x = Math.imul(x, 9);
  x ^= x >>> 4;
  x = Math.imul(x, 0x27d4eb2d);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}
