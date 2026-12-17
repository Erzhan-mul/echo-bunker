import * as THREE from 'three';
import { halo, lightFalloff } from '../render/atmosphere';

/** Дальняя часть лестницы видна только в финале. Ступени подсвечены со стороны улицы. */
export function stairwell(concrete: THREE.Texture, rail: THREE.Material) {
  const group = new THREE.Group();
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const daylight = new THREE.MeshBasicMaterial({color: 0xe1faff, toneMapped: false});
  const lining = new THREE.MeshStandardMaterial({
    map: concrete, emissiveMap: concrete, emissive: 0x7494a2, emissiveIntensity: .43,
  });
  box(0, 2.25, -5, 1.7, 4.5, .05, daylight);
  box(0, -.055, -.5, 1.6, .11, 1.1, lining);
  box(0, 4.43, -2.5, 1.6, .15, 5, lining);
  for (const side of [-1, 1]) {
    box(side * .79, 2.2, -2.5, .12, 4.5, 5, lining);
    box(side * .6, 1.84, -2.64, .048, .047, 4.9, rail).rotation.x = .47;
    for (let n = 0; n < 4; n++) {
      box(side * .6, .55 + n * .63, -.87 - n * 1.23, .031, .99, .031, rail);
    }
  }
  for (let i = 0; i < 14; i++) {
    const material = new THREE.MeshStandardMaterial({
      map: concrete, emissiveMap: concrete, emissive: 0x9bc7ce, emissiveIntensity: .1 + .009 * i * i,
    });
    box(0, .08 + i * .155, -1.08 - i * .30, 1.5, .16, .305, material);
    box(0, .155 + i * .155, -.937 - i * .30, 1.5, .014, .05, rail);
  }
  const scatter = halo(lightFalloff(true), 0xd2f4ff, 4.1, 4.6, 0, 2.51, -1.75);
  scatter.material.opacity = .87;
  group.add(scatter);
  return group;
}
