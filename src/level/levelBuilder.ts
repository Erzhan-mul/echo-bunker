/**
 * Строит Three.js-сцену уровня из данных карты: стены, пол, потолок, трубы,
 * дверь, щиток, пропы, надписи и свет. Логики здесь нет — только визуал.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import {
  concreteCeiling,
  concreteFloor,
  concreteWall,
  crateTexture,
  decalTexture,
  exitSignTexture,
  hazardStripes,
  metalPlate,
  rng,
} from '../render/textures';
import type { Face, LightDef } from './mapData';
import type { LevelWorld } from './world';

export interface FlickerLight {
  light: THREE.PointLight;
  base: number;
  flicker: boolean;
  seed: number;
  role?: LightDef['role'];
}

export interface LevelVisuals {
  root: THREE.Group;
  /** меши, с которыми работает depth-test точек импульса */
  lights: FlickerLight[];
  doorLeaf: THREE.Mesh;
  doorLamp: THREE.Mesh;
  exitSign: THREE.Mesh;
  panelLamp: THREE.Mesh;
  panelLever: THREE.Object3D;
  setPowered(on: boolean): void;
  update(time: number, reduced: boolean): void;
}

const H = CONFIG.world.wallHeight;

export function buildLevel(world: LevelWorld): LevelVisuals {
  const grid = world.grid;
  const s = grid.size;
  const root = new THREE.Group();
  root.name = 'level';

  // ---------- материалы ----------
  const wallTex = concreteWall();
  const floorTex = concreteFloor();
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex.map, bumpMap: wallTex.bump, bumpScale: 2.2, roughness: 0.95 });
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex.map, bumpMap: floorTex.bump, bumpScale: 1.5, roughness: 0.9 });
  const ceilMat = new THREE.MeshStandardMaterial({ map: concreteCeiling(), roughness: 1 });
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x3a3d3b, roughness: 0.55, metalness: 0.55 });
  const darkMetal = new THREE.MeshStandardMaterial({ map: metalPlate(3), roughness: 0.6, metalness: 0.5 });
  const doorMat = new THREE.MeshStandardMaterial({ map: metalPlate(9, [64, 72, 70]), roughness: 0.55, metalness: 0.6 });
  const crateMat = new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.85 });
  const lockerMat = new THREE.MeshStandardMaterial({ map: metalPlate(21, [58, 66, 70]), roughness: 0.6, metalness: 0.45 });
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardStripes(), roughness: 0.8 });

  // ---------- стены / пол / потолок одной геометрией ----------
  const wallPos: number[] = [];
  const wallNrm: number[] = [];
  const wallUv: number[] = [];
  const pushQuad = (
    pos: number[],
    nrm: number[],
    uv: number[],
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    n: THREE.Vector3,
    uvs: [number, number][],
  ) => {
    for (const [p, t] of [
      [a, uvs[0]],
      [b, uvs[1]],
      [c, uvs[2]],
      [a, uvs[0]],
      [c, uvs[2]],
      [d, uvs[3]],
    ] as const) {
      pos.push(p.x, p.y, p.z);
      nrm.push(n.x, n.y, n.z);
      uv.push(t[0], t[1]);
    }
  };
  const floorPos: number[] = [];
  const floorNrm: number[] = [];
  const floorUv: number[] = [];
  const ceilPos: number[] = [];
  const ceilNrm: number[] = [];
  const ceilUv: number[] = [];
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const T = 3; // метров на повтор текстуры стены
  for (let z = 0; z < grid.h; z++)
    for (let x = 0; x < grid.w; x++) {
      if (!grid.isFloor(x, z)) continue;
      const x0 = x * s;
      const x1 = x0 + s;
      const z0 = z * s;
      const z1 = z0 + s;
      pushQuad(floorPos, floorNrm, floorUv, V(x0, 0, z1), V(x1, 0, z1), V(x1, 0, z0), V(x0, 0, z0), V(0, 1, 0), [
        [x0 / 4, z1 / 4],
        [x1 / 4, z1 / 4],
        [x1 / 4, z0 / 4],
        [x0 / 4, z0 / 4],
      ]);
      pushQuad(ceilPos, ceilNrm, ceilUv, V(x0, H, z0), V(x1, H, z0), V(x1, H, z1), V(x0, H, z1), V(0, -1, 0), [
        [x0 / 4, z0 / 4],
        [x1 / 4, z0 / 4],
        [x1 / 4, z1 / 4],
        [x0 / 4, z1 / 4],
      ]);
      // грани стен вокруг клетки пола
      if (grid.isSolid(x, z - 1))
        pushQuad(wallPos, wallNrm, wallUv, V(x0, 0, z0), V(x1, 0, z0), V(x1, H, z0), V(x0, H, z0), V(0, 0, 1), [
          [x0 / T, 0],
          [x1 / T, 0],
          [x1 / T, H / T],
          [x0 / T, H / T],
        ]);
      if (grid.isSolid(x, z + 1))
        pushQuad(wallPos, wallNrm, wallUv, V(x1, 0, z1), V(x0, 0, z1), V(x0, H, z1), V(x1, H, z1), V(0, 0, -1), [
          [-x1 / T, 0],
          [-x0 / T, 0],
          [-x0 / T, H / T],
          [-x1 / T, H / T],
        ]);
      if (grid.isSolid(x - 1, z))
        pushQuad(wallPos, wallNrm, wallUv, V(x0, 0, z1), V(x0, 0, z0), V(x0, H, z0), V(x0, H, z1), V(1, 0, 0), [
          [-z1 / T, 0],
          [-z0 / T, 0],
          [-z0 / T, H / T],
          [-z1 / T, H / T],
        ]);
      if (grid.isSolid(x + 1, z))
        pushQuad(wallPos, wallNrm, wallUv, V(x1, 0, z0), V(x1, 0, z1), V(x1, H, z1), V(x1, H, z0), V(-1, 0, 0), [
          [z0 / T, 0],
          [z1 / T, 0],
          [z1 / T, H / T],
          [z0 / T, H / T],
        ]);
    }
  const mkGeo = (p: number[], n: number[], u: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    return g;
  };
  root.add(new THREE.Mesh(mkGeo(wallPos, wallNrm, wallUv), wallMat));
  root.add(new THREE.Mesh(mkGeo(floorPos, floorNrm, floorUv), floorMat));
  root.add(new THREE.Mesh(mkGeo(ceilPos, ceilNrm, ceilUv), ceilMat));

  // ---------- трубы ----------
  const faceInfo = (cell: { x: number; z: number }, face: Face) => grid.faceFrame(cell, face);
  for (const run of world.data.pipes) {
    const first = faceInfo(run.cells[0], run.face);
    const last = faceInfo(run.cells[run.cells.length - 1], run.face);
    const span = Math.hypot(last.x - first.x, last.z - first.z) || 1;
    const ux = (last.x - first.x) / span;
    const uz = (last.z - first.z) / span;
    const ax = first.x - ux * (s / 2);
    const az = first.z - uz * (s / 2);
    const bx = last.x + ux * (s / 2);
    const bz = last.z + uz * (s / 2);
    const len = Math.hypot(bx - ax, bz - az);
    for (let i = 0; i < run.count; i++) {
      const off = 0.12 + i * (run.radius * 2 + 0.05);
      const geo = new THREE.CylinderGeometry(run.radius, run.radius, len, 10);
      const m = new THREE.Mesh(geo, pipeMat);
      m.position.set((ax + bx) / 2 + first.nx * off, run.y - i * 0.04, (az + bz) / 2 + first.nz * off);
      m.rotation.z = Math.PI / 2;
      m.rotation.y = Math.atan2(-(bz - az), bx - ax);
      root.add(m);
      // хомуты
      for (let k = 0.5; k < len; k += 1.6) {
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, run.radius * 2.6, 0.06 + off), darkMetal);
        const t = k / len;
        clamp.position.set(ax + (bx - ax) * t + (first.nx * off) / 2, run.y - i * 0.04, az + (bz - az) * t + (first.nz * off) / 2);
        clamp.rotation.y = Math.atan2(-(bz - az), bx - ax);
        root.add(clamp);
      }
    }
  }
  // вертикальные трубы и распредкоробка на стене напротив старта (как ориентир развилки)
  {
    const f = faceInfo({ x: 7, z: 3 }, 'S');
    for (let i = 0; i < 3; i++) {
      const px = f.x + 0.55 + i * 0.13;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 10), pipeMat);
      m.position.set(px, 1.45, f.z + 0.14);
      root.add(m);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.22), darkMetal);
    box.position.set(f.x + 0.68, 0.85, f.z + 0.16);
    root.add(box);
  }

  // ---------- потолочные лампы в решётках ----------
  const cageMat = new THREE.MeshStandardMaterial({ color: 0x2b2d2c, roughness: 0.6, metalness: 0.6 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x7f8f88, emissiveIntensity: 0.5 });
  const deadBulbMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 });
  for (const c of world.data.ceilingLamps) {
    const cc = grid.cellCenter(c);
    const lit = world.data.lights.some((l) => l.cell.x === c.x && l.cell.z === c.z && l.role === 'lamp');
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.6), cageMat);
    base.position.y = -0.03;
    g.add(base);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.42), lit ? bulbMat : deadBulbMat);
    bulb.position.y = -0.1;
    g.add(bulb);
    for (let i = -2; i <= 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.5), cageMat);
      bar.position.set(i * 0.11, -0.12, 0);
      g.add(bar);
      const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.02), cageMat);
      bar2.position.set(0, -0.12, i * 0.11);
      g.add(bar2);
    }
    g.position.set(cc.x, H, cc.z);
    root.add(g);
  }

  // ---------- аварийная дверь ----------
  const df = faceInfo(world.data.door.cell, world.data.door.face);
  const doorYaw = Math.atan2(df.nx, df.nz);
  const doorGroup = new THREE.Group();
  doorGroup.position.set(df.x, 0, df.z);
  doorGroup.rotation.y = doorYaw;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.5, 0.1), darkMetal);
  frame.position.set(0, 1.25, 0.04);
  doorGroup.add(frame);
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.25, 0.08), doorMat);
  doorLeaf.position.set(0, 1.125, 0.1);
  doorGroup.add(doorLeaf);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.08), pipeMat);
  handle.position.set(0, 1.05, 0.08);
  doorLeaf.add(handle);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.01), hazardMat);
  stripe.position.set(0, -1.0, 0.045);
  doorLeaf.add(stripe);
  const exitSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.25, 0.08),
    new THREE.MeshStandardMaterial({ map: exitSignTexture(), emissive: 0xffffff, emissiveMap: exitSignTexture(), emissiveIntensity: 0.35 }),
  );
  exitSign.position.set(0, 2.65, 0.08);
  doorGroup.add(exitSign);
  const doorLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 1.2 }),
  );
  doorLamp.position.set(0.95, 1.35, 0.12);
  doorGroup.add(doorLamp);
  const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.06), darkMetal);
  keypad.position.set(0.95, 1.1, 0.1);
  doorGroup.add(keypad);
  root.add(doorGroup);

  // ---------- заклинивший люк за спиной игрока ----------
  {
    const hf = faceInfo(world.data.rubbleHatch.cell, world.data.rubbleHatch.face);
    const g = new THREE.Group();
    g.position.set(hf.x, 0, hf.z);
    g.rotation.y = Math.atan2(hf.nx, hf.nz);
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 0.12), doorMat);
    hatch.position.set(0, 1.05, 0.05);
    hatch.rotation.z = 0.06;
    g.add(hatch);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 16), pipeMat);
    wheel.position.set(0.05, 1.2, 0.14);
    g.add(wheel);
    root.add(g);
  }

  // ---------- щиток ----------
  const pf = faceInfo(world.data.panel.cell, world.data.panel.face);
  const panelGroup = new THREE.Group();
  panelGroup.position.set(pf.x, 0, pf.z);
  panelGroup.rotation.y = Math.atan2(pf.nx, pf.nz);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.95, 0.22), lockerMat);
  housing.position.set(0, 1.47, 0.11);
  panelGroup.add(housing);
  const panelLever = new THREE.Group();
  const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.05), pipeMat);
  leverArm.position.y = 0.16;
  panelLever.add(leverArm);
  const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshStandardMaterial({ color: 0x5a1a12, roughness: 0.5 }));
  leverKnob.position.y = 0.33;
  panelLever.add(leverKnob);
  panelLever.position.set(0.15, 1.35, 0.25);
  panelLever.rotation.x = 0.9; // опущен — выключено
  panelGroup.add(panelLever);
  const panelLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff3a1a, emissiveIntensity: 1.4 }),
  );
  panelLamp.position.set(-0.18, 1.75, 0.23);
  panelGroup.add(panelLamp);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8), pipeMat);
  cable.position.set(-0.2, 2.45, 0.08);
  panelGroup.add(cable);
  root.add(panelGroup);

  // ---------- пропы ----------
  const r = rng(808);
  for (const p of world.data.props) {
    let mesh: THREE.Object3D;
    if (p.kind === 'crate') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), crateMat);
      mesh.position.set(p.x, p.h / 2, p.z);
    } else if (p.kind === 'locker' || p.kind === 'cabinet') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), lockerMat);
      mesh.position.set(p.x, p.h / 2, p.z);
    } else if (p.kind === 'barrel') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, 14), darkMetal);
      mesh.position.set(p.x, p.h / 2, p.z);
    } else {
      // завал: груда бетонных обломков
      const g = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const sz = 0.2 + r() * 0.35;
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(sz, 0), wallMat);
        chunk.position.set((r() - 0.5) * p.w, sz * 0.6 + r() * 0.15, (r() - 0.5) * p.d);
        chunk.rotation.set(r() * 3, r() * 3, r() * 3);
        g.add(chunk);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 1.9), darkMetal);
      beam.position.set(0.1, 0.55, 0.1);
      beam.rotation.set(0.35, 0.3, 0.9);
      g.add(beam);
      g.position.set(p.x, 0, p.z);
      mesh = g;
    }
    if (p.rotY) mesh.rotation.y = p.rotY;
    root.add(mesh);
  }

  // ---------- надписи ----------
  world.data.decals.forEach((d, i) => {
    const f = faceInfo(d.cell, d.face);
    const { tex, aspect } = decalTexture(d.text, d.color, d.style, 300 + i);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      roughness: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(d.size * aspect, d.size * 1.35), mat);
    plane.position.set(f.x + f.nx * 0.012 + f.tx * d.offset, d.height, f.z + f.nz * 0.012 + f.tz * d.offset);
    plane.rotation.y = Math.atan2(f.nx, f.nz);
    root.add(plane);
  });

  // ---------- свет ----------
  const lights: FlickerLight[] = [];
  world.data.lights.forEach((l, i) => {
    const cc = grid.cellCenter(l.cell);
    const light = new THREE.PointLight(l.color, l.intensity, l.distance, 1.6);
    light.position.set(cc.x + l.dx, l.y, cc.z + l.dz);
    root.add(light);
    lights.push({ light, base: l.intensity, flicker: !!l.flicker, seed: i * 13.7, role: l.role });
  });

  const exitLight = lights.find((l) => l.role === 'exitSign');
  const panelLight = lights.find((l) => l.role === 'panel');
  const doorLampMat = doorLamp.material as THREE.MeshStandardMaterial;
  const panelLampMat = panelLamp.material as THREE.MeshStandardMaterial;
  const exitSignMat = exitSign.material as THREE.MeshStandardMaterial;
  let powered = false;

  return {
    root,
    lights,
    doorLeaf,
    doorLamp,
    exitSign,
    panelLamp,
    panelLever,
    setPowered(on: boolean) {
      powered = on;
      doorLampMat.emissive.setHex(on ? 0x3dff7a : 0xff2a1a);
      panelLampMat.emissive.setHex(on ? 0x3dff7a : 0xff3a1a);
      panelLever.rotation.x = on ? -0.9 : 0.9;
      exitSignMat.emissiveIntensity = on ? 1.1 : 0.35;
      if (exitLight) exitLight.base = on ? 3.4 : 1.6;
      if (panelLight) panelLight.light.color.setHex(on ? 0x3dd67a : 0xd2452c);
      doorLeaf.position.y = 1.125;
    },
    update(time: number, reduced: boolean) {
      for (const l of lights) {
        let k = 1;
        if (l.flicker) {
          // мягкое «гудение» лампы: медленные провалы, без стробоскопа
          const n = Math.sin(time * 1.7 + l.seed) * 0.5 + Math.sin(time * 4.3 + l.seed * 2) * 0.3 + Math.sin(time * 0.37 + l.seed) * 0.6;
          const dip = n > 0.95 ? (n - 0.95) * 1.3 : 0;
          k = 0.85 + Math.sin(time * 2.1 + l.seed) * 0.05 - (reduced ? dip * 0.3 : dip);
        }
        if (l.role === 'exitSign' && powered) k *= 0.85 + 0.15 * Math.sin(time * 2.0);
        l.light.intensity = Math.max(0, l.base * k);
      }
      if (powered) doorLampMat.emissiveIntensity = 1.0 + 0.6 * (0.5 + 0.5 * Math.sin(time * 3.0));
    },
  };
}
