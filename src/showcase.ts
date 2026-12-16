/**
 * Витрина модели существа: отдельная страница showcase.html, не часть игры.
 * Позволяет посмотреть «Слушателя» в разных позах и при разном свете.
 * Режимы через адрес: ?pose=hunt&light=dark&angle=0.6&spin=0
 */
import * as THREE from 'three';
import { CreatureView } from './creature/creatureView';
import type { CreatureBrain, CreatureState } from './creature/creatureBrain';

type Pose = 'patrol' | 'listen' | 'search' | 'hunt' | 'dormant';
const params = new URLSearchParams(location.search);
let pose = (params.get('pose') as Pose) || 'patrol';
let lightMode: 'lamp' | 'dark' | 'studio' = (params.get('light') as 'lamp' | 'dark' | 'studio') || 'lamp';
let spin = params.get('spin') !== '0';
let angle = Number(params.get('angle') ?? 0.5);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0f0f);
scene.fog = new THREE.FogExp2(0x0d0f0f, 0.05);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 50);

// пол — тёмный бетон
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0x1a1d1c, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const hemi = new THREE.HemisphereLight(0x9aa7a3, 0x101212, 0.5);
scene.add(hemi);
const lamp = new THREE.PointLight(0xdfe6ff, 9, 9, 1.6); // лампа над и спереди, как в коридоре
lamp.position.set(0.8, 3.0, -1.6);
scene.add(lamp);
const rim = new THREE.DirectionalLight(0x7f2a20, 1.2); // красный контровой
rim.position.set(-2, 2.5, 3);
scene.add(rim);
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(2, 3, -3);
scene.add(key);

const view = new CreatureView();
scene.add(view.root);

const fake = {
  x: 0,
  z: 0,
  yaw: 0,
  speed: 0,
  state: 'patrol' as CreatureState,
  hunting: false,
  seesPlayer: false,
};

function applyPose(): void {
  const map: Record<Pose, [CreatureState, number, boolean]> = {
    patrol: ['patrol', 1.35, false],
    listen: ['listen', 0, false],
    search: ['search', 0.4, false],
    hunt: ['investigate', 2.75, true],
    dormant: ['dormant', 0, false],
  };
  const [st, sp, h] = map[pose];
  fake.state = st;
  fake.speed = sp;
  fake.hunting = h;
  fake.seesPlayer = h;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-pose]')) b.classList.toggle('on', b.dataset.pose === pose);
}

function applyLight(): void {
  hemi.intensity = lightMode === 'studio' ? 0.9 : lightMode === 'lamp' ? 0.45 : 0.12;
  lamp.intensity = lightMode === 'dark' ? 1.5 : 9;
  key.intensity = lightMode === 'studio' ? 2.2 : 0;
  rim.intensity = lightMode === 'dark' ? 0.4 : 1.2;
  const names = { lamp: 'Свет: лампа', dark: 'Свет: темнота', studio: 'Свет: студия' };
  document.getElementById('light')!.textContent = names[lightMode];
}

document.getElementById('bar')!.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.pose) pose = b.dataset.pose as Pose;
  if (b.id === 'light') lightMode = lightMode === 'lamp' ? 'dark' : lightMode === 'dark' ? 'studio' : 'lamp';
  if (b.id === 'spin') {
    spin = !spin;
    b.classList.toggle('on', spin);
  }
  applyPose();
  applyLight();
});
let dragX: number | null = null;
canvas.addEventListener('pointerdown', (e) => (dragX = e.clientX));
addEventListener('pointerup', () => (dragX = null));
addEventListener('pointermove', (e) => {
  if (dragX === null) return;
  angle += (e.clientX - dragX) * 0.01;
  dragX = e.clientX;
});

function resize(): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
applyPose();
applyLight();
document.getElementById('spin')!.classList.toggle('on', spin);

let last = performance.now();
let time = 0;
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (spin) angle += dt * 0.35;
  // модель «идёт» на месте: позиция не меняется, меняется только фаза шага
  fake.yaw = 0;
  view.update(fake as unknown as CreatureBrain, dt, time, 3);
  const r = 4.2;
  camera.position.set(Math.sin(angle) * -r, 1.35, Math.cos(angle) * -r);
  camera.lookAt(0, 1.15, 0);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { __showcase: object }).__showcase = {
  set(p: Pose, l: typeof lightMode, a: number) {
    pose = p;
    lightMode = l;
    angle = a;
    spin = false;
    applyPose();
    applyLight();
  },
};
