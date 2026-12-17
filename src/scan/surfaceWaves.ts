import * as THREE from 'three';
import type { Box3, LevelWorld } from '../level/world';
import type { ScanEmitOptions } from './scanSystem';

const AFTERGLOW = 1.05;
const SAMPLE_STEP = 0.25;

// Сетка прилегает к бетону. Её вершины нужны только для проверки видимости
// из источника. Само пересечение сферы со стеной считаем точно, на пиксель.
function buildShell(world: LevelWorld) {
  const { grid, wallHeight: h } = world;
  const s = grid.size;
  const positions: number[] = [];
  const uv: number[] = [];
  const triangles: number[] = [];
  const inset = 0.005;
  const cols = Math.ceil(s / SAMPLE_STEP);
  const face = (x: number, y: number, z: number, nx: number, nz: number) => {
    const wall = nx !== 0 || nz !== 0;
    const rows = wall ? Math.ceil(h / SAMPLE_STEP) : cols;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * s;
        const v = (j / rows) * (wall ? h : s);
        const px = x + (nx ? nx * inset : u);
        const py = wall ? v : y;
        const pz = z + (nz ? nz * inset : wall ? u : v);
        const k = positions.length / 3;
        positions.push(px, py, pz);
        uv.push(nx ? pz : px, wall ? py : pz);
        if (i && j) triangles.push(k, k - 1, k - cols - 1, k - 1, k - cols - 2, k - cols - 1);
      }
    }
  };
  for (let z = 0; z < grid.h; z++) {
    for (let x = 0; x < grid.w; x++) {
      if (!grid.isFloor(x, z)) continue;
      face(x * s, inset, z * s, 0, 0);
      face(x * s, h - inset, z * s, 0, 0);
      if (grid.isSolid(x - 1, z)) face(x * s, 0, z * s, 1, 0);
      if (grid.isSolid(x + 1, z)) face((x + 1) * s, 0, z * s, -1, 0);
      if (grid.isSolid(x, z - 1)) face(x * s, 0, z * s, 0, 1);
      if (grid.isSolid(x, z + 1)) face(x * s, 0, (z + 1) * s, 0, -1);
    }
  }
  return {
    position: new THREE.Float32BufferAttribute(positions, 3),
    uv: new THREE.Float32BufferAttribute(uv, 2),
    triangles: new Uint32Array(triangles),
  };
}

const VERT = /* glsl */ `
  attribute float aOpen;
  varying float vOpen;
  varying vec3 vPosition;
  varying vec2 vUv;
  void main() {
    vPosition = position;
    vUv = uv;
    vOpen = aOpen;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uOrigin;
  uniform float uRadius, uRange, uSpeed, uEcho;
  varying float vOpen;
  varying vec3 vPosition;
  varying vec2 vUv;
  void main() {
    float d = distance(vPosition, uOrigin);
    float pixel = fwidth(d);
    float trail = uRadius - d;
    float age = trail / uSpeed;
    if (trail < 0.0 || d > uRange || age > ${AFTERGLOW}) discard;

    // Неровность бетона разрывает светлые гребни, особенно у чужой волны.
    float rough = sin(vUv.x * 16.2 + sin(vUv.y * 23.0)) * sin(vUv.y * 9.4 - vUv.x * 3.0);
    float slip = rough * mix(0.018, 0.063, uEcho);
    float r = trail + slip;
    float crest = exp2(-abs(r - 0.065) / (0.046 + min(0.2, pixel * 0.48)));
    float second = exp2(-abs(r - 0.47) / (0.07 + min(0.1, pixel * 0.35)));
    float bloom = exp2(-trail * 1.35);

    // Затухающие полосы остаются в координатах помещения после прохода
    // фронта. Гасим субпиксельные полосы вдали, чтобы они не мерцали.
    float phase = (d - slip - age * 0.42) * 1.45;
    float width = pixel * 1.45;
    float ring = abs(fract(phase + 0.5) - 0.5);
    float ridges = (1.0 - smoothstep(0.0, 0.028 + width, ring))
                 * (1.0 - smoothstep(0.025, 0.14, width));
    float gain = (1.0 - smoothstep(0.19, ${AFTERGLOW}, age)) * (1.0 - smoothstep(uRange * 0.57, uRange, d));
    vec3 light = mix(vec3(0.12, 0.81, 1.0), vec3(1.0, 0.15, 0.028), uEcho);
    vec3 hot = mix(vec3(0.72, 0.98, 1.0), vec3(1.0, 0.48, 0.14), uEcho);
    vec3 c = hot * (0.7 * crest + 0.28 * second);
    c += light * (0.25 * bloom + 0.036 + 0.20 * ridges) * (0.76 + 0.4 * rough);
    gl_FragColor = vec4(c * gain * vOpen, 1.0);
  }
`;

