import * as THREE from 'three';
import type { Face } from '../level/mapData';
import type { LevelWorld } from '../level/world';
import { rng } from '../render/textures';
import type { ScanEmitOptions } from './scanSystem';

// Тусклые отпечатки и последние слова видны в отражённом импульсе.
// Плоскости не выходят за границы граней. Звук проходит ту же проверку, что и точки.
const marks: [number, number, Face, number, number, number, string][] = [
  [8, 5, 'W', .58, 1.46, .46, ''],
  [6, 5, 'S', -.14, 1.47, 1.48, 'НАС БЫЛО СЕМЕРО'],
  [8, 5, 'S', .09, 1.62, 1.41, 'Я СЛЫШУ ИХ ДО СИХ ПОР'],
  [9, 5, 'N', .44, 1.57, .79, ''],
  [11, 5, 'N', -.11, 1.71, 1.61, 'НЕ ОТВЕЧАЙ'],
  [14, 0, 'S', .2, 1.55, 1.32, 'ОН УЖЕ ЗДЕСЬ'],
  [18, 3, 'S', .2, 1.54, .63, ''],
  [24, 3, 'W', -.1, 1.69, 1.48, 'ВЫШЕЛ ТОЛЬКО ОДИН'],
];

function imprint(message: string, seed: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const r = rng(seed);
  ctx.fillStyle = '#fff';
  if (message) {
    ctx.translate(252, 134);
    ctx.rotate(-.075);
    ctx.textAlign = 'center';
    ctx.font = 'bold 46px "Segoe Print", cursive';
    ctx.fillText(message, 0, 0, 480);
    for (let i = 0; i < 14; i++) {
      ctx.globalAlpha = .25 + r() * .32;
      ctx.fillRect(-151 + r() * 92, 20 + r() * 7, 71 + r() * 170, r() * 2);
    }
    ctx.resetTransform();
  } else {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(254 + side * 99, 119 + side * 25);
      ctx.scale(side, 1);
      ctx.rotate(.28);
      for (const [x, y, w, h, a] of [
        [3, 1, 29, 20, 0], [16, 19, 12, 18, .21], [-9, 15, 18, 23, -.31],
        [-38, 1, 9, 20, -.89], [-20, -34, 7, 24, -.15], [-2, -42, 7, 30, -.05],
        [14, -37, 6, 26, .11], [29, -24, 5, 20, .31],
      ]) {
        ctx.globalAlpha = .91;
        ctx.beginPath();
        ctx.ellipse(x, y, w, h, a, 0, Math.PI * 2);
        ctx.fill();
        for (let i = 0; i < w * 1.3; i++) {
          ctx.globalAlpha = r() * .45;
          ctx.fillRect(x + (r() * 2 - 1) * w, y, r() * 2, 13 + r() ** 2 * 80);
        }
      }
      ctx.restore();
    }
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 10500; i++) {
    ctx.globalAlpha = r();
    ctx.fillRect(r() * c.width, r() * c.height, 1 + r() * 3, 1 + r() * 5);
  }
  return new THREE.CanvasTexture(c);
}

export class Traces {
  private readonly items;
  private readonly ray = new THREE.Vector3();

  constructor(private readonly world: LevelWorld, group: THREE.Group) {
    this.items = marks.map(([x, z, face, offset, height, width, text], i) => {
      const f = world.grid.faceFrame({ x, z }, face);
      const material = new THREE.MeshBasicMaterial({
        map: imprint(text, 730 + i), color: 0x8fe9ff, blending: THREE.AdditiveBlending,
        transparent: true, depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 2), material);
      mesh.name = 'echo-trace';
      mesh.position.set(f.x + f.tx * offset + f.nx * .014, height, f.z + f.tz * offset + f.nz * .014);
      mesh.rotation.y = Math.atan2(f.nx, f.nz);
      mesh.renderOrder = 8;
      mesh.visible = false;
      group.add(mesh);
      return { mesh, at: -Infinity, strength: 0, f, width };
    });
  }

  emit(o: ScanEmitOptions) {
    for (const mark of this.items) {
      const { x, y, z } = mark.mesh.position;
      const d = Math.hypot(x - o.x, y - o.y, z - o.z);
      if (d > Math.min(o.range, 8)) continue;
      // В углах и за ящиками не показываем даже обрывок невидимой надписи.
      const { tx, tz } = mark.f;
      const visible = [-.5, 0, .5].every(u => [-.25, .25].every(v => {
        const ray = this.ray.set(x - o.x + u * mark.width * tx, y - o.y + v * mark.width, z - o.z + u * mark.width * tz);
        const distance = ray.length();
        ray.normalize();
        return !this.world.raycast(o.x, o.y, o.z, ray.x, ray.y, ray.z, distance, o.extraBox);
      }));
      if (!visible) continue;
      mark.at = o.time + d / o.waveSpeed;
      mark.strength = .94 - d * .047;
    }
  }

  setTime(t: number, reduced: boolean) {
    for (const { mesh, at, strength } of this.items) {
      const age = t - at;
      mesh.visible = age >= 0 && age < 2.02;
      if (!mesh.visible) continue;
      mesh.material.opacity = strength * THREE.MathUtils.smoothstep(age, 0, reduced ? .38 : .11)
        * (1 - THREE.MathUtils.smoothstep(age, .89, 2.02));
    }
  }

  clear() {
    for (const mark of this.items) {
      mark.at = -Infinity;
      mark.mesh.visible = false;
    }
  }
}
