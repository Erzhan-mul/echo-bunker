import * as THREE from 'three';
import { Tissue, type Point, type Tint } from './tissue';

type Side = -1 | 1;
const SIDES = [-1, 1] as const;
// Оттенки поверх тёмной карты кожи в линейном цветовом пространстве.
const BONE: Tint = [5.2, 6.4, 6.8];
const RIDGE: Tint = [2.3, 3.3, 3.7];
const NAIL: Tint = [5.9, 5.5, 4.6];
const VESSEL: Tint = [0.6, 0.45, 0.24];

export function ribCage(spine: THREE.Group, skin: THREE.Material, blood: THREE.Material): void {
  const body = new Tissue();
  const vessels = new Tissue();
  body.sweep([
    [0, -0.05, 0, 0], [0, 0.03, 0, 0.1, 0.073], [0, 0.16, 0.032, 0.069, 0.058],
    [0, 0.29, 0.045, 0.089, 0.08], [0, 0.43, 0.04, 0.148, 0.108],
    [0, 0.55, 0.034, 0.184, 0.128], [0, 0.65, 0.038, 0.182, 0.123],
    [0, 0.73, 0.054, 0.132, 0.11], [0, 0.802, 0.05, 0.06], [0, 0.82, 0.046, 0],
  ], 16);
  // Впадина вдоль грудины и отростки под рёбрами.
  vessels.sweep([
    [0, 0.255, -0.044, 0.001], [-0.006, 0.4, -0.068, 0.005],
    [0.004, 0.46, -0.078, 0.002], [0, 0.54, -0.096, 0.006],
    [-0.006, 0.601, -0.093, 0.003], [0.002, 0.638, -0.089, 0.005], [0, 0.72, -0.053, 0],
  ], 5, VESSEL);
  for (const s of SIDES) {
    for (let i = 0; i < 6; i++) {
      const skew = 0.008 * Math.sin(i * 6.86 + s * 18);
      const y = 0.34 + i * 0.052 + s * 0.005 + skew;
      const w = 0.135 + Math.sin(i * 0.46) * 0.065;
      const d = 0.08 + Math.sin(i * 0.45) * 0.052;
      const end = 0.02 + Math.max(0, 3 - i) * 0.011 + skew;
      body.sweep([
        [end * s, y - 0.034, 0.032 - d * 0.8, 0.004],
        [w * 0.43 * s, y - 0.055 + skew, 0.035 - d, 0.014],
        [w * 0.62 * s, y - 0.061 + skew, 0.035 - d * 0.95, 0.017],
        [w * 0.86 * s, y - 0.042, 0.035 - d * 0.69, 0.017],
        [w * 0.95 * s, y - 0.024, 0.026 - d * 0.31, 0.015],
        [w * s, y, 0.036, 0.015], [w * 0.85 * s, y + 0.038, 0.038 + d * 0.72, 0.013],
        [0.018 * s, y + 0.09, 0.04 + d, 0.009],
      ], 6, RIDGE);
      vessels.sweep([
        [0, y - 0.018, 0.032 - d, 0.003], [0.047 * s, y - 0.023 + skew, 0.036 - d, 0.0045],
        [w * 0.53 * s, y - 0.031, 0.037 - d, 0.002], [w * 0.86 * s, y - 0.019, 0.035 - d * 0.61, 0],
      ], 5, [0.26 + 13 * skew, 0.085, 0.045]);
    }
    body.sweep([
      [0.105 * s, 0.008, -0.028, 0.012], [0.058 * s, 0.158, -0.015, 0.018],
      [0.018 * s, 0.34, -0.053, 0.015], [0.021 * s, 0.54, -0.096, 0.013],
      [0.04 * s, 0.637, -0.092, 0.025], [0.145 * s, 0.695, -0.073, 0.028],
      [0.239 * s, 0.671, 0.02, 0.04],
    ], 7, RIDGE);
    // Ключица и крыло лопатки перекинуты через плечо.
    body.sweep([
      [0.04 * s, 0.754, 0.05, 0.05], [0.11 * s, 0.72, 0.06, 0.084],
      [0.2 * s, 0.686, 0.05, 0.075], [0.247 * s, 0.648, 0.028, 0.058],
    ], 9);
    body.sweep([
      [0.073 * s, 0.462, 0.132, 0.013], [0.109 * s, 0.6, 0.14, 0.06, 0.044],
      [0.154 * s, 0.71, 0.123, 0.059, 0.043], [0.218 * s, 0.822, 0.152, 0.012],
      [0.224 * s, 0.854, 0.189, 0],
    ], 8, RIDGE);
  }
  for (let i = 0; i < 11; i++) {
    const y = 0.11 + i * 0.066;
    const z = 0.082 + 0.077 * Math.sin(i * 0.218);
    const len = 0.056 + i * i * 0.00086;
    body.sweep([
      [0, y, z - 0.033, 0.022], [0, y, z + 0.02, 0.028],
      [0, y + len * 0.42, z + len * 0.69, 0.013],
      [0.005 * Math.sin(i), y + len, z + len, 0],
    ], 6, BONE);
  }
  body.attach(spine, skin);
  vessels.attach(spine, blood);
}