function createLayer(shell: ReturnType<typeof buildShell>) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', shell.position);
  geo.setAttribute('uv', shell.uv);
  const open = new THREE.BufferAttribute(new Uint8Array(shell.position.count), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aOpen', open);
  const index = new THREE.BufferAttribute(new Uint32Array(shell.triangles.length), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(index);
  const uniforms = {
    uOrigin: { value: new THREE.Vector3() },
    uRange: { value: 0 },
    uRadius: { value: 0 },
    uSpeed: { value: 1 },
    uEcho: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 8;
  return { mesh, uniforms, index, open, start: -Infinity, end: -Infinity };
}

function blocker(b: Box3) {
  return new THREE.Box3(new THREE.Vector3(b.minX, b.minY, b.minZ), new THREE.Vector3(b.maxX, b.maxY, b.maxZ));
}

export class SurfaceWaves {
  private readonly shell;
  private readonly seen;
  private readonly layers;
  private readonly obstacles;
  private reduced = false;

  constructor(private readonly world: LevelWorld, group: THREE.Group) {
    this.shell = buildShell(world);
    this.seen = new Uint8Array(this.shell.position.count);
    this.layers = [createLayer(this.shell), createLayer(this.shell)];
    this.obstacles = world.propBoxes.map(blocker);
    for (const layer of this.layers) group.add(layer.mesh);
  }

  emit(o: ScanEmitOptions): void {
    if (this.reduced) return;
    const layer = this.layers[o.kind];
    const { uniforms, index, mesh, open } = layer;
    const { position, triangles } = this.shell;
    const p = position.array;
    // Сначала отсечение стен по сетке, затем — только близкие препятствия.
    // Применяем один и тот же луч без создания объектов на каждую вершину.
    const ray = new THREE.Ray();
    const hit = new THREE.Vector3();
    ray.origin.set(o.x, o.y, o.z);
    const range = o.range + SAMPLE_STEP * Math.SQRT2;
    const boxes = this.obstacles.filter((b) => b.distanceToPoint(ray.origin) < range);
    if (o.extraBox) boxes.push(blocker(o.extraBox));
    this.seen.fill(0);
    for (let i = 0; i < this.seen.length; i++) {
      ray.direction.fromArray(p, i * 3).sub(ray.origin);
      const d2 = ray.direction.lengthSq();
      if (d2 > range * range || !this.world.visible(o.x, o.z, p[i * 3], p[i * 3 + 2])) continue;
      ray.direction.normalize();
      this.seen[i] = 1;
      for (const b of boxes) {
        if (ray.intersectBox(b, hit) && hit.distanceToSquared(ray.origin) < d2) {
          this.seen[i] = 0;
          break;
        }
      }
    }
    // Только полностью открытые треугольники. На границе тени плавно гасим
    // волну со стороны света, чтобы избежать ступенек и засветки за углом.
    open.array.fill(1);
    let n = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
      if (!this.seen[a] || !this.seen[b] || !this.seen[c]) {
        open.array[a] = open.array[b] = open.array[c] = 0;
        continue;
      }
      index.array[n++] = a;
      index.array[n++] = b;
      index.array[n++] = c;
    }
    mesh.geometry.setDrawRange(0, n);
    open.needsUpdate = true;
    index.clearUpdateRanges();
    index.addUpdateRange(0, n);
    index.needsUpdate = true;
    uniforms.uOrigin.value.set(o.x, o.y, o.z);
    uniforms.uSpeed.value = o.waveSpeed;
    uniforms.uRange.value = o.range;
    uniforms.uEcho.value = o.kind;
    layer.start = o.time;
    layer.end = o.time + o.range / o.waveSpeed + AFTERGLOW;
  }

  setTime(t: number, reduced: boolean): void {
    this.reduced = reduced;
    for (const layer of this.layers) {
      layer.mesh.visible = !reduced && t >= layer.start && t < layer.end;
      layer.uniforms.uRadius.value = (t - layer.start) * layer.uniforms.uSpeed.value;
    }
  }

  clear(): void {
    for (const layer of this.layers) {
      layer.end = -Infinity;
      layer.mesh.visible = false;
    }
  }
}
