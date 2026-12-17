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
import type { Face } from './mapData';
import { wetFloor } from '../render/atmosphere';
import { bunkerFittings } from './fittings';
import { circuit } from './lighting';
import { Cell } from './grid';
import { stairwell } from './stairwell';
import type { LevelWorld } from './world';

export interface LevelVisuals {
  root: THREE.Group;
  doorLeaf: THREE.Mesh;
  doorLamp: THREE.Mesh;
  exitSign: THREE.Mesh;
  panelLamp: THREE.Mesh;
  panelLever: THREE.Object3D;
  setPowered(on: boolean, time?: number): void;
  wake(time: number): void;
  update(time: number, reduced: boolean, threat?: number, title?: boolean): void;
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
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex.map, bumpMap: wallTex.bump, bumpScale: .014, roughness: .69 });
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex.map, bumpMap: floorTex.bump, bumpScale: .016, roughness: .96, roughnessMap: floorTex.wet });
  const ceilMat = new THREE.MeshStandardMaterial({ map: concreteCeiling(), roughness: 1 });
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x717270, roughness: .42, metalness: .43 });
  const darkMetal = new THREE.MeshStandardMaterial({ map: metalPlate(3), roughness: 0.6, metalness: 0.5 });
  const doorMat = new THREE.MeshStandardMaterial({ map: metalPlate(9, [64, 72, 70]), roughness: 0.55, metalness: 0.6 });
  const crateMat = new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.85 });
  const lockerMat = new THREE.MeshStandardMaterial({ map: metalPlate(21, [58, 66, 70]), roughness: 0.6, metalness: 0.45 });
  const hazardMap = hazardStripes();
  hazardMap.repeat.x = 4;
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardMap, roughness: 0.8 });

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
      if (grid.isSolid(x - 1, z) && grid.get(x - 1, z) !== Cell.Door)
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
  const floor = mkGeo(floorPos, floorNrm, floorUv);
  const water = wetFloor(floor, floorTex.wet);
  root.add(new THREE.Mesh(floor, floorMat), water, bunkerFittings(world));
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

  const lighting = circuit(world, root);

  // ---------- аварийная дверь ----------
  const df = faceInfo(world.data.door.cell, world.data.door.face);
  const doorYaw = Math.atan2(df.nx, df.nz);
  const doorGroup = new THREE.Group();
  doorGroup.position.set(df.x, 0, df.z);
  doorGroup.rotation.y = doorYaw;
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(.36, H, .20), darkMetal);
    post.position.set(side * .82, H / 2, -.046);
    doorGroup.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.32, .8, .2), darkMetal);
  lintel.position.set(0, H - .4, -.046);
  doorGroup.add(lintel);
  const opening = stairwell(floorTex.map, pipeMat);
  doorGroup.add(opening);
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.25, 0.08), doorMat);
  doorLeaf.position.set(0, 1.125, 0.1);
  doorGroup.add(doorLeaf);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.08), pipeMat);
  handle.position.set(0, 1.05, 0.08);
  doorLeaf.add(handle);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.01), hazardMat);
  stripe.position.set(0, -1.0, 0.045);
  doorLeaf.add(stripe);
  for (const side of [-1, 1]) {
    const track = new THREE.Mesh(new THREE.BoxGeometry(.108, 2.38, .13), pipeMat);
    track.position.set(.71 * side, 1.19, .132);
    doorGroup.add(track);
    for (const h of [-.68, .14, .89]) {
      const bolt = new THREE.Mesh(new THREE.BoxGeometry(.19, .091, .052), darkMetal);
      bolt.position.set(side * .535, h, .066);
      doorLeaf.add(bolt);
    }
  }
  for (let i = -3; i <= 3; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(.57, .021, .03), pipeMat);
    slot.position.set(0, .45 + i * .052, .05);
    doorLeaf.add(slot);
  }
  const signBox = new THREE.Mesh(new THREE.BoxGeometry(.78, .29, .14), darkMetal);
  signBox.position.set(0, 2.65, .15);
  doorGroup.add(signBox);
  const signTexture = exitSignTexture();
  const exitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(.74, .26),
    new THREE.MeshStandardMaterial({ map: signTexture, emissive: 0xffffff, emissiveMap: signTexture, emissiveIntensity: 1.1 }),
  );
  exitSign.position.set(0, 2.65, .222);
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
  const band = new THREE.Mesh(new THREE.BoxGeometry(.7, .066, .014), hazardMat);
  band.position.set(0, 1.88, .229);
  panelGroup.add(band);
  const panelLever = new THREE.Group();
  const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.05), pipeMat);
  leverArm.position.y = 0.16;
  panelLever.add(leverArm);
  const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshStandardMaterial({ color: 0x5a1a12, roughness: 0.5 }));
  leverKnob.position.y = 0.33;
  panelLever.add(leverKnob);
  panelLever.position.set(0.15, 1.35, 0.25);
  panelLever.rotation.x = 2.3; // опущен — выключено
  panelGroup.add(panelLever);
  const panelLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff3a1a, emissiveIntensity: 1.4 }),
  );
  panelLamp.position.set(-0.18, 1.75, 0.23);
  panelGroup.add(panelLamp);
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
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: d.style === 'scratch' ? .017 : .076,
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

  const doorLampMat = doorLamp.material as THREE.MeshStandardMaterial;
  const panelLampMat = panelLamp.material as THREE.MeshStandardMaterial;
  const exitSignMat = exitSign.material as THREE.MeshStandardMaterial;
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.material.transparent) return;
    node.receiveShadow = true;
    // Пол и стены закрыты со стороны источника. Тени дают только детали и пропы.
    node.castShadow = ![wallMat, floorMat, ceilMat].includes(node.material);
  });
  let poweredAt = Infinity;
  return {
    root, doorLeaf, doorLamp, exitSign, panelLamp, panelLever, wake: lighting.wake,
    setPowered(on, time = 0) {
      poweredAt = on ? time : Infinity;
      lighting.setPowered(poweredAt);
      panelLampMat.emissive.setHex(on ? 0x3dff7a : 0xff3a1a);
      doorLeaf.position.y = 1.125;
    },
    update(time, reduced, threat = 0, title = false) {
      opening.visible = doorLeaf.position.y > 1.125;
      const age = time - poweredAt;
      const on = age >= 0;
      const ready = age >= 2.9 || (reduced && on);
      doorLampMat.emissive.setHex(ready ? 0x3dff7a : 0xff2a1a);
      doorLampMat.emissiveIntensity = ready && !reduced ? 1.5 + .35 * Math.sin(time * 3) : 1.2;
      exitSignMat.emissiveIntensity = ready ? 2.4 : 1.1;
      panelLever.rotation.x = 2.3 - 1.8 * (reduced ? Number(on) : THREE.MathUtils.smoothstep(age, 0, .32));
      water.visible = !reduced;
      lighting.update(time, reduced, threat, title);
    },
  };
}