/** Две полые слуховые раковины со складками перепонки вдоль внутреннего среза. */
export function auricle(pod: THREE.Group, s: Side, skin: THREE.Material, blood: THREE.Material): void {
  const shell = new Tissue();
  const lining = new Tissue();
  const back: Point[][] = [];
  const front: Point[][] = [];
  // Кромка расходится вверх и уходит назад, будто верхушка свернулась в трубку.
  const section = (t: number) => {
    const flare = Math.sin(t * Math.PI) ** 0.72;
    const x = 0.003 + 0.006 * Math.sin(t * 6.2) + 0.077 * t ** 4;
    const y = t * (0.495 + s * 0.009);
    const z = -0.071 - 0.139 * flare + 0.171 * t ** 4;
    const w = 0.147 * flare * (0.73 + t * 0.53);
    const d = 0.27 * flare;
    return { x, y, z, w, d };
  };
  const edge: [number, number, number, number][] = [];
  const nerve: typeof edge = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const { x, y, z, w, d } = section(t);
    // Наружная поверхность — несколько продольных гребней.
    back.push([
      [x * s, y, z], [(x + 0.38 * w) * s, y, z + 0.11 * d],
      [(x + 0.59 * w) * s, y, z + 0.12 * d], [(x + 0.67 * w) * s, y, z + 0.22 * d],
      [(x + 0.94 * w) * s, y, z + 0.33 * d], [(x + w) * s, y, z + 0.61 * d],
      [(x + 0.79 * w) * s, y, z + 0.91 * d], [(x + 0.39 * w) * s, y, z + d],
      [(x - 0.03 * w) * s, y, z + 0.85 * d],
    ]);
    // Вогнутая поверхность внутри. При раскрытии сборка поворачивается целиком.
    front.push([
      [x * s, y, z], [(x + 0.15 * w) * s, y, z + 0.09 * d],
      [(x + 0.4 * w) * s, y, z + 0.39 * d], [(x + 0.35 * w) * s, y, z + 0.64 * d],
      [(x - 0.03 * w) * s, y, z + 0.85 * d],
    ]);
    edge.push([x * s, y, z, 0.004 + 0.06 * w]);
    nerve.push([(x + 0.26 * w) * s, y, z + d * 0.085, 0.033 * w]);
  }
  shell.surface(back, (_, col) => [2, 4, 7].includes(col) ? BONE : RIDGE);
  shell.sweep(edge, 6, BONE);
  lining.surface(front, (row, col) => {
    const k = [0.7, 0.33, 0.035, 0.012, 0.002][col] * (0.7 + Math.cos(row * 2.8) * 0.3);
    return [k, k * 0.11, k * 0.05];
  });
  lining.sweep(nerve, 5, [0.9, 0.73, 0.42]);
  // Поперечные дуги и тонкие загнутые реснички вдоль разреза.
  for (let i = 0; i < 13; i++) {
    const t = 0.13 + i * 0.058 + s * 0.007;
    const { x, y, z, w, d } = section(t);
    const len = 0.028 + 0.025 * Math.sin(i * 1.7 + s) ** 2;
    lining.sweep([
      [x * s, y, z, 0.004], [(x + 0.09 * w) * s, y + 0.01, z + 0.14 * d, 0.008],
      [(x + 0.28 * w) * s, y + 0.025, z + 0.4 * d, 0.006],
      [(x + 0.24 * w) * s, y + 0.048, z + 0.7 * d, 0.002],
    ], 5, [0.65 + 0.64 * Math.sin(i * 2.1) ** 2, 0.42, 0.26]);
    shell.sweep([
      [(x + 0.011) * s, y, z + 0.022, 0.005], [(x - 0.005) * s, y, z + 0.02, 0.007],
      [(x - 0.73 * len) * s, y - 0.009, z + 0.022, 0.003],
      [(x - len) * s, y - 0.018, z + 0.037, 0],
    ], 5, NAIL);
  }
  // Оборванные нити на нижней кромке движутся вместе с раковиной.
  for (let i = 0; i < 5; i++) {
    const { x, y, z, w, d } = section(0.085 + 0.038 * i);
    const h = 0.114 + 0.121 * Math.sin(i * 6.92 + s) ** 2;
    shell.sweep([
      [(x + 0.63 * w) * s, y, z + 0.24 * d, 0.007],
      [(x + 0.74 * w) * s, y - 0.063, z + 0.17 * d, 0.005],
      [(x + 0.69 * w) * s, y - 0.094, z + 0.15 * d, 0.003],
      [(x + 0.57 * w) * s, y - h, z + 0.23 * d, 0],
    ], 5, RIDGE);
  }
  shell.attach(pod, skin);
  lining.attach(pod, blood);
}

