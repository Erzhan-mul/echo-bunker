import * as THREE from 'three';
import { halo, lightFalloff, suspendedDust } from '../render/atmosphere';
import type { LevelWorld } from './world';

/** Корпус, ореол и отражение лампы должны загораться и гаснуть одновременно. */
export function circuit(world: LevelWorld, root: THREE.Group) {
  const { grid, data, wallHeight: h } = world;
  const glow = lightFalloff(), mist = lightFalloff(true);
  const frame = new THREE.MeshStandardMaterial({color: 0x38352d, roughness: .5, metalness: .34});
  const indicators = data.lights.map((def, i) => {
    const { x, z } = grid.cellCenter(def.cell);
    const light = def.castsShadow
      ? new THREE.SpotLight(def.color, def.intensity, def.distance, 1.39, .27, 1.67)
      : new THREE.PointLight(def.color, def.intensity, def.distance, 1.67);
    if (light instanceof THREE.SpotLight) {
      light.target.position.set(x, 0, z);
      root.add(light.target);
      light.castShadow = true;
      light.shadow.mapSize.set(768, 768);
      light.shadow.bias = -.00035;
      light.shadow.normalBias = .013;
      light.shadow.radius = 2.3;
      light.shadow.camera.near = .08;
    }
    light.position.set(x + def.dx, def.y, z + def.dz);
    const ceiling = def.role === 'lamp' || def.role === 'alarm';
    const lamp = new THREE.MeshStandardMaterial({color: 0x151619, emissive: def.color});
    const ox = ceiling ? x : def.role === 'panel' ? x + .73 : x - .74;
    const oy = ceiling ? h - .22 : def.role === 'panel' ? 1.75 : 2.65;
    const oz = ceiling ? z : def.role === 'panel' ? z - .18 : z;
    const bloom = halo(glow, def.color, ceiling ? 3.9 : 1.5, ceiling ? 2.1 : 1.5, ox, oy, oz);
    const haze = halo(mist, def.color, 3.5, 5.7, light.position.x, def.y - .58, light.position.z);
    root.add(light, bloom, haze);
    return { def, light, lamp, bloom, haze, seed: i * 13.7 };
  });

  for (const cell of data.ceilingLamps) {
    const { x, z } = grid.cellCenter(cell);
    const fixture = indicators.find(l => l.def.cell.x === cell.x && l.def.cell.z === cell.z);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.13, .09, .34), frame);
    housing.position.set(x, h - .055, z);
    root.add(housing);
    for (const dz of [-.068, .068]) {
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, 1.02, 10), fixture?.lamp ?? frame);
      bulb.rotation.z = Math.PI / 2;
      bulb.position.set(x, h - .128, z + dz);
      root.add(bulb);
    }
    for (let k = -3; k <= 3; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.017, .021, .34), frame);
      bar.position.set(x + k * .18, h - .19, z);
      root.add(bar);
    }
  }
  // Последовательное включение эвакуационной линии от щитовой к двери.
  const guides: { material: THREE.MeshBasicMaterial; shine: THREE.Sprite; delay: number }[] = [];
  const route = [
    [43, 6], [39, 8], [35, 8], [31, 8], [27, 8], [23, 8], [19, 8], [15, 8], [11, 8], [7, 8],
    [45, 2], [41, 2], [37, 2], [33, 2], [29, 2], [25, 2],
  ];
  for (const [x, wall] of route) {
    const material = new THREE.MeshBasicMaterial({ color: 0, toneMapped: false });
    const z = wall + .02;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(.69, .044, .035), material);
    strip.position.set(x, .28, z);
    const shine = halo(glow, 0x51fdaf, 2.1, .72, x, .28, z + .05);
    root.add(strip, shine);
    guides.push({ material, shine, delay: (47 - x) / 14 });
  }
  const dust = suspendedDust(world, indicators.map(i => i.light.position));
  root.add(dust);
  const green = new THREE.Color(0x66f7ae);
  const off = new THREE.Color(0x101918);
  let poweredAt = Infinity;
  let awakeAt = Infinity;
  const wakeX = grid.cellCenter(data.creatureStart.cell).x;
  return {
    wake(time: number) {
      awakeAt = time;
    },
    setPowered(time: number) {
      poweredAt = time;
      if (!Number.isFinite(time)) awakeAt = Infinity;
    },
    update(t: number, reduced: boolean, threat: number, title: boolean) {
      const age = t - poweredAt;
      const on = age >= 0;
      for (const { def, light, lamp, bloom, haze, seed } of indicators) {
        const alarm = def.role === 'alarm';
        const cabinet = def.role === 'panel';
        let k = 1;
        // У первого ответа есть видимое направление. Провал напряжения идёт
        // вслед за звуком вдоль коридора. В спокойном режиме лампы не гаснут.
        const dt = t - awakeAt;
        if (!title && !on) {
          if (light.position.x > wakeX) k *= reduced ? Number(dt >= 0) : THREE.MathUtils.smoothstep(dt, 0, .46);
          const a = dt - Math.abs(wakeX - light.position.x) / 14;
          if (!reduced && a > 0 && def.cell.z === 4 && def.role === 'lamp') {
            k *= 1 - .95 * THREE.MathUtils.smoothstep(a, .1, .36) * (1 - THREE.MathUtils.smoothstep(a, 1.25, 3.2));
          }
        }
        if (!reduced) {
          if (def.flicker) {
            const noise = Math.sin(t * 1.7 + seed) * .5 + Math.sin(t * 4.3 + seed * 2) * .3 + Math.sin(t * .37 + seed) * .6;
            k *= .92 + Math.sin(t * 2.1 + seed) * .06 - Math.max(0, noise - .86) * 1.32;
            k *= 1 - threat * .62;
          }
          if (alarm) k *= .72 + .28 * Math.sin(t * 1.45);
          if (on && def.flicker) k *= THREE.MathUtils.smoothstep(age, .14, 1.15);
        }
        if (def.role === 'exitSign' && age > 2.9) k *= 1.9;
        if (title && alarm) k *= 1.6;
        light.color.setHex(cabinet && on ? 0x48e493 : def.color);
        light.intensity = def.intensity * k;
        lamp.emissiveIntensity = 3.1 * k;
        bloom.material.color.copy(light.color);
        bloom.material.opacity = .84 * k;
        haze.material.color.copy(light.color);
        haze.material.opacity = (alarm ? .32 : .145) * k;
        // У панели зелёный индикатор не должен заливать красным соседний проход.
        haze.visible = !cabinet;
      }
      for (const g of guides) {
        const charge = reduced ? Number(on) : THREE.MathUtils.smoothstep(age - g.delay, 0, .32);
        g.material.color.lerpColors(off, green, charge);
        g.shine.material.opacity = charge * .64;
        g.shine.visible = charge > 0;
      }
      dust.visible = !reduced;
      dust.material.uniforms.time.value = t;
    },
  };
}
