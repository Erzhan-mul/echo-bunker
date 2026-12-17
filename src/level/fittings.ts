import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lightFalloff } from '../render/atmosphere';
import { rng } from '../render/textures';
import type { LevelWorld } from './world';

type XYZ = [number, number, number];

/** Детали инфраструктуры. Статические детали одного материала собираются в общий буфер. */
export function bunkerFittings(world: LevelWorld) {
  const group = new THREE.Group();
  const rand = rng(413);
  const parts: THREE.BufferGeometry[] = [];
  const metal = 0x535853, bolts = 0x848076, iron = 0x252729, rust = 0x824334;
  const add = (geo: THREE.BufferGeometry, tint: number, at: XYZ, rotation: XYZ = [0, 0, 0]) => {
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    geo.translate(...at);
    const col = new THREE.Color(tint).multiplyScalar(0.78 + rand() * 0.38);
    const n = geo.attributes.position.count;
    const data = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(data, 3 * i);
    geo.setAttribute('color', new THREE.BufferAttribute(data, 3));
    parts.push(geo);
  };
  const box = (at: XYZ, size: XYZ, tint = iron, rot?: XYZ) =>
    add(new THREE.BoxGeometry(...size), tint, at, rot);
  const pipe = (at: XYZ, radius: number, length: number, tint: number, rot: XYZ) =>
    add(new THREE.CylinderGeometry(radius, radius, length, 12), tint, at, rot);
  const cable = (path: XYZ[], radius = .014, tint = 0x1d1a18) => {
    const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(curve, 20, radius, 6), tint, [0, 0, 0]);
  };
  const valve = (x: number, y: number, z: number, yaw: number) => {
    add(new THREE.TorusGeometry(.18, .022, 8, 30), 0xac3925, [x, y, z], [0, yaw, 0]);
    for (let k = 0; k < 3; k++) box([x, y, z], [.35, .02, .026], rust, [0, yaw, k * Math.PI / 3]);
    pipe([x, y, z], .043, .12, metal, [Math.PI / 2, 0, yaw]);
  };

  // Два прохода, рёбра крепи, лотки кабелей под потолком, плинтус и дренаж.
  for (const [from, to, z] of [[4, 40, 9], [24, 46, 3]]) {
    for (let x = from + 2; x < to; x += 4) {
      box([x, 2.88, z], [.16, .21, 2], metal);
      box([x, 2.75, z], [.23, .045, 2], iron);
      for (const side of [-1, 1]) {
        // Не перекрываем боковые ниши и повороты.
        if (![x - .1, x + .1].every(px => world.grid.isSolid(Math.floor(px / 2), Math.floor(z / 2) + side))) continue;
        const edge = z + side * .95;
        box([x, 1.34, edge], [.17, 2.68, .10], metal);
        box([x, 1.29, edge - side * .052], [.087, 2.58, .03], iron);
        for (const y of [.13, 2.47]) {
          box([x, y, edge - side * .02], [.26, .26, .14], metal);
          for (const d of [-.08, .08]) box([x + d, y, edge - side * .096], [.025, .025, .017], bolts);
        }
      }
      if (x < to - 3 && x > from + 3) {
        const drop = .25 + rand() * .66;
        for (let i = 0; i < 3; i++) {
          const d = z + .64 - i * .081;
          cable([[x, 2.8, d], [x + 1.3, 2.7 - drop + i * .09, d - .13], [x + 3, 2.61 - drop * .46, d + .05], [x + 4, 2.79, d]], .014 + i * .004, i === 2 ? rust : iron);
        }
      }
    }
    for (const d of [.36, .53, .72]) {
      pipe([(from + to) / 2, 2.83, z - d], .065, to - from, d === .53 ? rust : metal, [0, 0, Math.PI / 2]);
    }
    for (let x = from + 1; x < to; x += 2) {
      for (const side of [-1, 1]) {
        if (!world.grid.isSolid(Math.floor(x / 2), Math.floor(z / 2) + side)) continue;
        box([x, .092, z + side * .97], [2, .184, .06], metal);
        box([x, .185, z + side * .963], [2, .012, .074], iron);
      }
      if (x % 6 === 1) {
        box([x, .007, z + .6], [1.42, .014, .27], 0x101213);
        for (let i = -11; i <= 11; i++) box([x + i * .059, .018, z + .6], [.029, .018, .26], metal);
      }
    }
  }
  // Портал стартовой ниши. Потолочные провода проходят за трубами.
  for (const x of [14.055, 15.945]) {
    box([x, 1.41, 10.16], [.11, 2.82, .26], metal);
    box([x, 1.26, 10.285], [.125, 2.52, .042], iron);
    box([x, .15, 10.16], [.18, .30, .35], metal);
  }
  box([15, 2.81, 10.16], [2, .34, .28], iron);
  for (let i = 0; i < 3; i++) {
    const z = 10.52 + .265 * i;
    pipe([14.11, 1.5, z], .076, 3, i === 1 ? rust : metal, [0, 0, 0]);
    for (const y of [.25, .78, 2.27]) pipe([14.11, y, z], .093, .089, bolts, [0, 0, 0]);
    cable([[14.23, 2.92, z], [14.61, 2.6 - i * .086, z], [15.68, 2.78 - i * .07, z + .26], [16, 2.95, z + .28]], .021);
  }
  valve(14.26, 1.28, 10.79, Math.PI / 2);
  valve(15.71, 1.55, 8.245, 0);
  // Силовой щит с тумблерами и шинами.
  for (let i = 0; i < 4; i++) {
    const z = 8.8 + .135 * i;
    pipe([47.86, .52, z], .036, 1.04, i === 0 ? rust : iron, [0, 0, 0]);
    cable([[47.86, 1.94, z], [47.87, 2.03, z], [47.88, 2.1, 9.68 + i * .073], [47.88, 3, 9.68 + i * .073]], .026, metal);
    box([47.755, 1.12, z], [.06, .072, .103], iron);
    box([47.717, 1.12, z], [.018, .044, .06], i === 1 ? rust : bolts);
  }
  box([47.77, 1.44, 8.83], [.055, .49, .22], iron);
  for (let i = 0; i < 5; i++) box([47.727, 1.29 + .065 * i, 8.83], [.039, .018, .14], bolts);
  // Шкафы и обручи бочки.
  for (const p of world.data.props) {
    if (p.kind === 'barrel') {
      for (const y of [.04, .29, .62, .87]) pipe([p.x, y, p.z], .313, .036, bolts, [0, 0, 0]);
    }
    if (p.kind === 'locker' || p.kind === 'cabinet') {
      for (let k = 0; k < 7; k++) box([p.x, p.h - .19 - k * .056, p.z + p.d / 2], [.4, .024, .043], iron);
      box([p.x - .18, .99, p.z + p.d / 2], [.032, .23, .082], bolts);
    }
  }
  // Осыпавшийся бетон у стыка пола и стен. Плоские осколки не меняют коллизии.
  for (let i = 0; i < 215; i++) {
    const x = 5 + rand() * 34;
    const side = rand() > .5 ? 1 : -1;
    const z = 9 + side * (.89 - .6 * rand() ** 3);
    const s = .012 + .09 * rand() ** 3;
    box([x, .006, z], [s, s * .33, s * .65], rand() > .55 ? bolts : metal, [rand() * .2, rand() * 6, rand() * .15]);
  }
  const packed = mergeGeometries(parts);
  const mesh = new THREE.Mesh(packed, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .38, roughness: .46 }));
  group.add(mesh);

  // Контактные тени под предметами не требуют карт теней для каждой лампы.
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x010303, map: lightFalloff(true), transparent: true, opacity: .94, depthWrite: false,
  });
  for (const p of world.data.props) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(p.w * 2.8, p.d * 2.8), shadow);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(p.x, .008, p.z);
    group.add(plane);
  }
  return group;
}