export function throat(neck: THREE.Group, head: THREE.Group, skin: THREE.Material, blood: THREE.Material): void {
  const tendon = new Tissue();
  tendon.sweep([
    [0, -0.055, 0.015, 0.105], [0, 0.068, 0.016, 0.084],
    [0, 0.15, -0.064, 0.065], [0, 0.181, -0.145, 0.09], [0, 0.185, -0.216, 0.04],
  ], 10);
  for (const s of SIDES) {
    tendon.sweep([
      [s * 0.135, -0.042, 0, 0.02], [s * 0.055, 0.065, -0.038, 0.02],
      [s * 0.062, 0.122, -0.101, 0.019], [s * 0.083, 0.124, -0.216, 0.025],
    ], 6, RIDGE);
  }
  tendon.attach(neck, skin);
  const cavity = new Tissue();
  cavity.sweep([
    [0, -0.024, -0.054, 0], [0, 0.058, -0.066, 0.068], [0, 0.172, -0.042, 0.105],
    [0, 0.264, -0.031, 0.097], [0, 0.33, -0.02, 0.048], [0, 0.349, -0.02, 0],
  ], 12);
  // Изломанная голосовая щель. Свет пробивается из складок, оставляя середину чёрной.
  const larynx = new Tissue();
  for (const s of SIDES) {
    const folds: Point[][] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const y = 0.053 + 0.272 * t;
      const r = Math.sin(t * Math.PI) ** 0.71;
      const width = s * r * (0.016 + 0.005 * Math.cos(14 * t + s * 0.5));
      const z = -0.11 - 0.055 * r + 0.015 * t;
      const offset = 0.005 * Math.sin(7 * t) + 0.003 * Math.sin(i * 2.91);
      const cut = 0.008 * Math.sin(i * 4.04 + s * 0.6);
      folds.push([
        [offset, y, z + 0.005], [offset + width, y, z], [offset + width * 1.28, y, z - 0.003],
        [offset + width * 1.82, y, z - 0.01], [offset + width * 2.31, y, z + cut],
        [offset + (0.058 + cut) * r * s, y, z - cut - 0.001],
        [offset + 0.09 * r * s, y, z + 0.048],
      ]);
      if (i % 2 || i < 3 || i > 23) continue;
      cavity.sweep([
        [offset + 0.077 * r * s, y, z + 0.032, 0.011],
        [offset + 0.054 * r * s, y - 0.008, z - 0.002, 0.008],
        [offset + width * 1.6, y + cut, z - 0.018, 0.004],
        [offset + width * 0.57, y + 0.02 + cut, z - 0.012, 0],
      ], 5, NAIL);
    }
    larynx.surface(folds, (row, col) => {
      const light = Math.sin(row / 26 * Math.PI) * (0.8 + 0.2 * Math.sin(row * 1.52 + s));
      const k = [0.003, 0.06, 4.8, 2.9, 0.27, 0.9, 0.015][col] * light;
      return [k, col === 2 ? k * 3.6 : k * 0.44, k * 0.43];
    });
  }
  cavity.attach(head, skin);
  larynx.attach(head, blood);
}

