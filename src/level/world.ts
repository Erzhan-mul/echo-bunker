/**
 * Логическое представление уровня (без рендера): сетка, коллайдер,
 * 3D-прямоугольники для лучей импульса и сам 3D-луч.
 */
import { CONFIG } from '../config';
import { Collider, type AABB2 } from './collision';
import { Grid } from './grid';
import { LEVEL, type LevelData } from './mapData';

export interface Box3 {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface Hit3 {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** 0 — стена/пол/потолок, 1 — проп, 2 — существо */
  kind: number;
}

export class LevelWorld {
  readonly data: LevelData;
  readonly grid: Grid;
  readonly collider: Collider;
  readonly propBoxes: Box3[] = [];
  readonly wallHeight = CONFIG.world.wallHeight;

  constructor(data: LevelData = LEVEL) {
    this.data = data;
    this.grid = new Grid(data.rows, CONFIG.world.cellSize);
    const solids: AABB2[] = [];
    for (const p of data.props) {
      const b: Box3 = {
        minX: p.x - p.w / 2,
        maxX: p.x + p.w / 2,
        minZ: p.z - p.d / 2,
        maxZ: p.z + p.d / 2,
        minY: 0,
        maxY: p.h,
      };
      this.propBoxes.push(b);
      if (p.solid) solids.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
    }
    // корпус щитка и рама двери — для лучей импульса (выступают из стены)
    for (const [ref, w, h, y0, depth] of [
      [data.panel, 0.7, 0.95, 1.0, 0.22],
      [data.door, 1.5, 2.45, 0, 0.08],
    ] as const) {
      const f = this.grid.faceFrame(ref.cell, ref.face);
      const cx = f.x + f.nx * (depth / 2);
      const cz = f.z + f.nz * (depth / 2);
      const hx = Math.abs(f.tx) * (w / 2) + Math.abs(f.nx) * (depth / 2);
      const hz = Math.abs(f.tz) * (w / 2) + Math.abs(f.nz) * (depth / 2);
      this.propBoxes.push({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, minY: y0, maxY: y0 + h });
    }
    this.collider = new Collider(this.grid, solids);
  }

  /** Луч в 3D: стены (DDA), пол, потолок, пропы и дополнительные боксы (например, существо). */
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    extra?: Box3 | null,
  ): Hit3 | null {
    let best: Hit3 | null = null;
    const hl = Math.hypot(dx, dz);
    if (hl > 1e-5) {
      const h = this.grid.raycast(ox, oz, dx / hl, dz / hl, maxDist * hl);
      if (h) {
        const t = h.dist / hl;
        if (t <= maxDist) best = { t, x: h.x, y: oy + dy * t, z: h.z, nx: h.nx, ny: 0, nz: h.nz, kind: 0 };
      }
    }
    if (dy < -1e-5) {
      const t = -oy / dy;
      if (t <= maxDist && (!best || t < best.t)) best = { t, x: ox + dx * t, y: 0, z: oz + dz * t, nx: 0, ny: 1, nz: 0, kind: 0 };
    } else if (dy > 1e-5) {
      const t = (this.wallHeight - oy) / dy;
      if (t <= maxDist && (!best || t < best.t))
        best = { t, x: ox + dx * t, y: this.wallHeight, z: oz + dz * t, nx: 0, ny: -1, nz: 0, kind: 0 };
    }
    const lim = best ? best.t : maxDist;
    let bestBox = rayBoxes(this.propBoxes, ox, oy, oz, dx, dy, dz, lim, 1);
    if (extra) {
      const e = rayBox(extra, ox, oy, oz, dx, dy, dz, bestBox ? bestBox.t : lim, 2);
      if (e) bestBox = e;
    }
    return bestBox ?? best;
  }

  /** Видимость из точки в точку с учётом стен (пропы невысокие и не перекрывают обзор). */
  visible(ax: number, az: number, bx: number, bz: number): boolean {
    return this.grid.lineOfSight(ax, az, bx, bz);
  }
}

function rayBoxes(boxes: Box3[], ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, lim: number, kind: number): Hit3 | null {
  let best: Hit3 | null = null;
  for (const b of boxes) {
    const h = rayBox(b, ox, oy, oz, dx, dy, dz, best ? best.t : lim, kind);
    if (h) best = h;
  }
  return best;
}

function rayBox(b: Box3, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, lim: number, kind: number): Hit3 | null {
  let tmin = 0;
  let tmax = lim;
  let axis = -1;
  let sign = 0;
  const o = [ox, oy, oz];
  const d = [dx, dy, dz];
  const mn = [b.minX, b.minY, b.minZ];
  const mx = [b.maxX, b.maxY, b.maxZ];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-8) {
      if (o[a] < mn[a] || o[a] > mx[a]) return null;
      continue;
    }
    const inv = 1 / d[a];
    let t1 = (mn[a] - o[a]) * inv;
    let t2 = (mx[a] - o[a]) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = a;
      sign = s;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (axis < 0 || tmin >= lim) return null; // старт внутри коробки — игнорируем
  const n = [0, 0, 0];
  n[axis] = sign;
  return { t: tmin, x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin, nx: n[0], ny: n[1], nz: n[2], kind };
}
