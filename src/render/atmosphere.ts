import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { LevelWorld } from '../level/world';
import { rng } from './textures';

/** Слой воды поверх геометрии пола. Материал бетона остаётся виден под отражением. */
export function wetFloor(floor: THREE.BufferGeometry, wet: THREE.Texture) {
  // Локальная нормаль Reflector — +Z. Возвращаем сетку в XZ поворотом объекта.
  const mirror = new Reflector(floor.clone().rotateX(Math.PI / 2), {
    textureWidth: 480, textureHeight: 270, multisample: 0, clipBias: 0.002,
    shader: {
      name: 'Puddles',
      uniforms: {
        color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
        surface: { value: null },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 projected;
        varying vec2 tile;
        varying float glancing;
        void main() {
          projected = textureMatrix * vec4(position, 1.);
          tile = uv;
          vec3 v = cameraPosition - (modelMatrix * vec4(position, 1.)).xyz;
          glancing = 1. - abs(normalize(v).y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D surface;
        varying vec4 projected;
        varying vec2 tile;
        varying float glancing;
        void main() {
          vec3 rock = texture2D(surface, tile).rgb;
          float film = 1. - smoothstep(.19, .88, rock.g);
          vec2 ripple = (rock.rb - .5) * vec2(.038, .19) * (1.1 - film * .75);
          vec2 uv = projected.xy / projected.w + ripple;
          vec3 reflection = texture2D(tDiffuse, uv).rgb;
          float alpha = (.055 + film * .47) * (.28 + .72 * glancing);
          gl_FragColor = vec4(reflection, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    },
  });
  const mat = mirror.material as THREE.ShaderMaterial;
  mat.uniforms.surface.value = wet;
  mat.transparent = true;
  mat.depthWrite = false;
  mirror.name = 'water';
  mirror.renderOrder = -2;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.003;
  return mirror;
}

/** Мягкие пятна рассеивающегося в воздухе света. Глубину проверяет GPU. */
export function lightFalloff(haze = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const alpha = haze ? (1 - t * t) ** 3 : (1 - t) ** 3 / (1 + t * t * 45);
    gradient.addColorStop(t, `rgba(255,255,255,${alpha})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function halo(
  map: THREE.Texture, color: THREE.ColorRepresentation, width: number, height: number,
  x: number, y: number, z: number,
) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    fog: false, toneMapped: false,
  }));
  s.scale.set(width, height, 1);
  s.position.set(x, y, z);
  return s;
}

/** Пылинки привязаны к миру, видны только в световых пятнах. */
export function suspendedDust(world: LevelWorld, sources: THREE.Vector3[]) {
  const random = rng(503);
  const vertices: number[] = [];
  for (const p of sources) {
    for (let i = 0; i < 110; i++) {
      const x = p.x + (random() - .5) * 4.8;
      const z = p.z + (random() - .5) * 4.8;
      const cell = world.grid.worldToCell(x, z);
      if (!world.grid.isFloor(cell.x, cell.z)) continue;
      vertices.push(x, random() * world.wallHeight, z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float time;
      varying float light;
      void main() {
        vec3 p = position;
        float seed = p.x * 34. + p.y * 95.;
        p.x += .115 * sin(time * .45 + seed);
        p.z += .08 * cos(time * .72 + seed);
        p.y = mod(p.y - time * (.026 + .014 * cos(seed)), 3.);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        float d = -mv.z;
        light = smoothstep(.22, 1., d) * (1. - smoothstep(3., 9., d))
              * (.13 + .1 * sin(seed + time * .85)) * sin(p.y * 1.047);
        gl_PointSize = clamp((6. + 3. * sin(seed)) / max(d, .1), 1.3, 7.);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float light;
      void main() {
        vec2 r = gl_PointCoord * 2. - 1.;
        gl_FragColor = vec4(.89, .93, .94, light * max(0., 1. - dot(r, r)));
      }
    `,
  });
  return new THREE.Points(geo, material);
}