export function limb(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const joint = new THREE.Group();
  joint.position.set(x, y, z);
  parent.add(joint);
  return joint;
}

export function buildArm(spine: THREE.Group, s: Side, skin: THREE.Material) {
  const shoulder = limb(spine, 0.248 * s, 0.654, 0.029);
  const biceps = new Tissue();
  biceps.sweep([
    [0, 0.086, 0.01, 0], [0, 0.043, 0, 0.068], [0, -0.02, 0, 0.083],
    [0, -0.092, 0, 0.06], [-0.008 * s, -0.219, -0.011, 0.052, 0.066],
    [0, -0.39, 0, 0.036], [0, -0.505, 0, 0.031], [0, -0.534, 0, 0.038],
  ], 9);
  biceps.sweep([
    [0.016 * s, 0.084, 0.004, 0], [0.072 * s, -0.011, 0, 0.027],
    [0.046 * s, -0.179, 0.006, 0.017], [0.031 * s, -0.34, 0.029, 0.011],
    [0.028 * s, -0.518, 0.003, 0.008],
  ], 6, RIDGE);
  biceps.attach(shoulder, skin);
  const elbow = limb(shoulder, 0, -0.535, 0);
  const forearm = new Tissue();
  forearm.sweep([
    [0, 0.049, 0, 0.012], [0, 0, 0.008, 0.049, 0.058], [0, -0.111, -0.009, 0.046, 0.064],
    [0, -0.195, -0.008, 0.042, 0.058], [0, -0.359, -0.019, 0.026, 0.039],
    [0, -0.526, 0, 0.025], [0, -0.564, 0, 0.029],
  ], 8);
  forearm.sweep([
    [0.003 * s, 0.094, 0.13, 0], [0.008 * s, 0.054, 0.083, 0.021],
    [0.015 * s, -0.011, 0.042, 0.036], [0.03 * s, -0.193, 0.024, 0.021],
    [0.012 * s, -0.436, 0.012, 0.009], [0.021 * s, -0.558, 0, 0.01],
  ], 6, RIDGE);
  forearm.attach(elbow, skin);
  const wrist = limb(elbow, 0, -0.56, 0);
  const palm = new Tissue();
  palm.sweep([
    [0, 0.028, 0, 0.015], [0, -0.005, 0, 0.036, 0.03], [0, -0.084, 0, 0.064, 0.024],
    [0, -0.13, 0.005, 0.062, 0.021], [0, -0.144, 0, 0.012],
  ], 9);
  const fingers: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.035 * s;
    const len = [0.173, 0.219, 0.235, 0.179][i];
    palm.sweep([[0, 0, 0.018, 0.007], [x, -0.105, 0.018, 0.011], [x, -0.12, 0, 0.013]], 5, RIDGE);
    const finger = limb(wrist, x, i === 0 ? -0.084 : -0.122, 0);
    const claw = new Tissue();
    claw.sweep([
      [0, 0.014, 0, 0.014], [0, -len * 0.32, 0.019, 0.01],
      [0, -len * 0.43, 0.019, 0.014], [0, -len * 0.74, 0, 0.009],
      [0, -len * 0.81, -0.006, 0.011], [0, -len, -0.04, 0.007],
    ], 6, RIDGE);
    claw.sweep([
      [0, -len * 0.84, -0.012, 0.01], [0, -len, -0.039, 0.008],
      [0, -len - 0.015, -0.073, 0.004], [-0.014 * s, -len - 0.012, -0.115, 0],
    ], 5, NAIL);
    claw.attach(finger, skin);
    fingers.push(finger);
  }
  palm.attach(wrist, skin);
  return { shoulder, elbow, wrist, fingers, side: s };
}

