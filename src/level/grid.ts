/**
 * Логическая сетка уровня: проходимость, преобразование координат,
 * лучи (DDA), прямая видимость, поиск пути (A*) и расстояния по пути (BFS).
 * Модуль не зависит от Three.js — его можно тестировать в Node.
 */
import type { CellRef, Face } from './mapData';

export enum Cell {
  Floor = 0,
  Wall = 1,
  Door = 2,
  Panel = 3,
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface GridHit {
  dist: number;
  x: number;
  z: number;
  /** нормаль грани, в которую попал луч */
  nx: number;
  nz: number;
  cellX: number;
  cellZ: number;
}

export class Grid {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
  readonly size: number;

  constructor(rows: readonly string[], cellSize: number) {
    this.h = rows.length;
    this.w = rows[0].length;
    this.size = cellSize;
    this.cells = new Uint8Array(this.w * this.h);
    for (let z = 0; z < this.h; z++) {
      const row = rows[z];
      if (row.length !== this.w) throw new Error(`Строка карты ${z} имеет длину ${row.length}, ожидалось ${this.w}`);
      for (let x = 0; x < this.w; x++) {
        const ch = row[x];
        this.cells[z * this.w + x] =
          ch === '#' ? Cell.Wall : ch === 'D' ? Cell.Door : ch === 'P' ? Cell.Panel : Cell.Floor;
      }
    }
  }

  get(x: number, z: number): Cell {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) return Cell.Wall;
    return this.cells[z * this.w + x] as Cell;
  }

  isSolid(x: number, z: number): boolean {
    return this.get(x, z) !== Cell.Floor;
  }

  isFloor(x: number, z: number): boolean {
    return this.get(x, z) === Cell.Floor;
  }

  cellCenter(c: CellRef): Vec2 {
    return { x: (c.x + 0.5) * this.size, z: (c.z + 0.5) * this.size };
  }

  worldToCell(x: number, z: number): CellRef {
    return { x: Math.floor(x / this.size), z: Math.floor(z / this.size) };
  }

  /** Центр лицевой грани клетки-стены и нормаль, смотрящая в сторону пола. */
  faceFrame(c: CellRef, face: Face): { x: number; z: number; nx: number; nz: number; tx: number; tz: number } {
    const cc = this.cellCenter(c);
    const half = this.size / 2;
    switch (face) {
      case 'N':
        return { x: cc.x, z: cc.z - half, nx: 0, nz: -1, tx: -1, tz: 0 };
      case 'S':
        return { x: cc.x, z: cc.z + half, nx: 0, nz: 1, tx: 1, tz: 0 };
      case 'E':
        return { x: cc.x + half, z: cc.z, nx: 1, nz: 0, tx: 0, tz: -1 };
      case 'W':
        return { x: cc.x - half, z: cc.z, nx: -1, nz: 0, tx: 0, tz: 1 };
    }
  }