export const LEG_SEGMENT = 0.565;
export const ANKLE_HEIGHT = 0.115;

export function buildLeg(hips: THREE.Group, s: Side, skin: THREE.Material) {
  const hip = limb(hips, s * 0.089, -0.02, 0);
  hip.rotation.order = 'ZXY';
  const thigh = new Tissue();
  thigh.sweep([
    [0, 0.081, 0.01, 0.018], [0, 0.006, 0, 0.079, 0.089], [0, -0.112, -0.021, 0.069, 0.098],
    [0, -0.219, -0.025, 0.056, 0.073], [0, -0.386, 0, 0.046],
    [0, -0.54, 0, 0.039], [0, -LEG_SEGMENT, 0, 0.046],
  ], 8);
  thigh.sweep([
    [0.066 * s, -0.023, 0, 0.02], [0.063 * s, -0.167, 0.009, 0.023],
    [0.023 * s, -0.341, -0.027, 0.013], [0.032 * s, -LEG_SEGMENT, -0.006, 0.014],
  ], 6, RIDGE);
  thigh.attach(hip, skin);
  const knee = limb(hip, 0, -LEG_SEGMENT, 0);
  const calf = new Tissue();
  calf.sweep([
    [0, 0.048, 0, 0.021], [0, 0.012, 0.012, 0.049, 0.064], [0, -0.107, 0, 0.047],
    [0, -0.217, -0.012, 0.032, 0.048], [0, -0.365, -0.024, 0.022, 0.032],
    [0, -0.525, -0.004, 0.027], [0, -LEG_SEGMENT, 0, 0.031],
  ], 8);
  calf.sweep([
    [0, 0.085, 0.095, 0], [0.006 * s, 0.009, 0.049, 0.033], [0.032 * s, -0.128, 0.02, 0.021],
    [0.019 * s, -0.36, -0.009, 0.009], [0, -LEG_SEGMENT, 0.018, 0.017],
  ], 6, RIDGE);
  calf.attach(knee, skin);
  const ankle = limb(knee, 0, -LEG_SEGMENT, 0);
  ankle.rotation.order = 'XZY';
  const foot = new Tissue();
  foot.sweep([
    [0, 0.041, 0, 0], [0, 0.008, 0.01, 0.04], [0, -0.036, -0.012, 0.038],
    [0, -0.07, -0.097, 0.054, 0.037], [0, -0.079, -0.143, 0.039, 0.026],
  ], 8);
  for (let i = -1; i <= 1; i++) {
    foot.sweep([
      [i * 0.026, -0.07, -0.112, 0.021], [i * 0.049, -0.08, -0.17, 0.02],
      [i * 0.07, -0.093, -0.22, 0.012], [i * 0.079, -ANKLE_HEIGHT, -0.28 + 0.033 * Math.abs(i), 0],
    ], 6, NAIL);
  }
  foot.attach(ankle, skin);
  return { hip, knee, ankle, side: s };
}