  /**
   * Луч в плоскости XZ (DDA по клеткам). dx,dz — нормализованное направление.
   * Возвращает первое пересечение со стеной/дверью/щитком или null.
   */
  raycast(ox: number, oz: number, dx: number, dz: number, maxDist: number): GridHit | null {
    const s = this.size;
    let cx = Math.floor(ox / s);
    let cz = Math.floor(oz / s);
    if (this.isSolid(cx, cz)) return { dist: 0, x: ox, z: oz, nx: -dx, nz: -dz, cellX: cx, cellZ: cz };
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(s / dx) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(s / dz) : Infinity;
    let tMaxX = dx !== 0 ? ((dx > 0 ? (cx + 1) * s - ox : ox - cx * s) / Math.abs(dx)) : Infinity;
    let tMaxZ = dz !== 0 ? ((dz > 0 ? (cz + 1) * s - oz : oz - cz * s) / Math.abs(dz)) : Infinity;
    let t = 0;
    for (let i = 0; i < 256; i++) {
      let nx = 0;
      let nz = 0;
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        cx += stepX;
        nx = -stepX;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        cz += stepZ;
        nz = -stepZ;
      }
      if (t > maxDist) return null;
      if (this.isSolid(cx, cz)) {
        return { dist: t, x: ox + dx * t, z: oz + dz * t, nx, nz, cellX: cx, cellZ: cz };
      }
    }
    return null;
  }

  /** Есть ли прямая видимость между точками (стены, двери и щитки её перекрывают). */
  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    const ddx = bx - ax;
    const ddz = bz - az;
    const len = Math.hypot(ddx, ddz);
    if (len < 1e-6) return !this.isSolid(Math.floor(ax / this.size), Math.floor(az / this.size));
    const hit = this.raycast(ax, az, ddx / len, ddz / len, len);
    return hit === null || hit.dist >= len - 1e-4;
  }

  private neighbors(i: number, out: number[]): void {
    out.length = 0;
    const x = i % this.w;
    const z = (i / this.w) | 0;
    if (this.isFloor(x + 1, z)) out.push(i + 1);
    if (this.isFloor(x - 1, z)) out.push(i - 1);
    if (this.isFloor(x, z + 1)) out.push(i + this.w);
    if (this.isFloor(x, z - 1)) out.push(i - this.w);
  }

  /** Расстояние по пути (в метрах) от клетки до всех клеток. Infinity — недостижимо. */
  pathDistances(from: CellRef): Float32Array {
    const dist = new Float32Array(this.w * this.h).fill(Infinity);
    if (!this.isFloor(from.x, from.z)) return dist;
    const start = from.z * this.w + from.x;
    dist[start] = 0;
    const queue = [start];
    const nb: number[] = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi];
      this.neighbors(cur, nb);
      for (const n of nb) {
        if (dist[n] === Infinity) {
          dist[n] = dist[cur] + this.size;
          queue.push(n);
        }
      }
    }
    return dist;
  }

  pathDistance(a: CellRef, b: CellRef): number {
    if (!this.isFloor(b.x, b.z)) return Infinity;
    return this.pathDistances(a)[b.z * this.w + b.x];
  }

  /** A* по 4 соседям. Возвращает список клеток от a до b включительно, либо null. Детерминирован. */
  findPath(a: CellRef, b: CellRef): CellRef[] | null {
    if (!this.isFloor(a.x, a.z) || !this.isFloor(b.x, b.z)) return null;
    const N = this.w * this.h;
    const start = a.z * this.w + a.x;
    const goal = b.z * this.w + b.x;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open: number[] = [start];
    g[start] = 0;
    const hf = (i: number) => Math.abs((i % this.w) - b.x) + Math.abs(((i / this.w) | 0) - b.z);
    const nb: number[] = [];
    while (open.length) {
      // открытый список маленький (карта ~200 клеток) — линейный поиск минимума достаточно быстр
      let bi = 0;
      let bf = Infinity;
      for (let k = 0; k < open.length; k++) {
        const f = g[open[k]] + hf(open[k]);
        if (f < bf || (f === bf && open[k] < open[bi])) {
          bf = f;
          bi = k;
        }
      }
      const cur = open[bi];
      open.splice(bi, 1);
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      this.neighbors(cur, nb);
      for (const n of nb) {
        if (closed[n]) continue;
        const ng = g[cur] + 1;
        if (ng < g[n]) {
          g[n] = ng;
          came[n] = cur;
          open.push(n);
        }
      }
    }
    if (start !== goal && came[goal] === -1) return null;
    const path: CellRef[] = [];
    for (let i = goal; i !== -1; i = came[i]) {
      path.push({ x: i % this.w, z: (i / this.w) | 0 });
      if (i === start) break;
    }
    path.reverse();
    return path;
  }

  /** Ближайшая клетка пола к мировой точке (на случай, если точка шума у стены). */
  nearestFloor(x: number, z: number): CellRef {
    const c = this.worldToCell(x, z);
    if (this.isFloor(c.x, c.z)) return c;
    let best: CellRef = c;
    let bd = Infinity;
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        const nx = c.x + dx;
        const nz = c.z + dz;
        if (!this.isFloor(nx, nz)) continue;
        const cc = this.cellCenter({ x: nx, z: nz });
        const d = (cc.x - x) ** 2 + (cc.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = { x: nx, z: nz };
        }
      }
    return best;
  }
}
